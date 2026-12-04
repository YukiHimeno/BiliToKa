package main

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestFollowedCreatorIDs(t *testing.T) {
	calls := 0
	account := AccountService{userID: 123, client: &http.Client{Timeout: time.Second, Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		calls++
		if req.URL.Host != "api.bilibili.com" || !strings.Contains(req.URL.Path, "/followings") {
			t.Error("unexpected endpoint")
		}
		return jsonResponse(`{"code":0,"data":{"total":2,"list":[{"mid":5},{"mid":9}]}}`), nil
	})}}
	ids, err := account.FollowedCreatorIDs()
	if err != nil || len(ids) != 2 || ids[0] != 5 || ids[1] != 9 || calls != 1 {
		t.Fatalf("unexpected ids %v, error %v, calls %d", ids, err, calls)
	}
}

func TestFollowedCreatorIDsRejectsPartialList(t *testing.T) {
	account := AccountService{userID: 123, client: &http.Client{Transport: testTransport(func(req *http.Request) (*http.Response, error) {
		return jsonResponse(`{"code":0,"data":{"total":5,"list":[]}}`), nil
	})}}
	if _, err := account.FollowedCreatorIDs(); err == nil {
		t.Fatal("partial followings accepted")
	}
}
