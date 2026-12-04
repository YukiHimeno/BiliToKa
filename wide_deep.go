package main

// Wide & Deep integration inspired by tLLWtG/bilibili-Recommender's model.py.
// The upstream MIT license is reproduced in BILIBILI-RECOMMENDER-LICENSE.txt.
// This implementation deliberately does not copy its fabricated favorite progress.

import (
	"errors"
	"fmt"
	"hash/fnv"
	"math"
	"math/rand"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const wdInputs = 32
const wdHidden = 8

var wdBVID = regexp.MustCompile(`^BV[0-9A-Za-z]{10}$`)

type wideDeepVideo struct {
	BVID      string   `json:"bvid"`
	Author    int64    `json:"author"`
	Tags      []string `json:"tags"`
	Views     float64  `json:"views"`
	Likes     float64  `json:"likes"`
	Favorites float64  `json:"favorites"`
}
type wideDeepSample struct {
	Video wideDeepVideo
	Label float64
}

// WideDeepModel contains learned parameters, not cookies or raw watch history.
// It is returned to the caller, which controls whether and where to persist it.
type WideDeepModel struct {
	Version    int                         `json:"version"`
	Samples    int                         `json:"samples"`
	Positives  int                         `json:"positives"`
	Wide       map[string]float64          `json:"wide"`
	Input      [wdHidden][wdInputs]float64 `json:"input"`
	HiddenBias [wdHidden]float64           `json:"hiddenBias"`
	Output     [wdHidden]float64           `json:"output"`
	Bias       float64                     `json:"bias"`
}
type WideDeepTraining struct {
	Model     WideDeepModel `json:"model"`
	Skipped   int           `json:"skipped"`
	Read      int           `json:"read"`
	Truncated bool          `json:"truncated"`
}
type WideDeepScore struct {
	BVID  string  `json:"bvid"`
	Score float64 `json:"score"`
}
type WideDeepRanking struct {
	Scores  []WideDeepScore `json:"scores"`
	Skipped []string        `json:"skipped"`
}

func wdKeys(v wideDeepVideo) []string {
	keys := make([]string, 0, len(v.Tags)+1)
	if v.Author > 0 {
		keys = append(keys, "a:"+strconv.FormatInt(v.Author, 10))
	}
	seen := map[string]bool{}
	for _, tag := range v.Tags {
		tag = strings.TrimSpace(tag)
		if tag != "" && !seen[tag] {
			seen[tag] = true
			keys = append(keys, "t:"+tag)
		}
	}
	return keys
}
func wdFeatures(v wideDeepVideo) ([wdInputs]float64, []string) {
	var x [wdInputs]float64
	keys := wdKeys(v)
	for _, key := range keys {
		h := fnv.New32a()
		_, _ = h.Write([]byte(key))
		x[int(h.Sum32()%uint32(wdInputs-1))]++
	}
	if len(keys) > 0 {
		for i := 0; i < wdInputs-1; i++ {
			x[i] /= float64(len(keys))
		}
	}
	// Log-scaled engagement avoids the near-universal saturation in upstream's quality score.
	views := math.Max(0, v.Views)
	likes := math.Max(0, v.Likes)
	favs := math.Max(0, v.Favorites)
	x[wdInputs-1] = math.Min(1, math.Log1p(views)/20)*0.4 + math.Min(1, (likes+favs)/math.Max(1, views)*10)*0.6
	return x, keys
}
func wdForward(m *WideDeepModel, x [wdInputs]float64, keys []string) (float64, [wdHidden]float64) {
	z := m.Bias
	for _, key := range keys {
		z += m.Wide[key]
	}
	var hidden [wdHidden]float64
	for i := range hidden {
		a := m.HiddenBias[i]
		for j, v := range x {
			a += m.Input[i][j] * v
		}
		hidden[i] = math.Tanh(a)
		z += m.Output[i] * hidden[i]
	}
	z = math.Max(-35, math.Min(35, z))
	return 1 / (1 + math.Exp(-z)), hidden
}
func wdTrain(samples []wideDeepSample) WideDeepModel {
	m := WideDeepModel{Version: 1, Samples: len(samples), Wide: map[string]float64{}}
	r := rand.New(rand.NewSource(1))
	for i := range m.Input {
		for j := range m.Input[i] {
			m.Input[i][j] = (r.Float64() - .5) * .1
		}
		m.Output[i] = (r.Float64() - .5) * .1
	}
	for _, s := range samples {
		if s.Label == 1 {
			m.Positives++
		}
	}
	// Both branches minimize binary cross entropy on observed progress labels.
	for epoch := 0; epoch < 30; epoch++ {
		for _, s := range samples {
			x, keys := wdFeatures(s.Video)
			p, h := wdForward(&m, x, keys)
			e := p - s.Label
			rate := .025
			m.Bias -= rate * e
			for _, key := range keys {
				m.Wide[key] -= rate * (e + 0.002*m.Wide[key])
			}
			for i := range h {
				grad := e * m.Output[i] * (1 - h[i]*h[i])
				m.Output[i] -= rate * e * h[i]
				m.HiddenBias[i] -= rate * grad
				for j := range x {
					m.Input[i][j] -= rate * grad * x[j]
				}
			}
		}
	}
	return m
}
func wdLabel(progress, duration int64) (float64, bool) {
	if duration <= 0 || progress < -1 {
		return 0, false
	}
	if progress == -1 {
		return 1, true
	}
	if float64(progress)/float64(duration) > .5 {
		return 1, true
	}
	return 0, true
}

func wdDetail(client *http.Client, bvid string) (wideDeepVideo, error) {
	if !wdBVID.MatchString(bvid) {
		return wideDeepVideo{}, errors.New("无效的 BV 号")
	}
	var p struct {
		Code int `json:"code"`
		Data struct {
			View struct {
				Owner struct {
					Mid int64 `json:"mid"`
				} `json:"owner"`
				Stat struct {
					View     float64 `json:"view"`
					Like     float64 `json:"like"`
					Favorite float64 `json:"favorite"`
				} `json:"stat"`
			} `json:"View"`
			Tags []struct {
				Name string `json:"tag_name"`
			} `json:"Tags"`
		} `json:"data"`
	}
	if err := getJSON(client, bilibiliAPI+"/x/web-interface/view/detail?"+url.Values{"bvid": {bvid}}.Encode(), &p); err != nil {
		return wideDeepVideo{}, errors.New("读取视频详情失败")
	}
	if p.Code != 0 {
		return wideDeepVideo{}, fmt.Errorf("读取视频详情失败 (%d)", p.Code)
	}
	v := wideDeepVideo{BVID: bvid, Author: p.Data.View.Owner.Mid, Views: p.Data.View.Stat.View, Likes: p.Data.View.Stat.Like, Favorites: p.Data.View.Stat.Favorite}
	for _, t := range p.Data.Tags {
		if t.Name != "" {
			v.Tags = append(v.Tags, t.Name)
		}
	}
	if len(v.Tags) == 0 {
		return wideDeepVideo{}, errors.New("视频没有可用标签")
	}
	return v, nil
}

// TrainWideDeep explicitly reads up to limit recent watch records using the
// logged-in account. Public video metadata is fetched with an anonymous client.
func (account *AccountService) TrainWideDeep(limit int) (WideDeepTraining, error) {
	if limit < 1 || limit > 100 {
		return WideDeepTraining{}, errors.New("历史记录数量须在 1 到 100 之间")
	}
	account.mu.Lock()
	defer account.mu.Unlock()
	if account.client == nil || account.userID == 0 {
		return WideDeepTraining{}, errors.New("请先登录 bilibili")
	}
	client := bilibiliSessionClient(account.client)
	public := newPublicClient(3 * time.Second)
	deadline := time.Now().Add(120 * time.Second)
	failures := 0
	samples := make([]wideDeepSample, 0, limit)
	skipped := 0
	read := 0
	exhausted := false
	seen := map[string]bool{}
	// Count raw records, including duplicates, so older entries never displace
	// any of the requested most recent records.
	for page := 1; page <= 5 && read < limit && time.Now().Before(deadline) && failures < 3; page++ {
		var p struct {
			Code int `json:"code"`
			Data []struct {
				BVID     string `json:"bvid"`
				Progress int64  `json:"progress"`
				Duration int64  `json:"duration"`
			} `json:"data"`
		}
		endpoint := bilibiliAPI + "/x/v2/history?" + url.Values{"pn": {strconv.Itoa(page)}, "ps": {"20"}}.Encode()
		if err := getJSON(&client, endpoint, &p); err != nil {
			return WideDeepTraining{}, errors.New("读取观看历史失败")
		}
		if p.Code != 0 {
			return WideDeepTraining{}, fmt.Errorf("读取观看历史失败 (%d)", p.Code)
		}
		if len(p.Data) == 0 {
			exhausted = true
			break
		}
		for _, item := range p.Data {
			if read >= limit || time.Now().After(deadline) || failures >= 3 {
				break
			}
			read++
			if seen[item.BVID] {
				skipped++
				continue
			}
			seen[item.BVID] = true
			label, ok := wdLabel(item.Progress, item.Duration)
			if !ok || !wdBVID.MatchString(item.BVID) {
				skipped++
				continue
			}
			v, err := wdDetail(public, item.BVID)
			if err != nil {
				failures++
				skipped++
				continue
			}
			failures = 0
			samples = append(samples, wideDeepSample{Video: v, Label: label})
		}
	}
	if len(samples) < 2 {
		return WideDeepTraining{}, fmt.Errorf("可用观看样本不足（%d 条；跳过 %d 条）", len(samples), skipped)
	}
	positives := 0
	for _, s := range samples {
		if s.Label == 1 {
			positives++
		}
	}
	if positives == 0 || positives == len(samples) {
		return WideDeepTraining{}, errors.New("观看样本只有一个类别，无法训练；请增加历史记录")
	}
	return WideDeepTraining{Model: wdTrain(samples), Skipped: skipped, Read: read, Truncated: read < limit && !exhausted}, nil
}

func validateWideDeepModel(model WideDeepModel) error {
	if model.Version != 1 || model.Samples < 2 || model.Positives < 1 || model.Positives >= model.Samples || len(model.Wide) > 5000 {
		return errors.New("模型无效")
	}
	for _, v := range model.Wide {
		if math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > 100 {
			return errors.New("模型参数无效")
		}
	}
	for i := range model.Input {
		if math.IsNaN(model.HiddenBias[i]) || math.IsInf(model.HiddenBias[i], 0) || math.IsNaN(model.Output[i]) || math.IsInf(model.Output[i], 0) {
			return errors.New("模型参数无效")
		}
		for _, v := range model.Input[i] {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return errors.New("模型参数无效")
			}
		}
	}
	if math.IsNaN(model.Bias) || math.IsInf(model.Bias, 0) {
		return errors.New("模型参数无效")
	}
	return nil
}

