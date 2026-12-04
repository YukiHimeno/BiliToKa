package main

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"time"
)

// FollowedCreatorIDs reads the account's follow list for the local similarity
// exception. It never alters the remote account and fails if the list is partial.
func (account *AccountService) FollowedCreatorIDs() ([]int64, error) {
	account.mu.Lock()
	defer account.mu.Unlock()
	if account.client == nil || account.userID == 0 {
		return nil, errors.New("请先登录 bilibili")
	}
	client := bilibiliSessionClient(account.client)
	deadline := time.Now().Add(30 * time.Second)
	ids := make([]int64, 0)
	for page := 1; page <= 100 && time.Now().Before(deadline); page++ {
		endpoint := bilibiliAPI + "/x/relation/followings?" + url.Values{"vmid": {fmt.Sprint(account.userID)}, "pn": {strconv.Itoa(page)}, "ps": {"50"}}.Encode()
		var payload struct {
			Code int `json:"code"`
			Data struct {
				List []struct {
					Mid int64 `json:"mid"`
				} `json:"list"`
				Total int `json:"total"`
			} `json:"data"`
		}
		if err := getJSON(&client, endpoint, &payload); err != nil {
			return nil, errors.New("读取关注 UID 失败")
		}
		if payload.Code != 0 {
			return nil, fmt.Errorf("读取关注 UID 失败 (%d)", payload.Code)
		}
		for _, item := range payload.Data.List {
			if item.Mid > 0 {
				ids = append(ids, item.Mid)
			}
		}
		if len(payload.Data.List) == 0 && payload.Data.Total > len(ids) {
			return nil, errors.New("关注列表不完整")
		}
		if (payload.Data.Total > 0 && len(ids) >= payload.Data.Total) || (payload.Data.Total == 0 && len(payload.Data.List) < 50) {
			return ids, nil
		}
	}
	return nil, errors.New("关注列表过大或查询超时")
}
