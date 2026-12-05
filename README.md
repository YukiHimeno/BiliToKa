# BiliToKa · bilibili 视频推荐流

BiliToKa 是使用 [MyGo](https://github.com/egoist/mygo) 构建的本地桌面应用。它根据用户兴趣主动搜索 bilibili 公开视频，也可选用 TinyFish 的 TinySearch 搜索公开网页；普通搜索不使用 bilibili 登录 Cookie；登录后每批以 30% 概率尝试账号搜索，匿名搜索无结果时也会尝试，最多每五分钟一次，结果可能受到个性化影响。候选还包括随机 AV 号验证后找到的视频；训练历史模型并登录后，每五分钟可从 bilibili 首页推荐中筛选最多两条候选。本机模型根据有效曝光、点击及喜欢/踩反馈更新兴趣和排序。

直板：

![直板主题首页，首次发现前的空状态](assets/home-one.png)

圆润：

![圆润主题首页，首次发现前的空状态](assets/home-two.png)

## 运行和打包

需要 Go 1.27.3 或以上、Node.js 20 或以上、npm，以及对应平台的系统 WebView。macOS 使用系统 WKWebView。

```sh
npm install
npm run dev
```

打包当前平台：

```sh
npm run build
```

GitHub Actions 还构建 Android APK/AAB 和 iOS 模拟器版本。Android 构建未配置发布签名时使用调试密钥，不能直接用于 Google Play。iOS 模拟器版本不能安装到 iPhone；真机 IPA 需要 Apple 开发者证书与匹配应用标识的 provisioning profile。要在标签构建中生成 IPA，可在 GitHub Actions Secrets 配置 `IOS_CERTIFICATE_P12_BASE64`（证书及私钥的 P12 文件 Base64）、`IOS_CERTIFICATE_PASSWORD` 和 `IOS_PROVISIONING_PROFILE_BASE64`。缺少任一项时会跳过真机 IPA，但仍构建模拟器版本。

## 开始使用

1. 首次启动时，在兴趣调研中选择细分方向，填写具体作品、角色、创作者和关键词；“更细一点”的两个文本框各需至少五个非空行，还可设置时长和内容深度。
2. 可选：安装 `public/userscript/bili-feed-capture.user.js`，在已登录的 bilibili 首页点击「同步 B 站推荐」，然后在调研页面读取剪贴板或粘贴 JSON。应用只从标题提取重复词作为待确认的线索；未选中的词不会加入画像，首页视频不会进入候选池。
3. 点击「保存并发现视频」。应用用不携带 Cookie 的客户端按兴趣搜索，换一批时轮换兴趣和搜索页。约 30% 的批次尝试随机 AV 号，最多查询 40 个且限制总时长，找到符合条件的视频才插入探索位；网络、限流或无有效视频时会提示未找到。
4. 卡片至少 50% 可见并停留 1 秒计为一次有效曝光；点击视频、喜欢和踩会更新本地模型及兴趣统计。在视频标题或 UP 主名称中选中文字并右键，可加入关键词黑名单；选中的词可在显示设置中移除。随机探索视频不受观看时长偏好限制，但仍受黑名单和不感兴趣反馈约束。点击封面优先尝试使用 bilibili 客户端，无法唤起时打开网页；iOS 使用系统通用链接，是否跳转客户端取决于系统和客户端设置。封面保留链接形式，可拖动或长按；标题可直接拖选文字。屏蔽 UP 主仅影响本软件，可在「账号与搜索」中解除。相似内容按标题、标签及分区的重合度降权，已关注的 UP 主免除相似降权；直接屏蔽仍然生效。关注列表读取失败时无法应用关注例外。收藏保存在本机。
5. 点击顶部「登录」可使用 bilibili 手机客户端扫码；登录后可选择读取关注列表，勾选 UP 主加入兴趣。账号 Cookie 只保存在本次运行的独立内存会话，退出或关闭应用后需重新登录；匿名搜索使用独立无 Cookie 客户端；每批有 30% 概率尝试账号搜索，匿名搜索无结果时也会尝试，最多每五分钟一次。
6. 在「账号与搜索」中可选填 TinyFish API Key 启用 [TinySearch](https://docs.tinyfish.ai/tinysearch/reference)，密钥仅存在本次运行的内存中。启用后最多每批四个兴趣词发往 TinyFish，结果经 bilibili 公开视频详情接口核验。最多每十二小时根据最近 30 天的搜索结果自动添加至多四个相关关键词；搜索排名不是经验证的热度。

搜索关键词会发送给 bilibili；只有启用 TinySearch 后才会发送给 TinyFish。画像、反馈、模型和候选缓存保存在本机 WebView 存储中；扫码登录的 Cookie 留在独立的应用内存会话，仅用于账号操作、有限的 bilibili 搜索及官方推荐候选，不送到 TinyFish 或匿名搜索客户端。bilibili 和 TinyFish 接口可能限流或改变，部分来源失败会显示错误；搜索索引覆盖不完整，随机 AV 号也可能对应不可访问的视频。

# 致谢
历史观看模型参考了 [bilibili-Recommender](https://github.com/tLLWtG/bilibili-Recommender)，但这是 Go 实现的简化版本，并非原项目 TensorFlow 模型的完整移植：它没有上游注意力结构、收藏/点赞/投币训练数据，也不兼容其权重。封面 CNN、音频 ASR 和弹幕／评论情感分析尚未实现；没有证据证明其能精准预测细微偏好。

直板主题和圆润主题分别参考 OmarShiro 和 Bewlybewly AveMujica,使用 Material Color Utilities 的 HCT 动态配色，默认色相 80，支持九种配色风格与 2021/2025 规范。