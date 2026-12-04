package main

import (
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"testing"
	"time"
)

func TestAccountSearchFallbackIsBoundedAndRestricted(t *testing.T) {
	jar, _ := cookiejar.New(nil)
	origin, _ := url.Parse("https://api.bilibili.com")
	jar.SetCookies(origin, []*http.Cookie{{Name: "SESSDATA", Value: "test"}})
	count := 0
	client := &http.Client{Jar: jar, Timeout: time.Second, Transport: testTransport(func(r *http.Request) (*http.Response, error) {
		count++
		if r.URL.Host != "api.bilibili.com" || r.Header.Get("Cookie") == "" {
			t.Error("account search must use only the bilibili session")
		}
		return jsonResponse(`{"code":0,"data":{"result":[]}}`), nil
	})}
	account := &AccountService{client: client, userID: 1}
	if _, err := account.fallbackSearch("动画", "01234567890123456789012345678901", 1); err != nil {
		t.Fatal(err)
	}
	if _, err := account.fallbackSearch("音乐", "01234567890123456789012345678901", 1); err == nil {
		t.Fatal("cooldown not enforced")
	}
	if count != 1 {
		t.Fatalf("unexpected request count: %d", count)
	}
}
