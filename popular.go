package main

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
)

//go:embed src/blocked-names.json
var encodedBlockedNames []byte

var mediaNames = func() []string {
	var encoded string
	if err := json.Unmarshal(encodedBlockedNames, &encoded); err != nil {
		panic(err)
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		panic(err)
	}
	var names []string
	if err := json.Unmarshal(data, &names); err != nil {
		panic(err)
	}
	return names
}()

func acceptableVideo(item map[string]any) bool {
	owner, ok := item["owner"].(map[string]any)
	if !ok || numberValue(owner["mid"]) <= 0 || strings.TrimSpace(stringValue(owner["name"])) == "" {
		return false
	}
	name := strings.ToLower(stringValue(owner["name"]))
	for _, blocked := range mediaNames {
		if strings.Contains(name, strings.ToLower(blocked)) {
			return false
		}
	}
	return stringValue(item["title"]) != "" && strings.HasPrefix(stringValue(item["pic"]), "https://") && numberValue(item["duration"]) > 0 && numberValue(item["pubdate"]) > 0
}

func popularVideos(client *http.Client, terms []string) ([]map[string]any, error) {
	var payload struct {
		Code int `json:"code"`
		Data struct {
			List []map[string]any `json:"list"`
		} `json:"data"`
	}
	if err := getJSON(client, bilibiliAPI+"/x/web-interface/popular?ps=50&pn=1", &payload); err != nil {
		return nil, err
	}
	if payload.Code != 0 {
		return nil, errors.New("接口不可用")
	}
	var result []map[string]any
	for _, raw := range payload.Data.List {
		item := normalizePublicItem(raw)
		if item == nil || !acceptableVideo(item) {
			continue
		}
		title := strings.ToLower(stringValue(item["title"]))
		for _, term := range terms {
			term = strings.TrimSpace(strings.TrimSuffix(strings.TrimSuffix(term, " 分析"), " 入门"))
			if len([]rune(term)) >= 2 && strings.Contains(title, strings.ToLower(term)) {
				item["rcmd_reason"] = map[string]any{"content": "热门榜"}
				result = append(result, item)
				break
			}
		}
		if len(result) == 2 {
			break
		}
	}
	return result, nil
}
