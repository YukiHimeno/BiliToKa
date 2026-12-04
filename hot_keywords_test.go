package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestHotKeywordsNeedKey(t *testing.T) {
	calls := 0
	client := &http.Client{Transport: testTransport(func(*http.Request) (*http.Response, error) {
		calls++
		return nil, fmt.Errorf("unexpected request")
	})}
	_, err := searchHotKeywords(context.Background(), client, " \t", []string{"模型"}, time.Now())
	if err == nil || calls != 0 {
		t.Fatalf("missing key: err=%v calls=%d", err, calls)
	}
}

func TestHotKeywordsEvidenceAndIsolation(t *testing.T) {
	now := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	jar, _ := cookiejar.New(nil)
	searchURL, _ := url.Parse("https://api.search.tinyfish.ai/")
	jar.SetCookies(searchURL, []*http.Cookie{{Name: "session", Value: "private"}})
	client := &http.Client{Jar: jar}
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host != "api.search.tinyfish.ai" || req.Header.Get("X-API-Key") != "secret" || req.Header.Get("Cookie") != "" {
			t.Errorf("unexpected destination or credentials: %s", req.URL.Host)
		}
		if req.URL.Query().Get("after_date") != "2026-11-05" || !strings.Contains(req.URL.Query().Get("query"), "模型") {
			t.Errorf("incorrect search query: %s", req.URL.RawQuery)
		}
		return jsonResponse(`{"results":[
			{"title":"微缩模型展览：模型","url":"https://example.org/article","published_date":"2026-12-01"},
			{"title":"微缩模型展览","url":"https://example.org/article2","date":"2026-12-02"},
			{"title":"过期话题","url":"https://example.org/old","date":"2020-01-01"},
			{"title":"无日期话题","url":"https://example.org/unknown"},
			{"title":"未来话题","url":"https://example.org/future","date":"2027-01-01"},
			{"title":"不安全来源","url":"javascript:alert(1)","date":"2026-12-01"},
			{"title":"<script>恶意内容</script>","url":"https://example.org/x","date":"2026-12-01"}
		]}`), nil
	})
	result, err := searchHotKeywords(context.Background(), client, "secret", []string{"模型"}, now)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Keywords) != 1 || result.Keywords[0].Keyword != "微缩模型展览" || result.Keywords[0].SourceURL != "https://example.org/article" || result.Keywords[0].Interest != "模型" {
		t.Fatalf("unexpected suggestions: %+v", result.Keywords)
	}
}

func TestHotKeywordsRedirectDoesNotLeakKey(t *testing.T) {
	calls := 0
	client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: http.StatusFound, Header: http.Header{"Location": []string{"https://other.example/"}}, Body: http.NoBody}, nil
	})}
	_, err := searchHotKeywords(context.Background(), client, "secret", []string{"模型"}, time.Now())
	if err == nil || calls != 1 {
		t.Fatalf("redirect: err=%v calls=%d", err, calls)
	}
}

func TestHotKeywordsPartialFailure(t *testing.T) {
	calls := 0
	client := &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if calls == 1 {
			return nil, fmt.Errorf("secret transport error")
		}
		return jsonResponse(`{"results":[{"title":"手工模型新品","url":"https://example.org/news","date":"2026-12-01"}]}`), nil
	})}
	result, err := searchHotKeywords(context.Background(), client, "secret", []string{"动画", "模型"}, time.Date(2026, 12, 5, 0, 0, 0, 0, time.UTC))
	if err != nil || len(result.Keywords) != 1 || len(result.Warnings) != 1 || strings.Contains(result.Warnings[0], "secret") {
		t.Fatalf("partial failure: result=%+v err=%v", result, err)
	}
}
