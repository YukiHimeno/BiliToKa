export type InterestGroup = {
  id: string;
  label: string;
  description: string;
  topics: { id: string; label: string; terms: string[] }[];
};

// Curated, editable taxonomy: broad domains lead to concrete genres, formats,
// works, tools and creators that can be used as independent bilibili searches.
export const interestGroups: InterestGroup[] = [
  { id: 'anime', label: '动画与漫画', description: '作品、题材、制作公司和创作拆解', topics: [
    { id: 'anime-jp', label: '日本动画', terms: ['日本动画 新番', '动画制作 公司'] },
    { id: 'anime-cn', label: '国产动画', terms: ['国创动画', '国产动画 新番'] },
    { id: 'anime-sf', label: '科幻 / 赛博朋克', terms: ['科幻动画', '赛博朋克 动画'] },
    { id: 'anime-fantasy', label: '奇幻 / 异世界', terms: ['奇幻动画', '异世界 动画'] },
    { id: 'anime-slice', label: '日常 / 治愈', terms: ['日常动画', '治愈系 动画'] },
    { id: 'anime-romance', label: '恋爱 / 青春', terms: ['恋爱动画', '青春动画'] },
    { id: 'anime-mystery', label: '悬疑 / 推理', terms: ['悬疑动画', '推理动画'] },
    { id: 'anime-mecha', label: '机甲 / 特摄', terms: ['机甲动画', '特摄'] },
    { id: 'anime-analysis', label: '动画考据与作画', terms: ['动画作画', '动画考据', '动画演出分析'] },
    { id: 'manga', label: '漫画 / 轻小说', terms: ['漫画推荐', '轻小说推荐'] },
    { id: 'anime-mad', label: 'MAD / AMV', terms: ['动画 MAD', 'AMV'] },
    { id: 'anime-voice', label: '声优 / 配音', terms: ['声优 访谈', '动画配音'] },
  ] },
  { id: 'games', label: '游戏', description: '按具体游戏、品类、平台和创作类型细分', topics: [
    { id: 'game-rpg', label: 'RPG / JRPG', terms: ['JRPG 游戏', '角色扮演游戏'] },
    { id: 'game-action', label: '动作 / 魂类', terms: ['动作游戏', '魂类游戏'] },
    { id: 'game-strategy', label: '策略 / 经营', terms: ['策略游戏', '模拟经营游戏'] },
    { id: 'game-fps', label: 'FPS / 战术射击', terms: ['FPS 游戏', '战术射击'] },
    { id: 'game-indie', label: '独立游戏', terms: ['独立游戏 推荐', '独立游戏制作'] },
    { id: 'game-retro', label: '复古 / 街机', terms: ['复古游戏', '街机游戏'] },
    { id: 'game-speedrun', label: '速通 / 挑战', terms: ['游戏速通', '游戏挑战'] },
    { id: 'game-lore', label: '剧情 / 世界观考据', terms: ['游戏剧情解析', '游戏世界观考据'] },
    { id: 'game-review', label: '评测 / 机制分析', terms: ['游戏评测', '游戏机制分析'] },
    { id: 'game-dev', label: '开发 / MOD', terms: ['游戏开发', '游戏 MOD 制作'] },
    { id: 'game-esports', label: '电竞 / 赛事', terms: ['电竞赛事', '职业比赛复盘'] },
    { id: 'game-mobile', label: '手游', terms: ['手机游戏 推荐', '手游攻略'] },
  ] },
  { id: 'tech', label: '科技与创作工具', description: '从技术领域细分到工具、实践和深度原理', topics: [
    { id: 'tech-ai', label: '生成式 AI / 模型', terms: ['生成式 AI', '大语言模型', 'AI 工具实测'] },
    { id: 'tech-code', label: '编程 / 软件工程', terms: ['编程教程', '软件工程实践'] },
    { id: 'tech-web', label: '前端 / Web', terms: ['前端开发', 'Web 开发'] },
    { id: 'tech-systems', label: '操作系统 / Linux', terms: ['Linux 桌面', '操作系统 原理'] },
    { id: 'tech-security', label: '网络安全 / 隐私', terms: ['网络安全 科普', '数字隐私'] },
    { id: 'tech-hardware', label: '电脑硬件 / 装机', terms: ['电脑硬件 评测', '装机 配置'] },
    { id: 'tech-phones', label: '手机 / 数码评测', terms: ['手机评测', '数码产品体验'] },
    { id: 'tech-camera', label: '摄影器材 / 后期', terms: ['摄影器材 评测', '视频后期调色'] },
    { id: 'tech-maker', label: '电子制作 / 机器人', terms: ['电子制作', '机器人 DIY'] },
    { id: 'tech-space', label: '航天 / 天文', terms: ['航天 科普', '天文观测'] },
  ] },
  { id: 'knowledge', label: '知识与社会', description: '学科、议题、讲述方式和深度层级', topics: [
    { id: 'know-physics', label: '物理 / 数学', terms: ['物理 科普', '数学讲解'] },
    { id: 'know-bio', label: '生物 / 医学', terms: ['生物 科普', '医学知识'] },
    { id: 'know-history', label: '历史 / 考古', terms: ['历史纪录片', '考古发现'] },
    { id: 'know-geography', label: '地理 / 城市', terms: ['地理 科普', '城市地理'] },
    { id: 'know-economics', label: '经济 / 商业', terms: ['经济学 科普', '商业案例分析'] },
    { id: 'know-law', label: '法律 / 公共议题', terms: ['法律科普', '公共政策 分析'] },
    { id: 'know-psych', label: '心理 / 认知', terms: ['心理学 科普', '认知科学'] },
    { id: 'know-philosophy', label: '哲学 / 思想', terms: ['哲学讲解', '思想史'] },
    { id: 'know-doc', label: '纪录片 / 长篇调查', terms: ['纪录片 深度调查', '长篇调查报道'] },
    { id: 'know-debunk', label: '事实核查 / 辟谣', terms: ['事实核查', '科学辟谣'] },
  ] },
  { id: 'music', label: '音乐与虚拟创作', description: '音乐类型、演奏、制作、虚拟艺人和现场', topics: [
    { id: 'music-vocaloid', label: 'VOCALOID / SynthV', terms: ['VOCALOID 原创曲', 'SynthV 原创曲'] },
    { id: 'music-vtuber', label: '虚拟主播 / 翻唱', terms: ['虚拟主播 歌回', 'Vtuber 翻唱'] },
    { id: 'music-classical', label: '古典 / 管弦乐', terms: ['古典音乐 导赏', '管弦乐 演奏'] },
    { id: 'music-rock', label: '摇滚 / 金属', terms: ['摇滚乐现场', '金属乐 推荐'] },
    { id: 'music-electronic', label: '电子 / IDM', terms: ['电子音乐制作', 'IDM 音乐'] },
    { id: 'music-jazz', label: '爵士 / 即兴', terms: ['爵士乐演奏', '爵士乐 导赏'] },
    { id: 'music-instrument', label: '乐器演奏', terms: ['吉他演奏', '钢琴演奏', '鼓演奏'] },
    { id: 'music-production', label: '编曲 / 混音', terms: ['编曲教程', '混音制作'] },
    { id: 'music-live', label: '演唱会 / Live', terms: ['演唱会现场', '音乐节 Live'] },
    { id: 'music-score', label: '乐理 / 曲目分析', terms: ['乐理分析', '歌曲编曲解析'] },
  ] },
  { id: 'art', label: '艺术与手作', description: '创作媒介、风格、技法和过程记录', topics: [
    { id: 'art-illustration', label: '插画 / 厚涂', terms: ['插画绘画过程', '厚涂教程'] },
    { id: 'art-anime', label: '二次元绘画', terms: ['二次元绘画过程', '角色设计'] },
    { id: 'art-3d', label: '3D / Blender', terms: ['Blender 教程', '3D 建模'] },
    { id: 'art-animation', label: '动画制作 / 动效', terms: ['动画制作过程', 'Motion Design'] },
    { id: 'art-design', label: '平面 / 字体设计', terms: ['平面设计案例', '字体设计'] },
    { id: 'art-craft', label: '模型 / 手办 / 手作', terms: ['模型制作', '手办涂装', '手工制作'] },
    { id: 'art-fashion', label: '服装 / 造型', terms: ['服装设计', '造型搭配'] },
    { id: 'art-restoration', label: '修复 / 工艺', terms: ['文物修复', '传统工艺'] },
  ] },
  { id: 'life', label: '生活与户外', description: '具体活动、环境、技巧和生活方式', topics: [
    { id: 'life-cooking', label: '家常菜 / 烘焙', terms: ['家常菜做法', '烘焙教程'] },
    { id: 'life-coffee', label: '咖啡 / 茶', terms: ['咖啡手冲', '茶文化'] },
    { id: 'life-pet', label: '猫 / 狗 / 异宠', terms: ['猫咪日常', '狗狗训练', '异宠饲养'] },
    { id: 'life-travel', label: '旅行 / 徒步', terms: ['旅行 Vlog', '徒步路线'] },
    { id: 'life-camping', label: '露营 / 装备', terms: ['露营装备', '露营记录'] },
    { id: 'life-fitness', label: '健身 / 运动科学', terms: ['力量训练', '运动科学'] },
    { id: 'life-home', label: '家居 / 收纳', terms: ['家居改造', '收纳整理'] },
    { id: 'life-language', label: '语言学习', terms: ['日语学习', '英语口语', '语言学'] },
    { id: 'life-cars', label: '汽车 / 交通', terms: ['汽车评测', '铁路交通'] },
    { id: 'life-nature', label: '自然 / 野生动物', terms: ['野生动物 观察', '自然纪录片'] },
  ] },
  { id: 'bili-culture', label: 'B 站文化与视频形式', description: 'B 站特有内容形态与视频表达方式', topics: [
    { id: 'bili-mad', label: '鬼畜 / 音 MAD', terms: ['鬼畜', '音 MAD'] },
    { id: 'bili-vup', label: 'VUP / VTuber 切片', terms: ['Vtuber 切片', '虚拟主播 精彩片段'] },
    { id: 'bili-dance', label: '宅舞 / 舞蹈翻跳', terms: ['宅舞', '舞蹈翻跳'] },
    { id: 'bili-cos', label: 'Cosplay / 妆造', terms: ['Cosplay 妆造', '角色扮演'] },
    { id: 'bili-review', label: '影视 / 动画吐槽', terms: ['影视吐槽', '动画杂谈'] },
    { id: 'bili-history', label: '老视频 / 怀旧考古', terms: ['B站 怀旧', '经典视频考古'] },
    { id: 'bili-edit', label: '混剪 / 剪辑技巧', terms: ['视频混剪', '剪辑技巧'] },
    { id: 'bili-live', label: '直播切片 / 高能集锦', terms: ['直播切片', '高能集锦'] },
  ] },
];