// ScoreWideDeep ranks already-fetched candidates locally without network calls.
func (account *AccountService) ScoreWideDeep(model WideDeepModel, candidates []wideDeepVideo) ([]WideDeepScore, error) {
	if err := validateWideDeepModel(model); err != nil {
		return nil, err
	}
	if len(candidates) > 100 {
		return nil, errors.New("候选列表过长")
	}
	scores := make([]WideDeepScore, 0, len(candidates))
	for _, v := range candidates {
		if !wdBVID.MatchString(v.BVID) || len(v.Tags) > 30 {
			continue
		}
		x, keys := wdFeatures(v)
		p, _ := wdForward(&model, x, keys)
		scores = append(scores, WideDeepScore{BVID: v.BVID, Score: p})
	}
	return scores, nil
}

// RankWideDeep fetches public tags for candidate BVIDs and returns scores. It
// never uses the account session; failed metadata lookups are reported.
func (account *AccountService) RankWideDeep(model WideDeepModel, bvids []string) (WideDeepRanking, error) {
	if model.Version != 1 || model.Samples < 2 || model.Positives < 1 || model.Positives >= model.Samples || len(model.Wide) > 5000 || len(bvids) > 100 {
		return WideDeepRanking{}, errors.New("模型或候选列表无效")
	}
	for _, v := range model.Wide {
		if math.IsNaN(v) || math.IsInf(v, 0) || math.Abs(v) > 100 {
			return WideDeepRanking{}, errors.New("模型参数无效")
		}
	}
	for i := range model.Input {
		if math.IsNaN(model.HiddenBias[i]) || math.IsInf(model.HiddenBias[i], 0) || math.IsNaN(model.Output[i]) || math.IsInf(model.Output[i], 0) {
			return WideDeepRanking{}, errors.New("模型参数无效")
		}
		for _, v := range model.Input[i] {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return WideDeepRanking{}, errors.New("模型参数无效")
			}
		}
	}
	if math.IsNaN(model.Bias) || math.IsInf(model.Bias, 0) {
		return WideDeepRanking{}, errors.New("模型参数无效")
	}
	result := WideDeepRanking{Scores: []WideDeepScore{}, Skipped: []string{}}
	seen := map[string]bool{}
	public := newPublicClient(12 * time.Second)
	for _, id := range bvids {
		if seen[id] {
			continue
		}
		seen[id] = true
		v, err := wdDetail(public, id)
		if err != nil {
			result.Skipped = append(result.Skipped, id)
			continue
		}
		x, keys := wdFeatures(v)
		p, _ := wdForward(&model, x, keys)
		result.Scores = append(result.Scores, WideDeepScore{BVID: id, Score: p})
	}
	sort.SliceStable(result.Scores, func(i, j int) bool { return result.Scores[i].Score > result.Scores[j].Score })
	return result, nil
}
