package main

import (
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"math/rand/v2"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
)

const bilibiliAPI = "https://api.bilibili.com"

var (
	tagPattern     = regexp.MustCompile(`<[^>]*>`)
	spacePattern   = regexp.MustCompile(`\s+`)
	wbiPermutation = []int{46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52}
)

type DiscoveryService struct {
	mu          sync.RWMutex
	tinyfishKey string
	account     *AccountService
	window      *mygo.Window
}

// Search clients never use a cookie jar, even when an account is logged in.
func newPublicClient(timeout time.Duration) *http.Client { return &http.Client{Timeout: timeout} }

func (service *DiscoveryService) SetSearchKey(key string) {
	service.mu.Lock()
	defer service.mu.Unlock()
	service.tinyfishKey = strings.TrimSpace(key)
}

type discoveryResponse struct {
	FetchedAt string           `json:"fetchedAt"`
	Terms     []string         `json:"terms"`
	Videos    []map[string]any `json:"videos"`
	Warnings  []string         `json:"warnings,omitempty"`
}

// Discover uses isolated, anonymous search and bounded random exploration.
func (service *DiscoveryService) Discover(terms []string, page int) (discoveryResponse, error) {
	terms = cleanTerms(terms)
	if page < 1 || page > 50 {
		page = 1
	}
	if len(terms) == 0 {
		return discoveryResponse{}, errors.New("请先选择或填写至少一个兴趣关键词")
	}

	client := newPublicClient(12 * time.Second)
	mixin, keyErr := getMixinKey(client)
	result := discoveryResponse{FetchedAt: time.Now().Format(time.RFC3339), Terms: terms}
	seen := map[string]bool{}
	var requestErrors []string
	if keyErr != nil {
		requestErrors = append(requestErrors, "bilibili 搜索密钥: "+keyErr.Error())
	}

	// Public search is the primary candidate source. A small jitter spaces calls
	// to avoid bursty traffic while keeping discovery responsive.
	for _, term := range terms {
		if keyErr != nil {
			break
		}
		videos, searchErr := searchVideos(client, term, mixin, page)
		if searchErr != nil {
			requestErrors = append(requestErrors, term+": "+searchErr.Error())
			continue
		}
		appendUnique(&result.Videos, seen, videos)
		time.Sleep(time.Duration(120+rand.IntN(180)) * time.Millisecond)
	}

	// A bounded account search may supplement anonymous results. The cooldown
	// applies regardless of how many discovery batches the frontend requests.
	if (len(result.Videos) == 0 || rand.Float64() < .30) && keyErr == nil && service.account != nil {
		if videos, err := service.account.fallbackSearch(terms[0], mixin, page); err == nil && len(videos) > 0 {
			appendUnique(&result.Videos, seen, videos)
			requestErrors = append(requestErrors, "已使用一次账号搜索，结果可能个性化")
		}
	}

	service.mu.RLock()
	searchKey := service.tinyfishKey
	service.mu.RUnlock()
	if searchKey != "" {
		for _, term := range terms[:min(4, len(terms))] {
			items, searchErr := tinyfishVideos(client, term, searchKey, page-1)
			if searchErr != nil {
				requestErrors = append(requestErrors, "TinySearch: "+searchErr.Error())
				continue
			}
			appendUnique(&result.Videos, seen, items)
		}
	}
	// The public popular list supplies at most two explicit interest matches.
	if popular, err := popularVideos(client, terms); err == nil {
		appendUnique(&result.Videos, seen, popular)
	} else {
		requestErrors = append(requestErrors, "热门榜: "+err.Error())
	}
	// Uniform IDs are sparse; bounded attempts do not imply uniform videos.
	if len(result.Videos) > 0 && rand.Float64() < .30 {
		maxID := int64(0)
		for _, video := range result.Videos {
			maxID = max(maxID, int64(numberValue(video["aid"])))
		}
		if maxID > 1 {
			if item, err := randomVideoCandidate(client, maxID, 40, seen); err == nil {
				appendUnique(&result.Videos, seen, []map[string]any{item})
			} else {
				requestErrors = append(requestErrors, "随机探索未找到可用视频："+err.Error())
			}
		}
	}

	filtered := result.Videos[:0]
	for _, item := range result.Videos {
		if acceptableVideo(item) {
			filtered = append(filtered, item)
		}
	}
	result.Videos = filtered
	enrichVideoTags(client, result.Videos)
	if len(result.Videos) == 0 {
		if len(requestErrors) > 0 {
			return discoveryResponse{}, errors.New(strings.Join(requestErrors, "；"))
		}
		return discoveryResponse{}, errors.New("bilibili 暂无可用的视频候选")
	}
	result.Warnings = requestErrors
	return result, nil
}

