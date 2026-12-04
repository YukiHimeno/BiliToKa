package main

import (
	"net/http"
	"testing"
	"time"
)

func TestPopularMatchesInterestAndIsBounded(t *testing.T) {
	client := newPublicClient(time.Second)
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		if req.Header.Get("Cookie") != "" {
			t.Error("popular request included cookies")
		}
		return jsonResponse(`{"code":0,"data":{"list":[{"aid":1,"bvid":"BV1234567890","title":"动画作画 一","pic":"https://i0.hdslb.com/a.jpg","duration":60,"pubdate":1700000000,"owner":{"mid":1,"name":"普通UP"}},{"aid":2,"bvid":"BV1234567891","title":"动画作画 二","pic":"https://i0.hdslb.com/b.jpg","duration":60,"pubdate":1700000000,"owner":{"mid":2,"name":"普通UP"}},{"aid":3,"bvid":"BV1234567892","title":"动画作画 三","pic":"https://i0.hdslb.com/c.jpg","duration":60,"pubdate":1700000000,"owner":{"mid":3,"name":"普通UP"}},{"aid":4,"bvid":"BV1234567893","title":"不匹配","pic":"https://i0.hdslb.com/d.jpg","duration":60,"pubdate":1700000000,"owner":{"mid":4,"name":"普通UP"}}]}}`), nil
	})
	result, err := popularVideos(client, []string{"动画作画"})
	if err != nil || len(result) != 2 {
		t.Fatalf("got %d, %v", len(result), err)
	}
}
func TestCandidateRequiresMetadataAndBlocksKnownNames(t *testing.T) {
	item := map[string]any{"title": "标题", "pic": "https://i0.hdslb.com/a", "duration": 60, "pubdate": 1700000000, "owner": map[string]any{"mid": 1, "name": mediaNames[0]}}
	if acceptableVideo(item) {
		t.Fatal("known media should be blocked")
	}
	item["owner"] = map[string]any{"mid": 1, "name": "创作者"}
	if !acceptableVideo(item) {
		t.Fatal("complete candidate should pass")
	}
	delete(item, "pubdate")
	if acceptableVideo(item) {
		t.Fatal("missing publication time should fail")
	}
}
