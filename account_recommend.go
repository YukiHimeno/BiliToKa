package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"time"
)

// bilibiliSessionClient shares the account's jar and transport while preventing
// redirects from carrying a session to a different origin.
func bilibiliSessionClient(original *http.Client) http.Client {
	client := *original
	client.CheckRedirect = func(next *http.Request, via []*http.Request) error {
		if len(via) >= 3 || next.URL.Scheme != "https" || next.URL.Host != "api.bilibili.com" {
			return http.ErrUseLastResponse
		}
		return nil
	}
	return client
}

// AccountRecommendation is a bounded selection from the logged-in homepage
// feed. Skipped counts usable-looking feed items whose public metadata failed.
// Truncated indicates that the metadata time budget ended before all items were
// considered. Videos are normalized and already pass acceptableVideo.
type AccountRecommendation struct {
	Videos    []map[string]any `json:"videos"`
	Skipped   int              `json:"skipped"`
	Truncated bool             `json:"truncated"`
}

// RecommendWideDeep is the integration point for discovery: train with
// TrainWideDeep(100), then pass its model here and append Videos to the normal
// candidate pipeline. It never performs or labels an anonymous search. A single
// official feed response is ranked locally; it can yield fewer than limit items.
func (account *AccountService) RecommendWideDeep(model WideDeepModel, limit int) (AccountRecommendation, error) {
	if err := validateWideDeepModel(model); err != nil {
		return AccountRecommendation{}, err
	}
	if limit < 1 || limit > 5 {
		return AccountRecommendation{}, errors.New("推荐候选数量须在 1 到 5 之间")
	}
	account.mu.Lock()
	if account.client == nil || account.userID == 0 {
		account.mu.Unlock()
		return AccountRecommendation{}, errors.New("请先登录 bilibili")
	}
	client := bilibiliSessionClient(account.client)
	mixin, err := getMixinKey(&client)
	if err != nil {
		account.mu.Unlock()
		return AccountRecommendation{}, errors.New("获取推荐流签名失败")
	}
	params := url.Values{"fresh_type": {"4"}, "ps": {"30"}}
	endpoint := bilibiliAPI + "/x/web-interface/wbi/index/top/feed/rcmd?" + signWBI(params, mixin)
	var payload struct {
		Code int `json:"code"`
		Data struct {
			Items []map[string]any `json:"item"`
		} `json:"data"`
	}
	err = getJSON(&client, endpoint, &payload)
	account.mu.Unlock()
	if err != nil {
		return AccountRecommendation{}, errors.New("读取官方推荐流失败")
	}
	if payload.Code != 0 {
		return AccountRecommendation{}, fmt.Errorf("读取官方推荐流失败 (%d)", payload.Code)
	}
	type scoredVideo struct {
		item  map[string]any
		score float64
	}
	result := AccountRecommendation{Videos: []map[string]any{}}
	candidates := make([]scoredVideo, 0, 30)
	seen := map[string]bool{}
	public := newPublicClient(3 * time.Second)
	deadline := time.Now().Add(20 * time.Second)
	for i, raw := range payload.Data.Items {
		if i >= 30 {
			break
		}
		if time.Now().After(deadline) {
			result.Truncated = true
			break
		}
		if stringValue(raw["goto"]) != "av" {
			continue
		}
		id := stringValue(raw["bvid"])
		if !wdBVID.MatchString(id) || seen[id] {
			continue
		}
		seen[id] = true
		item := normalizePublicItem(raw)
		if item == nil || !acceptableVideo(item) {
			continue
		}
		// Homepage feed uses id for the numeric video ID.
		if numberValue(item["aid"]) == 0 {
			item["aid"] = numberValue(raw["id"])
		}
		v, err := wdDetail(public, id)
		if err != nil {
			result.Skipped++
			continue
		}
		item["tags"] = v.Tags
		x, keys := wdFeatures(v)
		score, _ := wdForward(&model, x, keys)
		item["rcmd_reason"] = map[string]any{"content": "bilibili 官方推荐 · 观看历史排序"}
		candidates = append(candidates, scoredVideo{item: item, score: score})
	}
	sort.SliceStable(candidates, func(i, j int) bool { return candidates[i].score > candidates[j].score })
	for _, candidate := range candidates[:min(limit, len(candidates))] {
		result.Videos = append(result.Videos, candidate.item)
	}
	return result, nil
}
