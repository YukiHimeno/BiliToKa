package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var videoPath = regexp.MustCompile(`^/video/(BV[0-9A-Za-z]{10})(?:/|$)`)
var validBVID = regexp.MustCompile(`^BV[0-9A-Za-z]{10}$`)

// extractBVID accepts only a bilibili video URL, never an arbitrary fetch target.
func extractBVID(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if host != "bilibili.com" && host != "www.bilibili.com" && host != "m.bilibili.com" {
		return ""
	}
	match := videoPath.FindStringSubmatch(u.Path)
	if len(match) != 2 {
		return ""
	}
	return match[1]
}

func tinyfishVideos(client *http.Client, term, key string, page int) ([]map[string]any, error) {
	query := url.Values{"query": {term}, "include_domains": {"bilibili.com"}, "page": {strconv.Itoa(page)}}
	req, _ := http.NewRequest(http.MethodGet, "https://api.search.tinyfish.ai/?"+query.Encode(), nil)
	req.Header.Set("X-API-Key", key)
	searchClient := *client
	searchClient.CheckRedirect = func(next *http.Request, via []*http.Request) error {
		if len(via) >= 3 || next.URL.Scheme != "https" || next.URL.Hostname() != "api.search.tinyfish.ai" {
			return http.ErrUseLastResponse
		}
		return nil
	}
	resp, err := searchClient.Do(req)
	if err != nil {
		return nil, errors.New("搜索服务连接失败")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("搜索服务 HTTP %d", resp.StatusCode)
	}
	var payload struct {
		Results []struct {
			URL string `json:"url"`
		} `json:"results"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&payload); err != nil {
		return nil, errors.New("搜索服务响应格式异常")
	}
	seen := map[string]bool{}
	items := make([]map[string]any, 0, 3)
	attempts := 0
	for _, result := range payload.Results {
		bvid := extractBVID(result.URL)
		if bvid == "" || seen[bvid] {
			continue
		}
		seen[bvid] = true
		attempts++
		item, err := publicVideo(client, "bvid", bvid, "搜索 · "+term+" · TinySearch")
		if err == nil && item != nil {
			items = append(items, item)
		}
		if len(items) >= 3 || attempts >= 6 {
			break
		}
	}
	return items, nil
}

func publicVideo(client *http.Client, kind, id, reason string) (map[string]any, error) {
	if kind != "aid" && kind != "bvid" {
		return nil, errors.New("invalid identifier")
	}
	endpoint := bilibiliAPI + "/x/web-interface/view?" + url.Values{kind: {id}}.Encode()
	var payload struct {
		Code int            `json:"code"`
		Data map[string]any `json:"data"`
	}
	if err := getJSON(client, endpoint, &payload); err != nil {
		return nil, err
	}
	if payload.Code != 0 {
		return nil, &videoAPIError{code: payload.Code}
	}
	if payload.Data == nil {
		return nil, errors.New("视频接口未返回视频信息")
	}
	if state, ok := payload.Data["state"]; ok && numberValue(state) != 0 {
		return nil, &videoAPIError{code: -404}
	}
	item := normalizePublicItem(payload.Data)
	if item == nil {
		return nil, errIncompleteVideo
	}
	item["rcmd_reason"] = map[string]any{"content": reason}
	return item, nil
}

type videoAPIError struct{ code int }

func (err *videoAPIError) Error() string {
	return fmt.Sprintf("bilibili 视频接口错误 %d", err.code)
}

var errRandomVideoExhausted = errors.New("随机探索在请求预算内未找到符合条件的视频")
var errIncompleteVideo = errors.New("视频信息不完整")

// randomVideoCandidate samples distinct AV IDs with a bounded request and time
// budget. seen uses the same BVID (or fallback AID) keys as appendUnique.
// Only a returned item is suitable for insertion; exhaustion is not a guarantee
// that no usable video exists. Service and transport failures are returned.
func randomVideoCandidate(client *http.Client, maxID int64, attempts int, seen map[string]bool) (map[string]any, error) {
	if client == nil || maxID < 1 || attempts < 1 {
		return nil, errors.New("随机探索参数无效")
	}
	deadline := time.Now().Add(12 * time.Second)
	// Sparse Fisher-Yates sampling avoids duplicate requests even for small ranges.
	swaps := make(map[int64]int64)
	remaining := maxID
	for i := 0; i < min(attempts, 40) && remaining > 0; i++ {
		index := int64(rand.Uint64N(uint64(remaining)))
		id := index
		if value, ok := swaps[index]; ok {
			id = value
		}
		remaining--
		last := remaining
		if value, ok := swaps[remaining]; ok {
			last = value
		}
		swaps[index] = last
		id++
		limited := *client
		remainingTime := time.Until(deadline)
		if remainingTime <= 0 {
			return nil, fmt.Errorf("随机探索超时: %w", errRandomVideoExhausted)
		}
		if limited.Timeout <= 0 || limited.Timeout > remainingTime {
			limited.Timeout = remainingTime
		}
		idString := strconv.FormatInt(id, 10)
		item, err := publicVideo(&limited, "aid", idString, "随机探索 · av"+idString)
		if err != nil {
			var apiErr *videoAPIError
			if errors.Is(err, errIncompleteVideo) || (errors.As(err, &apiErr) && apiErr.code == -404) {
				continue
			}
			return nil, fmt.Errorf("随机探索 av%s: %w", idString, err)
		}
		bvid := stringValue(item["bvid"])
		if int64(numberValue(item["aid"])) != id || !validBVID.MatchString(bvid) ||
			seen[bvid] || seen[idString] || !acceptableVideo(item) {
			continue
		}
		return item, nil
	}
	return nil, errRandomVideoExhausted
}

// Kept for callers that do not yet consume the explicit error.
func randomVideo(client *http.Client, maxID int64, attempts int) map[string]any {
	item, _ := randomVideoCandidate(client, maxID, min(attempts, 3), nil)
	return item
}
