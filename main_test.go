package main

import (
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func TestOpenVideoPrefersAppAndFallsBack(t *testing.T) {
	for _, tc := range []struct {
		name     string
		appError bool
		want     int
	}{{"app available", false, 1}, {"app unavailable", true, 2}} {
		t.Run(tc.name, func(t *testing.T) {
			var opened []string
			err := openVideo("https://www.bilibili.com/video/BV1234567890/?p=2", true, func(url string) error {
				opened = append(opened, url)
				if len(opened) == 1 && tc.appError {
					return errors.New("no handler")
				}
				return nil
			})
			if err != nil || len(opened) != tc.want || opened[0] != "bilibili://video/BV1234567890" {
				t.Fatalf("opened=%v err=%v", opened, err)
			}
			if tc.want == 2 && opened[1] != "https://www.bilibili.com/video/BV1234567890" {
				t.Fatalf("unexpected fallback: %v", opened)
			}
		})
	}
	var iosURL string
	if err := openVideo("https://www.bilibili.com/video/BV1234567890", false, func(url string) error { iosURL = url; return nil }); err != nil || iosURL != "https://www.bilibili.com/video/BV1234567890" {
		t.Fatalf("iOS universal link = %q, err = %v", iosURL, err)
	}
	called := false
	if err := openVideo("https://example.com/video/BV1234567890", true, func(string) error { called = true; return nil }); err == nil || called {
		t.Fatal("invalid URL opened")
	}
	if err := openVideo("https://www.bilibili.com/video/BV1234567890", true, func(string) error { return errors.New("failed") }); err == nil {
		t.Fatal("fallback failure was not reported")
	}
}

func TestNormalizeSearchItem(t *testing.T) {
	item := map[string]any{"aid": float64(123), "bvid": "BV1234567890", "title": `<em class="keyword">音乐</em> &amp; 分享`, "pic": "//i0.hdslb.com/image/a.jpg", "duration": "12:34", "author": "创作者", "mid": float64(12), "play": float64(100), "video_review": float64(3)}
	video := normalizeSearchItem(item, "搜索 · 音乐")
	if video["title"] != "音乐 & 分享" || video["duration"] != 754 || video["pic"] != "https://i0.hdslb.com/image/a.jpg" {
		t.Fatalf("unexpected normalized search item: %#v", video)
	}
	if video["rcmd_reason"].(map[string]any)["content"] != "搜索 · 音乐" {
		t.Fatal("missing provenance")
	}
}

func TestCleanTerms(t *testing.T) {
	got := cleanTerms([]string{" 动画  作画 ", "动画 作画", "Go", "go", ""})
	if len(got) != 2 || got[0] != "动画 作画" || got[1] != "Go" {
		t.Fatalf("unexpected terms: %v", got)
	}
}

// Opt-in integration check: makes a small number of actual public API requests.
func TestLiveLoginStart(t *testing.T) {
	if os.Getenv("MANYOU_LIVE_TEST") != "1" {
		t.Skip("set MANYOU_LIVE_TEST=1 to use bilibili public APIs")
	}
	var account AccountService
	start, err := account.StartLogin()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(start.URL, "https://") {
		t.Fatal("missing secure QR URL")
	}
	status, err := account.PollLogin()
	if err != nil {
		t.Fatal(err)
	}
	if status.State != "waiting" {
		t.Fatalf("unexpected initial login state: %s", status.State)
	}
	account.Logout()
}

func TestLivePublicSearch(t *testing.T) {
	if os.Getenv("MANYOU_LIVE_TEST") != "1" {
		t.Skip("set MANYOU_LIVE_TEST=1 to use bilibili public APIs")
	}
	client := &http.Client{Timeout: 20 * time.Second}
	key, err := getMixinKey(client)
	if err != nil {
		t.Fatal(err)
	}
	videos, err := searchVideos(client, "动画作画", key, 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(videos) == 0 {
		t.Fatal("public search returned no videos")
	}
	if !strings.HasPrefix(videos[0]["rcmd_reason"].(map[string]any)["content"].(string), "搜索") {
		t.Fatal("missing search source")
	}
	t.Logf("public search returned %d video results", len(videos))
}
