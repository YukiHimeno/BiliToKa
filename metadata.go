package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sync"
	"time"
)

var metadataBVID = regexp.MustCompile(`^BV[0-9A-Za-z]{10}$`)

type cachedTags struct {
	tags    []string
	expires time.Time
}

var tagCache = struct {
	sync.Mutex
	items        map[string]cachedTags
	blockedUntil time.Time
}{items: make(map[string]cachedTags)}

// VideoTags fetches the selected video's public tags without an account cookie.
func (service *DiscoveryService) VideoTags(bvid string) []string {
	if !metadataBVID.MatchString(bvid) {
		return []string{}
	}
	item := map[string]any{"bvid": bvid}
	enrichVideoTags(newPublicClient(2*time.Second), []map[string]any{item})
	if tags, ok := item["tags"].([]string); ok {
		return tags
	}
	return []string{}
}

// enrichVideoTags adds only tags returned by the anonymous public API. It has a
// per-call request budget; failures leave the original candidate usable.
func enrichVideoTags(client *http.Client, items []map[string]any) {
	anonymous := *client
	anonymous.Jar = nil
	anonymous.Timeout = 2 * time.Second
	anonymous.CheckRedirect = func(req *http.Request, via []*http.Request) error { return http.ErrUseLastResponse }
	budget := 4
	for _, item := range items {
		bvid, _ := item["bvid"].(string)
		if !metadataBVID.MatchString(bvid) {
			continue
		}
		now := time.Now()
		tagCache.Lock()
		entry, found := tagCache.items[bvid]
		blocked := now.Before(tagCache.blockedUntil)
		if found && now.After(entry.expires) {
			delete(tagCache.items, bvid)
			found = false
		}
		tagCache.Unlock()
		if found {
			if len(entry.tags) > 0 {
				item["tags"] = append([]string(nil), entry.tags...)
			}
			continue
		}
		if blocked || budget == 0 {
			continue
		}
		budget--
		req, _ := http.NewRequest(http.MethodGet, bilibiliAPI+"/x/tag/archive/tags?"+url.Values{"bvid": {bvid}}.Encode(), nil)
		req.Header.Set("User-Agent", "Mozilla/5.0")
		req.Header.Set("Referer", "https://www.bilibili.com/")
		resp, err := anonymous.Do(req)
		if err != nil {
			cacheTagFailure(bvid, false)
			continue
		}
		var payload struct {
			Code int `json:"code"`
			Data []struct {
				Name string `json:"tag_name"`
			} `json:"data"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&payload)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK || err != nil || payload.Code != 0 {
			cacheTagFailure(bvid, resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden || payload.Code == -412 || payload.Code == -352)
			continue
		}
		tags := make([]string, 0, len(payload.Data))
		seen := make(map[string]bool)
		for _, tag := range payload.Data {
			if tag.Name != "" && !seen[tag.Name] {
				tags = append(tags, tag.Name)
				seen[tag.Name] = true
			}
			if len(tags) == 30 {
				break
			}
		}
		storeTags(bvid, tags, time.Hour)
		if len(tags) > 0 {
			item["tags"] = tags
		}
	}
}

func cacheTagFailure(bvid string, limited bool) {
	storeTags(bvid, nil, time.Minute)
	if limited {
		tagCache.Lock()
		tagCache.blockedUntil = time.Now().Add(5 * time.Minute)
		tagCache.Unlock()
	}
}

func storeTags(bvid string, tags []string, ttl time.Duration) {
	tagCache.Lock()
	defer tagCache.Unlock()
	if len(tagCache.items) >= 1024 {
		clear(tagCache.items)
	}
	tagCache.items[bvid] = cachedTags{tags: tags, expires: time.Now().Add(ttl)}
}
