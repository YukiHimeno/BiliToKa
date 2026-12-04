package main

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type testTransport func(*http.Request) (*http.Response, error)

func (f testTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }
func jsonResponse(body string) *http.Response {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
}

func TestTinySearchIsAnonymousAndValidatesURLs(t *testing.T) {
	var tinyCalls, biliCalls int
	client := newPublicClient(time.Second)
	if client.Jar != nil {
		t.Fatal("anonymous discovery must not have a cookie jar")
	}
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		if req.Header.Get("Cookie") != "" {
			t.Error("search or detail request contained cookies")
		}
		switch req.URL.Hostname() {
		case "api.search.tinyfish.ai":
			tinyCalls++
			if req.Header.Get("X-API-Key") != "test-key" {
				t.Error("missing TinyFish key")
			}
			if req.URL.Query().Get("include_domains") != "bilibili.com" {
				t.Error("missing domain filter")
			}
			return jsonResponse(`{"results":[{"url":"https://evil.example/video/BV1234567890"},{"url":"https://www.bilibili.com/video/BV1234567890"},{"url":"https://www.bilibili.com/video/BV1234567890"}]}`), nil
		case "api.bilibili.com":
			biliCalls++
			if req.Header.Get("X-API-Key") != "" {
				t.Error("TinyFish key leaked to bilibili")
			}
			return jsonResponse(`{"code":0,"data":{"aid":123,"bvid":"BV1234567890","title":"测试视频","duration":60,"owner":{"mid":1,"name":"UP"},"stat":{"view":100}}}`), nil
		default:
			return nil, fmt.Errorf("unexpected host %s", req.URL.Hostname())
		}
	})
	items, err := tinyfishVideos(client, "动画", "test-key", 0)
	if err != nil {
		t.Fatal(err)
	}
	if tinyCalls != 1 || biliCalls != 1 || len(items) != 1 {
		t.Fatalf("calls=%d/%d, items=%d", tinyCalls, biliCalls, len(items))
	}
}

func TestTinySearchDoesNotForwardKeyOnRedirect(t *testing.T) {
	calls := 0
	client := newPublicClient(time.Second)
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		return &http.Response{StatusCode: http.StatusFound, Header: http.Header{"Location": []string{"https://other.example/"}}, Body: io.NopCloser(strings.NewReader(""))}, nil
	})
	_, err := tinyfishVideos(client, "动画", "secret", 0)
	if err == nil || calls != 1 {
		t.Fatalf("cross-host redirect was followed: calls=%d, error=%v", calls, err)
	}
}

func TestRandomVideoHasBoundedRequests(t *testing.T) {
	requests := 0
	client := newPublicClient(time.Second)
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		requests++
		if req.Header.Get("Cookie") != "" {
			t.Error("random discovery contained cookies")
		}
		return jsonResponse(`{"code":-404}`), nil
	})
	if got := randomVideo(client, 1000000, 100); got != nil {
		t.Fatal("inaccessible IDs must not become candidates")
	}
	if requests > 3 {
		t.Fatalf("random exploration exceeded request budget: %d", requests)
	}
}

func TestRandomVideoCandidateSkipsSparseFilteredAndDuplicate(t *testing.T) {
	calls := 0
	ids := map[string]bool{}
	client := newPublicClient(time.Second)
	client.Transport = testTransport(func(req *http.Request) (*http.Response, error) {
		id := req.URL.Query().Get("aid")
		if ids[id] {
			t.Fatalf("ID %s requested twice", id)
		}
		ids[id] = true
		calls++
		if calls == 1 {
			return jsonResponse(`{"code":-404}`), nil
		}
		name := "UP"
		bvid := "BV1234567890"
		if calls == 2 {
			name = mediaNames[0]
		}
		if calls == 4 {
			bvid = "BV0987654321"
		}
		return jsonResponse(fmt.Sprintf(`{"code":0,"data":{"aid":%s,"bvid":%q,"title":"视频","pic":"https://example.com/pic","duration":60,"pubdate":1,"owner":{"mid":1,"name":%q}}}`, id, bvid, name)), nil
	})
	item, err := randomVideoCandidate(client, 4, 10, map[string]bool{"BV1234567890": true})
	if err != nil || calls != 4 || stringValue(item["bvid"]) != "BV0987654321" {
		t.Fatalf("item=%v calls=%d err=%v", item, calls, err)
	}
}

func TestRandomVideoCandidateErrorsAndBudget(t *testing.T) {
	for _, tc := range []struct {
		name          string
		body          string
		transportErr  error
		wantExhausted bool
		wantCalls     int
	}{
		{"sparse", `{"code":-404}`, nil, true, 3},
		{"rate limited", `{"code":-412}`, nil, false, 1},
		{"network", "", errors.New("network failure"), false, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			client := newPublicClient(time.Second)
			client.Transport = testTransport(func(*http.Request) (*http.Response, error) {
				calls++
				if tc.transportErr != nil {
					return nil, tc.transportErr
				}
				return jsonResponse(tc.body), nil
			})
			item, err := randomVideoCandidate(client, 3, 100, nil)
			if item != nil || err == nil || errors.Is(err, errRandomVideoExhausted) != tc.wantExhausted || calls != tc.wantCalls {
				t.Fatalf("item=%v err=%v calls=%d", item, err, calls)
			}
			if tc.transportErr != nil && !errors.Is(err, tc.transportErr) {
				t.Fatalf("network error lost: %v", err)
			}
		})
	}
}

func TestExtractBVID(t *testing.T) {
	for _, input := range []string{"https://evil.example/video/BV1234567890", "https://www.bilibili.com.evil.example/video/BV1234567890", "http://www.bilibili.com/video/BV1234567890", "https://www.bilibili.com/read/BV1234567890"} {
		if extractBVID(input) != "" {
			t.Errorf("accepted invalid URL %s", input)
		}
	}
	if got := extractBVID("https://www.bilibili.com/video/BV1234567890/?p=1"); got != "BV1234567890" {
		t.Fatalf("valid video rejected: %q", got)
	}
}
