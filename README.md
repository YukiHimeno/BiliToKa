# BiliToKa

一个按你的兴趣推荐 B 站视频的本地应用。

不用登录 B 站也能使用。选好喜欢的内容，BiliToKa 就会帮你寻找相关视频。用得越久，推荐也会逐渐贴近你的口味。

基于 [MyGo](https://github.com/egoist/mygo) 构建。

## 界面预览

**直板主题**

![直板主题](assets/home-one.png)

**圆润主题**

![圆润主题](assets/home-two.png)

## 功能

- **兴趣推荐**：填写喜欢的作品、角色、UP 主或关键词，寻找感兴趣的视频。
- **越用越懂你**：根据浏览、点击、喜欢和踩等反馈，逐渐调整推荐内容。
- **发现新内容**：除了关键词搜索，还会随机探索一些视频，偶尔发现意料之外的好东西。
- **B 站账号支持**：扫码登录后，可以导入关注的 UP 主，也能参考 B 站首页推荐。
- **更多搜索来源**：可选接入 [TinySearch](https://docs.tinyfish.ai/tinysearch/reference)，扩大视频搜索范围。
- **过滤不喜欢的内容**：屏蔽关键词、UP 主或相似视频，减少重复推荐。
- **本地收藏**：喜欢的视频可以直接收藏。
- **两套界面风格**：提供直板和圆润主题，支持动态配色与多种配色风格。

## 开始使用

1. 首次打开时，填写喜欢的作品、角色、UP 主或其他兴趣关键词，也可以设置视频时长和内容偏好。
2. 点击「保存并发现视频」，开始获取推荐。
3. 遇到喜欢或不喜欢的视频，随手点个赞或踩，帮助应用调整推荐。
4. 想换点内容时，点击「换一批」即可。

不登录也能正常搜索视频。登录后还可以导入关注列表，并使用部分账号相关的推荐功能。

点击视频封面会优先尝试打开 B 站客户端，无法打开时则使用网页。

如果觉得推荐不够丰富，可以在「账号与搜索」中填写 TinyFish API Key，启用额外的搜索来源。

## 下载与运行

可通过 GitHub Actions 构建桌面端、Android 和 iOS 版本。

如果想从源码运行，需要 Go 1.27.3+、Node.js 20+ 和 npm。

```bash
npm install
npm run dev
```

构建当前平台：

```bash
npm run build
```

> iOS 模拟器版本不能直接安装到 iPhone。Android 和 iOS 正式发布需要相应的平台签名。

## 关于数据

BiliToKa 主要在本机保存你的兴趣、使用反馈、推荐模型和收藏。

- 不登录 B 站也可以使用基本功能。
- B 站登录状态只在本次运行期间保留，关闭应用后需要重新登录。
- TinyFish API Key 不会永久保存。
- 搜索关键词会发送给 B 站；只有主动启用 TinySearch，才会将相关关键词发送给 TinyFish。
- 屏蔽 UP 主、收藏等操作只影响 BiliToKa，不会修改你的 B 站账号数据。

推荐效果取决于兴趣设置、使用反馈和可搜索到的视频。部分视频可能因为接口限制或内容不可访问而无法显示。

## 致谢

- [MyGo](https://github.com/egoist/mygo)：应用框架。
- [bilibili-Recommender](https://github.com/tLLWtG/bilibili-Recommender)：历史观看推荐模型的参考项目。
- **OmarShiro**、**Bewlybewly AveMujica**：界面设计参考。

BiliToKa 使用 Material Color Utilities 实现动态配色。

---

BiliToKa 还在不断完善中。希望它能帮你在 B 站找到更多真正想看的视频。
