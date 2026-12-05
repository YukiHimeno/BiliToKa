package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"sync"
	"time"
)

// AccountService owns a temporary account session; discovery can use it only
// for a single bounded fallback search after anonymous discovery fails.
type AccountService struct {
	mu         sync.Mutex
	client     *http.Client
	qrKey      string
	userID     int64
	userName   string
	lastSearch time.Time
}

type loginStart struct {
	URL string `json:"url"`
}
type loginStatus struct {
	State string `json:"state"`
	Name  string `json:"name,omitempty"`
}

func (account *AccountService) StartLogin() (loginStart, error) {
	account.mu.Lock()
	defer account.mu.Unlock()
	jar, err := cookiejar.New(nil)
	if err != nil {
		return loginStart{}, err
	}
	client := &http.Client{Timeout: 12 * time.Second, Jar: jar}
	var payload struct {
		Code int `json:"code"`
		Data struct {
			URL string `json:"url"`
			Key string `json:"qrcode_key"`
		} `json:"data"`
	}
	if err := getJSON(client, "https://passport.bilibili.com/x/passport-login/web/qrcode/generate", &payload); err != nil {
		return loginStart{}, errors.New("无法生成登录二维码")
	}
	parsed, err := url.Parse(payload.Data.URL)
	if payload.Code != 0 || err != nil || parsed.Scheme != "https" || (parsed.Hostname() != "passport.bilibili.com" && parsed.Hostname() != "account.bilibili.com" && parsed.Hostname() != "www.bilibili.com") || payload.Data.Key == "" {
		return loginStart{}, errors.New("登录二维码响应无效")
	}
	account.client, account.qrKey, account.userID, account.userName = client, payload.Data.Key, 0, ""
	return loginStart{URL: payload.Data.URL}, nil
}

func (account *AccountService) PollLogin() (loginStatus, error) {
	account.mu.Lock()
	defer account.mu.Unlock()
	if account.client == nil || account.qrKey == "" {
		return loginStatus{}, errors.New("请先生成二维码")
	}
	endpoint := "https://passport.bilibili.com/x/passport-login/web/qrcode/poll?" + url.Values{"qrcode_key": {account.qrKey}}.Encode()
	var payload struct {
		Code int `json:"code"`
		Data struct {
			Code int `json:"code"`
		} `json:"data"`
	}
	if err := getJSON(account.client, endpoint, &payload); err != nil {
		return loginStatus{}, errors.New("登录状态查询失败")
	}
	if payload.Code != 0 {
		return loginStatus{}, errors.New("登录状态响应异常")
	}
	switch payload.Data.Code {
	case 86101:
		return loginStatus{State: "waiting"}, nil
	case 86090:
		return loginStatus{State: "confirm"}, nil
	case 86038:
		account.qrKey = ""
		return loginStatus{State: "expired"}, nil
	case 0:
		var nav struct {
			Code int `json:"code"`
			Data struct {
				ID     json.Number `json:"mid"`
				Name   string      `json:"uname"`
				Logged bool        `json:"isLogin"`
			} `json:"data"`
		}
		if err := getJSON(account.client, bilibiliAPI+"/x/web-interface/nav", &nav); err != nil || nav.Code != 0 || !nav.Data.Logged {
			return loginStatus{}, errors.New("登录成功，但无法验证账号")
		}
		id, err := nav.Data.ID.Int64()
		if err != nil || id <= 0 {
			return loginStatus{}, errors.New("无法确认账号身份")
		}
		account.userID, account.userName, account.qrKey = id, nav.Data.Name, ""
		return loginStatus{State: "logged-in", Name: nav.Data.Name}, nil
	default:
		return loginStatus{}, fmt.Errorf("登录状态异常 (%d)", payload.Data.Code)
	}
}

func (account *AccountService) Logout() {
	account.mu.Lock()
	defer account.mu.Unlock()
	account.client, account.qrKey, account.userID, account.userName = nil, "", 0, ""
	account.lastSearch = time.Time{}
}

// fallbackSearch permits at most one account search per five minutes, only
// against the fixed bilibili endpoint, and never shares the jar with TinyFish.
func (account *AccountService) fallbackSearch(term, mixin string, page int) ([]map[string]any, error) {
	account.mu.Lock()
	defer account.mu.Unlock()
	if account.client == nil || account.userID == 0 {
		return nil, errors.New("未登录")
	}
	if time.Since(account.lastSearch) < 5*time.Minute {
		return nil, errors.New("账号搜索冷却中")
	}
	account.lastSearch = time.Now()
	client := *account.client
	client.CheckRedirect = func(next *http.Request, via []*http.Request) error {
		if len(via) >= 3 || next.URL.Scheme != "https" || next.URL.Host != "api.bilibili.com" {
			return http.ErrUseLastResponse
		}
		return nil
	}
	videos, err := searchVideos(&client, term, mixin, page)
	for _, video := range videos {
		video["rcmd_reason"] = map[string]any{"content": "账号搜索 · " + term}
	}
	return videos, err
}

func (account *AccountService) FollowedCreators() ([]string, error) {
	account.mu.Lock()
	defer account.mu.Unlock()
	if account.client == nil || account.userID == 0 {
		return nil, errors.New("请先登录 bilibili")
	}
	endpoint := bilibiliAPI + "/x/relation/followings?" + url.Values{"vmid": {fmt.Sprint(account.userID)}, "pn": {"1"}, "ps": {"50"}}.Encode()
	var payload struct {
		Code int `json:"code"`
		Data struct {
			List []struct {
				Name string `json:"uname"`
			} `json:"list"`
		} `json:"data"`
	}
	if err := getJSON(account.client, endpoint, &payload); err != nil {
		return nil, errors.New("读取关注列表失败")
	}
	if payload.Code != 0 {
		return nil, fmt.Errorf("读取关注列表失败 (%d)", payload.Code)
	}
	names := make([]string, 0, len(payload.Data.List))
	for _, item := range payload.Data.List {
		if item.Name != "" {
			names = append(names, item.Name)
		}
	}
	return names, nil
}
