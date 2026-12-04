package main

import (
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"testing"
	"time"
)

func TestEnrichVideoTagsAnonymousCacheAndLimits(t *testing.T) {
	tagCache.Lock()
	clear(tagCache.items)
	tagCache.blockedUntil = time.Time{}
	tagCache.Unlock()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}
	calls := 0
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.Header.Get("Cookie") != "" || req.Header.Get("Authorization") != "" {
			t.Error("metadata request is not anonymous")
		}
		if req.URL.Hostname() != "api.bilibili.com" || req.URL.Path != "/x/tag/archive/tags" {
			return nil, fmt.Errorf("unexpected endpoint")
		}
		return jsonResponse(`{"code":0,"data":[{"tag_name":"动画"},{"tag_name":"动画"},{"tag_name":"作画"}]}`), nil
	})
	items := []map[string]any{{"bvid": "BV1234567890"}, {"bvid": "BV1234567890"}, {"bvid": "invalid"}}
	enrichVideoTags(client, items)
	if calls != 1 || len(items[0]["tags"].([]string)) != 2 || len(items[1]["tags"].([]string)) != 2 {
		t.Fatalf("cache or tags incorrect: calls=%d items=%v", calls, items)
	}
}

func TestEnrichVideoTagsRateLimitFallsBack(t *testing.T) {
	tagCache.Lock()
	clear(tagCache.items)
	tagCache.blockedUntil = time.Time{}
	tagCache.Unlock()
	t.Cleanup(func() { tagCache.Lock(); clear(tagCache.items); tagCache.blockedUntil = time.Time{}; tagCache.Unlock() })
	calls := 0
	client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) { calls++; return jsonResponse(`{"code":-412}`), nil })}
	items := []map[string]any{{"bvid": "BV1234567890"}, {"bvid": "BV1234567891"}}
	enrichVideoTags(client, items)
	if calls != 1 || items[0]["tags"] != nil || items[1]["tags"] != nil {
		t.Fatalf("rate limit did not stop requests: %d %v", calls, items)
	}
}
