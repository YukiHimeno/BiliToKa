package main

import (
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"testing"
)

func TestRecommendWideDeepOfficialFeed(t *testing.T) {
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	http.DefaultTransport = wdTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/x/web-interface/view/detail" || r.Header.Get("Cookie") != "" {
			t.Fatalf("unexpected public request: %s", r.URL.Path)
		}
		id := r.URL.Query().Get("bvid")
		tag, author := "negative", 2
		if id == "BV1234567891" {
			tag, author = "positive", 1
		}
		return wdResponse(fmt.Sprintf(`{"code":0,"data":{"View":{"owner":{"mid":%d},"stat":{"view":100}},"Tags":[{"tag_name":%q}]}}`, author, tag)), nil
	})
	jar, _ := cookiejar.New(nil)
	u, _ := url.Parse(bilibiliAPI)
	jar.SetCookies(u, []*http.Cookie{{Name: "session", Value: "secret"}})
	account := AccountService{userID: 1, client: &http.Client{Jar: jar, Transport: wdTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "api.bilibili.com" || r.Header.Get("Cookie") == "" {
			t.Fatal("account session missing or wrong host")
		}
		switch r.URL.Path {
		case "/x/web-interface/nav":
			return wdResponse(`{"data":{"wbi_img":{"img_url":"https://i/12345678901234567890123456789012.png","sub_url":"https://i/12345678901234567890123456789012.png"}}}`), nil
		case "/x/web-interface/wbi/index/top/feed/rcmd":
			if r.URL.Query().Get("w_rid") == "" || r.URL.Query().Get("ps") != "30" {
				t.Fatal("feed request is not signed or bounded")
			}
			return wdResponse(fmt.Sprintf(`{"code":0,"data":{"item":[
				{"goto":"av","bvid":"BV1234567890","title":"first","pic":"https://i/a","duration":10,"pubdate":1,"owner":{"mid":2,"name":"creator"}},
				{"goto":"av","bvid":"BV1234567891","title":"second","pic":"https://i/b","duration":10,"pubdate":1,"owner":{"mid":1,"name":"creator"}},
				{"goto":"av","bvid":"BV1234567892","title":"blocked","pic":"https://i/c","duration":10,"pubdate":1,"owner":{"mid":3,"name":%q}},
				{"goto":"ad","bvid":"BV1234567893"}]}}`, mediaNames[0])), nil
		default:
			t.Fatalf("unexpected account request %s", r.URL.Path)
			return nil, nil
		}
	})}}
	model := wdTrain([]wideDeepSample{{Video: wideDeepVideo{Author: 1, Tags: []string{"positive"}}, Label: 1}, {Video: wideDeepVideo{Author: 2, Tags: []string{"negative"}}, Label: 0}})
	result, err := account.RecommendWideDeep(model, 1)
	if err != nil || len(result.Videos) != 1 || result.Videos[0]["bvid"] != "BV1234567891" {
		t.Fatalf("unexpected selection: %+v, %v", result, err)
	}
	if !strings.Contains(stringValue(result.Videos[0]["rcmd_reason"].(map[string]any)["content"]), "官方推荐") {
		t.Fatal("recommendation source missing")
	}
}

func TestTrainingCountsRecentDuplicateRecords(t *testing.T) {
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	details := 0
	http.DefaultTransport = wdTransport(func(r *http.Request) (*http.Response, error) {
		details++
		return wdResponse(`{"code":0,"data":{"View":{"owner":{"mid":42}},"Tags":[{"tag_name":"tag"}]}}`), nil
	})
	account := AccountService{userID: 1, client: &http.Client{Transport: wdTransport(func(r *http.Request) (*http.Response, error) {
		return wdResponse(`{"code":0,"data":[{"bvid":"BV1234567890","progress":-1,"duration":100},{"bvid":"BV1234567890","progress":10,"duration":100},{"bvid":"BV1234567891","progress":10,"duration":100},{"bvid":"BV1234567892","progress":10,"duration":100}]}`), nil
	})}}
	result, err := account.TrainWideDeep(3)
	if err != nil || result.Read != 3 || result.Skipped != 1 || result.Model.Samples != 2 || details != 2 || result.Truncated {
		t.Fatalf("unexpected history training: %+v, details=%d, err=%v", result, details, err)
	}
}

func TestBilibiliSessionRedirectRestricted(t *testing.T) {
	client := bilibiliSessionClient(&http.Client{})
	for _, target := range []string{"https://evil.example/", "http://api.bilibili.com/", "https://api.bilibili.com:443/"} {
		req, _ := http.NewRequest("GET", target, nil)
		if client.CheckRedirect(req, nil) != http.ErrUseLastResponse {
			t.Fatalf("redirect permitted: %s", target)
		}
	}
}
