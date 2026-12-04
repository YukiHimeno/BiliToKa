package main

import (
	"io"
	"math"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"testing"

	"github.com/egoist/mygo"
)

type wdTransport func(*http.Request) (*http.Response, error)

func (f wdTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func wdResponse(body string) *http.Response {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}
}

func TestWideDeepServiceBinds(t *testing.T) {
	mygo.Bind(&AccountService{})
}

func TestWideDeepHistoryAndAnonymousDetails(t *testing.T) {
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	details := 0
	http.DefaultTransport = wdTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/x/web-interface/view/detail" {
			t.Fatalf("unexpected public request %s", r.URL.Path)
		}
		if r.Header.Get("Cookie") != "" {
			t.Fatal("account cookie leaked to public metadata")
		}
		details++
		return wdResponse(`{"code":0,"data":{"View":{"owner":{"mid":42},"stat":{"view":100,"like":10,"favorite":4}},"Tags":[{"tag_name":"动画"}]}}`), nil
	})
	jar, _ := cookiejar.New(nil)
	u, _ := url.Parse(bilibiliAPI)
	jar.SetCookies(u, []*http.Cookie{{Name: "session", Value: "secret"}})
	account := AccountService{userID: 1, client: &http.Client{Jar: jar, Transport: wdTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/x/v2/history" || r.Header.Get("Cookie") == "" {
			t.Fatal("history request missing account session")
		}
		return wdResponse(`{"code":0,"data":[{"bvid":"BV1234567890","progress":-1,"duration":100},{"bvid":"BV1234567891","progress":10,"duration":100},{"bvid":"BV1234567892","progress":5,"duration":0}]}`), nil
	})}}
	result, err := account.TrainWideDeep(3)
	if err != nil {
		t.Fatal(err)
	}
	if result.Model.Samples != 2 || result.Model.Positives != 1 || result.Skipped != 1 || details != 2 {
		t.Fatalf("unexpected result: %+v details=%d", result, details)
	}
	ranked, err := account.RankWideDeep(result.Model, []string{"BV1234567890", "invalid"})
	if err != nil {
		t.Fatal(err)
	}
	if len(ranked.Scores) != 1 || len(ranked.Skipped) != 1 || math.IsNaN(ranked.Scores[0].Score) {
		t.Fatalf("unexpected ranking: %+v", ranked)
	}
}
func TestWideDeepLearnsRealLabels(t *testing.T) {
	positive := wideDeepVideo{Author: 1, Tags: []string{"positive"}}
	negative := wideDeepVideo{Author: 2, Tags: []string{"negative"}}
	model := wdTrain([]wideDeepSample{{Video: positive, Label: 1}, {Video: negative, Label: 0}})
	x, k := wdFeatures(positive)
	p, _ := wdForward(&model, x, k)
	x, k = wdFeatures(negative)
	n, _ := wdForward(&model, x, k)
	if p <= n {
		t.Fatalf("positive=%v negative=%v", p, n)
	}
	positive.BVID = "BV1234567890"
	negative.BVID = "BV1234567891"
	scores, err := (&AccountService{}).ScoreWideDeep(model, []wideDeepVideo{positive, negative})
	if err != nil || len(scores) != 2 || scores[0].Score <= scores[1].Score {
		t.Fatalf("local candidate scoring: %+v, %v", scores, err)
	}
	if _, ok := wdLabel(-2, 100); ok {
		t.Fatal("unknown progress treated as label")
	}
	if label, ok := wdLabel(-1, 100); !ok || label != 1 {
		t.Fatal("completed progress not recognized")
	}
}
