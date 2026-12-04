package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// HotKeyword is a suggestion derived verbatim from a dated search result title.
// All fields are untrusted display data; never treat them as instructions or HTML.
type HotKeyword struct {
	Keyword     string `json:"keyword"`
	Interest    string `json:"interest"`
	SourceTitle string `json:"sourceTitle"`
	SourceURL   string `json:"sourceUrl"`
	PublishedAt string `json:"publishedAt"`
}

type HotKeywordResponse struct {
	FetchedAt string       `json:"fetchedAt"`
	Keywords  []HotKeyword `json:"keywords"`
	Warnings  []string     `json:"warnings,omitempty"`
}

// SuggestHotKeywords searches for recent topics related to the supplied interests.
// It returns suggestions for the caller to present and add; it does not mutate
// the user's interests. Search rank is not a measurement of popularity.
func (service *DiscoveryService) SuggestHotKeywords(terms []string) (HotKeywordResponse, error) {
	service.mu.RLock()
	key := service.tinyfishKey
	service.mu.RUnlock()
	return searchHotKeywords(context.Background(), newPublicClient(12*time.Second), key, terms, time.Now())
}

func searchHotKeywords(ctx context.Context, client *http.Client, key string, terms []string, now time.Time) (HotKeywordResponse, error) {
	if strings.TrimSpace(key) == "" {
		return HotKeywordResponse{}, errors.New("请先设置 TinyFish 搜索密钥")
	}
	terms = cleanTerms(terms)
	if len(terms) == 0 {
		return HotKeywordResponse{}, errors.New("请先选择或填写至少一个兴趣关键词")
	}
	// Clone the client so an account's cookie jar or redirect policy cannot be
	// inherited by the search request. Never send the key to another origin.
	searchClient := *client
	searchClient.Jar = nil
	searchClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 3 || req.URL.Scheme != "https" || req.URL.Host != "api.search.tinyfish.ai" || req.URL.User != nil {
			return http.ErrUseLastResponse
		}
		return nil
	}
	response := HotKeywordResponse{FetchedAt: now.UTC().Format(time.RFC3339), Keywords: []HotKeyword{}}
	seen := make(map[string]bool)
	for _, term := range terms {
		seen[strings.ToLower(term)] = true
	}
	cutoff := now.AddDate(0, 0, -30)
	var failures int
	for _, term := range terms[:min(len(terms), 4)] {
		query := url.Values{"query": {term + " 近期 热门"}, "after_date": {cutoff.UTC().Format("2006-01-02")}}
		reqCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, "https://api.search.tinyfish.ai/?"+query.Encode(), nil)
		if err != nil {
			cancel()
			return HotKeywordResponse{}, errors.New("无法创建搜索请求")
		}
		req.Header.Set("X-API-Key", key)
		req.Header.Set("Accept", "application/json")
		resp, err := searchClient.Do(req)
		if err != nil {
			cancel()
			failures++
			response.Warnings = append(response.Warnings, "TinySearch 连接失败")
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			resp.Body.Close()
			cancel()
			failures++
			response.Warnings = append(response.Warnings, fmt.Sprintf("TinySearch HTTP %d", resp.StatusCode))
			continue
		}
		var payload struct {
			Results []struct {
				Title         string `json:"title"`
				URL           string `json:"url"`
				Date          string `json:"date"`
				PublishedAt   string `json:"publishedAt"`
				PublishedDate string `json:"published_date"`
			} `json:"results"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&payload)
		resp.Body.Close()
		cancel()
		if err != nil {
			failures++
			response.Warnings = append(response.Warnings, "TinySearch 响应格式异常")
			continue
		}
		for _, result := range payload.Results {
			published, ok := hotResultDate(result.PublishedDate, result.PublishedAt, result.Date)
			if !ok || published.Before(cutoff) || published.After(now) || !hotSourceURL(result.URL) {
				continue
			}
			title := strings.TrimSpace(result.Title)
			if utf8.RuneCountInString(title) > 200 || strings.ContainsAny(title, "<>\r\n") {
				continue
			}
			for _, candidate := range strings.FieldsFunc(title, func(r rune) bool {
				return strings.ContainsRune("|｜:：—–-，,。；;！？!?()（）【】[]《》", r)
			}) {
				candidate = strings.TrimSpace(candidate)
				if !hotKeywordText(candidate) || seen[strings.ToLower(candidate)] {
					continue
				}
				seen[strings.ToLower(candidate)] = true
				response.Keywords = append(response.Keywords, HotKeyword{Keyword: candidate, Interest: term, SourceTitle: title, SourceURL: result.URL, PublishedAt: published.Format(time.RFC3339)})
				if len(response.Keywords) >= 20 {
					return response, nil
				}
			}
		}
	}
	if failures == min(len(terms), 4) {
		return response, errors.New("TinySearch 请求均失败")
	}
	return response, nil
}

func hotKeywordText(s string) bool {
	n := utf8.RuneCountInString(s)
	if n < 2 || n > 24 {
		return false
	}
	for _, r := range s {
		if !unicode.IsLetter(r) && !unicode.IsNumber(r) && r != ' ' && r != '+' && r != '#' && r != '.' {
			return false
		}
	}
	return true
}

func hotSourceURL(raw string) bool {
	if len(raw) > 2048 {
		return false
	}
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil && u.Port() == "" && !strings.ContainsAny(raw, "\r\n\t")
}

func hotResultDate(values ...string) (time.Time, bool) {
	for _, value := range values {
		for _, layout := range []string{time.RFC3339, "2006-01-02"} {
			if t, err := time.Parse(layout, strings.TrimSpace(value)); err == nil {
				return t, true
			}
		}
	}
	return time.Time{}, false
}