// Specific interests are independent choices, including distinct ways of engaging
// with the same subject; audience stereotypes are not used as labels.
const additionalInterests: [string, string, string][] = [
  ['动画细分','原画与关键帧','动画原画'],['动画细分','分镜演出','动画分镜演出'],['动画细分','角色动画表演','角色动画表演'],['动画细分','动画摄影与合成','动画摄影合成'],['动画细分','背景美术','动画背景美术'],['动画细分','动画色彩设计','动画色彩设计'],['动画细分','动画制片过程','动画制作 制片'],['动画细分','动画原声与配乐','动画配乐 原声'],['动画细分','动画声优访谈','声优访谈'],['动画细分','动画长篇评论','动画 长评'],['动画细分','动画角色考据','动画角色 考据'],['动画细分','动画世界观解析','动画世界观解析'],['动画细分','动画梗与社区文化','动画 社区文化'],['动画细分','新番轻松安利','新番 轻松安利'],['动画细分','动画同人创作','动画同人创作'],['动画细分','动画周边收藏','动画周边收藏'],['动画细分','美少女乐队作品','美少女乐队 动画'],['动画细分','百合题材作品','百合动画'],['动画细分','少女漫画改编','少女漫画 动画'],['动画细分','实验动画短片','实验动画短片'],
  ['游戏细分','动作游戏机制','动作游戏 机制'],['游戏细分','格斗游戏对战','格斗游戏 对战'],['游戏细分','音游谱面','音游 谱面'],['游戏细分','节奏游戏手元','音游 手元'],['游戏细分','沙盒建筑','沙盒游戏 建筑'],['游戏细分','生存建造','生存建造 游戏'],['游戏细分','模拟飞行','模拟飞行'],['游戏细分','赛车模拟','赛车模拟'],['游戏细分','战棋策略','战棋游戏'],['游戏细分','卡牌构筑','卡牌构筑 游戏'],['游戏细分','肉鸽构筑','肉鸽 构筑'],['游戏细分','视觉小说','视觉小说 游戏'],['游戏细分','恐怖游戏','恐怖游戏 实况'],['游戏细分','游戏无伤挑战','游戏 无伤挑战'],['游戏细分','游戏音乐赏析','游戏音乐 赏析'],['游戏细分','游戏美术设定','游戏美术 设定'],['游戏细分','游戏技术解析','游戏 技术解析'],['游戏细分','独立游戏开发日志','独立游戏 开发日志'],['游戏细分','桌游规则与实况','桌游 规则 实况'],['游戏细分','TRPG 跑团','TRPG 跑团'],
  ['技术细分','Rust 编程','Rust 编程'],['技术细分','Go 编程','Go 编程'],['技术细分','Python 编程','Python 编程'],['技术细分','类型系统','编程语言 类型系统'],['技术细分','编译器','编译器 原理'],['技术细分','数据库','数据库 原理'],['技术细分','分布式系统','分布式系统'],['技术细分','计算机图形学','计算机图形学'],['技术细分','机器学习论文','机器学习 论文解读'],['技术细分','神经网络训练','神经网络 训练'],['技术细分','开源项目','开源项目 分享'],['技术细分','Linux 窗口管理器','Linux 窗口管理器'],['技术细分','键盘工作流','键盘 工作流'],['技术细分','自托管服务','自托管 服务'],['技术细分','隐私保护工具','隐私保护 工具'],['技术细分','无线电','业余无线电'],['技术细分','单片机','单片机 开发'],['技术细分','机械键盘','机械键盘'],['技术细分','3D 打印','3D打印 制作'],['技术细分','软件界面设计','软件界面 设计'],
  ['音乐细分','日系摇滚','日系摇滚'],['音乐细分','后摇','后摇 音乐'],['音乐细分','前卫摇滚','前卫摇滚'],['音乐细分','数学摇滚','数学摇滚'],['音乐细分','氛围音乐','氛围音乐'],['音乐细分','合成器演奏','合成器 演奏'],['音乐细分','鼓组演奏','架子鼓 演奏'],['音乐细分','贝斯演奏','贝斯 演奏'],['音乐细分','吉他效果器','吉他 效果器'],['音乐细分','和声分析','音乐 和声分析'],['音乐细分','音频工程','音频工程'],['音乐细分','人声调校','歌声合成 调校'],['音乐细分','同人音乐','同人音乐'],['音乐细分','动画歌曲翻唱','动画歌曲 翻唱'],['音乐细分','游戏原声','游戏 原声 OST'],['音乐细分','现场乐队演奏','乐队 现场演奏'],['音乐细分','室内乐','室内乐 演奏'],['音乐细分','民族乐器','民族乐器 演奏'],['音乐细分','唱片收藏','唱片 收藏'],['音乐细分','音乐制作软件','DAW 音乐制作'],
  ['知识细分','纯数学','纯数学 讲解'],['知识细分','概率统计','概率统计'],['知识细分','天体物理','天体物理'],['知识细分','量子物理','量子物理 科普'],['知识细分','化学实验','化学实验'],['知识细分','生态学','生态学 科普'],['知识细分','语言学','语言学 科普'],['知识细分','社会学研究','社会学 研究'],['知识细分','认知心理学','认知心理学'],['知识细分','科学史','科学史'],['知识细分','艺术史','艺术史 讲解'],['知识细分','电影史','电影史 讲解'],['知识细分','考古遗址','考古遗址'],['知识细分','城市规划','城市规划'],['知识细分','建筑史','建筑史'],['知识细分','地图与地理信息','地图 地理信息'],['知识细分','科幻文学','科幻文学 评论'],['知识细分','文学评论','文学评论'],['知识细分','逻辑学','逻辑学 讲解'],['知识细分','科学论文解读','科学论文 解读'],
  ['创作与生活细分','像素画','像素画 教程'],['创作与生活细分','水彩绘画','水彩 绘画'],['创作与生活细分','摄影构图','摄影 构图'],['创作与生活细分','胶片摄影','胶片摄影'],['创作与生活细分','动态图形','动态图形 设计'],['创作与生活细分','角色建模','角色 3D建模'],['创作与生活细分','模型涂装','模型 涂装'],['创作与生活细分','微缩场景','微缩场景 制作'],['创作与生活细分','手工装帧','手工 装帧'],['创作与生活细分','家常料理','家常料理'],['创作与生活细分','日式料理','日式料理'],['创作与生活细分','面包烘焙','面包 烘焙'],['创作与生活细分','咖啡烘焙','咖啡 烘焙'],['创作与生活细分','城市散步','城市散步'],['创作与生活细分','铁路旅行','铁路旅行'],['创作与生活细分','自然观察','自然观察'],['创作与生活细分','观鸟','观鸟 记录'],['创作与生活细分','水族造景','水族 造景'],['创作与生活细分','日语听力','日语 听力'],['创作与生活细分','极简居住','极简 居住'],
];
for (const [index, [group, label, term]] of additionalInterests.entries()) {
  let target = interestGroups.find(item => item.label === group);
  if (!target) { target = { id: `extra-${interestGroups.length}`, label: group, description: '选择具体题材与观看方式', topics: [] }; interestGroups.push(target); }
  target.topics.push({ id: `detail-${index}`, label, terms: [term] });
}

export const allInterestTopics = interestGroups.flatMap(group => group.topics.map(topic => ({ ...topic, groupId: group.id, groupLabel: group.label })));