func cleanTerms(terms []string) []string {
	seen := map[string]bool{}
	cleaned := make([]string, 0, min(len(terms), 8))
	for _, raw := range terms {
		term := strings.TrimSpace(spacePattern.ReplaceAllString(raw, " "))
		if term == "" || seen[strings.ToLower(term)] {
			continue
		}
		seen[strings.ToLower(term)] = true
		cleaned = append(cleaned, term)
		if len(cleaned) == 8 {
			break
		}
	}
	return cleaned
}

func getMixinKey(client *http.Client) (string, error) {
	req, _ := http.NewRequest(http.MethodGet, bilibiliAPI+"/x/web-interface/nav", nil)
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var payload struct {
		Code int `json:"code"`
		Data struct {
			WBI struct {
				ImgURL string `json:"img_url"`
				SubURL string `json:"sub_url"`
			} `json:"wbi_img"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	// The navigation endpoint may return -101 for a logged-out user while still
	// providing public WBI image keys.
	imgKey := keyFromURL(payload.Data.WBI.ImgURL)
	subKey := keyFromURL(payload.Data.WBI.SubURL)
	raw := imgKey + subKey
	if len(raw) < 64 {
		return "", errors.New("WBI key 长度异常")
	}
	var mixin strings.Builder
	for _, index := range wbiPermutation {
		if index < len(raw) {
			mixin.WriteByte(raw[index])
		}
	}
	key := mixin.String()
	if len(key) > 32 {
		key = key[:32]
	}
	return key, nil
}

func keyFromURL(value string) string {
	base := value[strings.LastIndex(value, "/")+1:]
	if dot := strings.LastIndex(base, "."); dot >= 0 {
		return base[:dot]
	}
	return base
}

func signWBI(values url.Values, mixin string) string {
	values.Set("wts", strconv.FormatInt(time.Now().Unix(), 10))
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	parts := make([]string, 0, len(keys))
	for _, key := range keys {
		value := strings.NewReplacer("!", "", "'", "", "(", "", ")", "", "*", "").Replace(values.Get(key))
		parts = append(parts, url.QueryEscape(key)+"="+url.QueryEscape(value))
	}
	query := strings.Join(parts, "&")
	digest := md5.Sum([]byte(query + mixin))
	return query + "&w_rid=" + hex.EncodeToString(digest[:])
}

func searchVideos(client *http.Client, term, mixin string, page int) ([]map[string]any, error) {
	params := url.Values{
		"search_type": {"video"}, "keyword": {term}, "page": {strconv.Itoa(page)},
		"order": {"totalrank"}, "duration": {"0"}, "tids": {"0"},
		"highlight": {"1"}, "single_column": {"0"}, "web_location": {"333.1007"},
	}
	endpoint := bilibiliAPI + "/x/web-interface/wbi/search/type?" + signWBI(params, mixin)
	var payload struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			Result []map[string]any `json:"result"`
		} `json:"data"`
	}
	if err := getJSON(client, endpoint, &payload); err != nil {
		return nil, err
	}
	if payload.Code != 0 {
		return nil, fmt.Errorf("搜索接口 code=%d: %s", payload.Code, payload.Message)
	}
	videos := make([]map[string]any, 0, len(payload.Data.Result))
	for _, item := range payload.Data.Result {
		if video := normalizeSearchItem(item, "搜索 · "+term); video != nil {
			videos = append(videos, video)
		}
	}
	return videos, nil
}

func getJSON(client *http.Client, endpoint string, target any) error {
	req, _ := http.NewRequest(http.MethodGet, endpoint, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Referer", "https://www.bilibili.com/")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return json.NewDecoder(resp.Body).Decode(target)
}

func normalizeSearchItem(item map[string]any, reason string) map[string]any {
	aid := numberValue(item["aid"])
	bvid := stringValue(item["bvid"])
	if bvid == "" && aid == 0 {
		return nil
	}
	author := stringValue(item["author"])
	mid := numberValue(item["mid"])
	face := stringValue(item["upic"])
	if face == "" {
		face = stringValue(item["face"])
	}
	duration := durationSeconds(stringValue(item["duration"]))
	return map[string]any{
		"aid": aid, "bvid": bvid, "cid": numberValue(item["cid"]),
		"title": cleanTitle(stringValue(item["title"])), "pic": absoluteImage(stringValue(item["pic"])), "tname": stringValue(item["tname"]),
		"duration": duration, "pubdate": numberValue(item["pubdate"]), "is_followed": false,
		"owner":       map[string]any{"mid": mid, "name": author, "face": absoluteImage(face)},
		"stat":        map[string]any{"view": numberValue(item["play"]), "danmaku": numberValue(item["video_review"]), "like": numberValue(item["like"]), "coin": numberValue(item["coin"]), "favorite": numberValue(item["favorites"])},
		"rcmd_reason": map[string]any{"content": reason}, "goto": "av",
	}
}

func normalizePublicItem(item map[string]any) map[string]any {
	owner, _ := item["owner"].(map[string]any)
	stat, _ := item["stat"].(map[string]any)
	if owner == nil {
		return nil
	}
	return map[string]any{
		"aid": numberValue(item["aid"]), "bvid": stringValue(item["bvid"]), "cid": numberValue(item["cid"]),
		"title": cleanTitle(stringValue(item["title"])), "pic": absoluteImage(stringValue(item["pic"])), "tname": stringValue(item["tname"]),
		"duration": numberValue(item["duration"]), "pubdate": numberValue(item["pubdate"]), "is_followed": false,
		"owner":       map[string]any{"mid": numberValue(owner["mid"]), "name": stringValue(owner["name"]), "face": absoluteImage(stringValue(owner["face"]))},
		"stat":        map[string]any{"view": numberValue(stat["view"]), "danmaku": numberValue(stat["danmaku"]), "like": numberValue(stat["like"]), "coin": numberValue(stat["coin"]), "favorite": numberValue(stat["favorite"])},
		"rcmd_reason": map[string]any{"content": "公开视频"}, "goto": "av",
	}
}

func appendUnique(target *[]map[string]any, seen map[string]bool, videos []map[string]any) {
	for _, video := range videos {
		id := stringValue(video["bvid"])
		if id == "" && numberValue(video["aid"]) > 0 {
			id = strconv.FormatInt(int64(numberValue(video["aid"])), 10)
		}
		if id == "" || seen[id] || stringValue(video["title"]) == "" {
			continue
		}
		seen[id] = true
		*target = append(*target, video)
	}
}

func cleanTitle(title string) string {
	return strings.TrimSpace(spacePattern.ReplaceAllString(html.UnescapeString(tagPattern.ReplaceAllString(title, "")), " "))
}

func absoluteImage(value string) string {
	if strings.HasPrefix(value, "//") {
		return "https:" + value
	}
	return value
}

func stringValue(value any) string {
	if value == nil {
		return ""
	}
	return fmt.Sprint(value)
}

func numberValue(value any) float64 {
	switch number := value.(type) {
	case float64:
		return number
	case int:
		return float64(number)
	case json.Number:
		parsed, _ := number.Float64()
		return parsed
	case string:
		parsed, _ := strconv.ParseFloat(number, 64)
		return parsed
	default:
		return 0
	}
}

func durationSeconds(value string) int {
	parts := strings.Split(value, ":")
	seconds := 0
	for _, part := range parts {
		value, err := strconv.Atoi(part)
		if err != nil {
			return 0
		}
		seconds = seconds*60 + value
	}
	return seconds
}

// SetSurface synchronizes the native window behind system bars with the page.
func (service *DiscoveryService) SetSurface(color string, dark bool) error {
	if !regexp.MustCompile(`^#[0-9a-fA-F]{6}$`).MatchString(color) {
		return errors.New("无效的主题颜色")
	}
	service.mu.RLock()
	window := service.window
	service.mu.RUnlock()
	if window == nil {
		return errors.New("窗口尚未准备好")
	}
	if err := window.SetBackgroundColor(color); err != nil {
		return err
	}
	if dark {
		mygo.SystemBars.SetStyle(mygo.BarStyleLight)
	} else {
		mygo.SystemBars.SetStyle(mygo.BarStyleDark)
	}
	return nil
}

// OpenVideo prefers the registered bilibili app and falls back to the web URL.
func (service *DiscoveryService) OpenVideo(raw string) error {
	return openVideo(raw, runtime.GOOS != "ios", mygo.Shell.OpenExternal)
}

func openVideo(raw string, useAppScheme bool, open func(string) error) error {
	bvid := extractBVID(raw)
	if bvid == "" {
		return errors.New("无效的视频地址")
	}
	if useAppScheme {
		if err := open("bilibili://video/" + bvid); err == nil {
			return nil
		}
	}
	// On iOS MyGo does not report whether a custom scheme opened. An HTTPS
	// universal link lets the OS open the app or fall back to the browser.
	return open("https://www.bilibili.com/video/" + bvid)
}

func (service *DiscoveryService) OpenYouTube(id string) error {
	if !regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`).MatchString(id) {
		return errors.New("无效的视频地址")
	}
	return mygo.Shell.OpenExternal("https://www.youtube.com/watch?v=" + id)
}

func main() {
	account := &AccountService{}
	discovery := &DiscoveryService{account: account}
	mygo.Bind(discovery)
	mygo.Bind(account)
	mygo.App.WhenReady(func() {
		window := mygo.NewWindow(mygo.WindowOptions{Title: "BiliToKa", Width: 1280, Height: 820, URL: "/", BackgroundColor: "light-dark(#f8f9fc, #191d20)"})
		discovery.mu.Lock()
		discovery.window = window
		discovery.mu.Unlock()
	})
	if err := mygo.App.Run(); err != nil {
		panic(err)
	}
}
