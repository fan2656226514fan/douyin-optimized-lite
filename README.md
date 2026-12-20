# 抖音优化 · 精简版 (Douyin Optimized Lite)

从 [WhiteSevs/TamperMonkeyScript](https://github.com/WhiteSevs/TamperMonkeyScript) 的「抖音优化」重构而来的油猴脚本，剔除原版 300+ 项设置，聚焦五项核心功能：

- 🎯 **记住选择画质** —— 在播放器里手动选一次清晰度，脚本通过 `sessionStorage["MANUAL_SWITCH"]`（官方路径）记住并在下次自动恢复；也支持强制指定档位
- 🔓 **解锁更高画质** —— 监控播放器画质变化，被抖音降级时自动强制回目标档位（开关控制，设置持久保存）
- 🚫 **自定义视频过滤器** —— 拦截推荐/关注/朋友/精选/用户主页/相关推荐/合集/搜索等接口，按规则移除命中视频（广告、带货、直播卡片、关键词等）
- 📊 **屏蔽统计** —— 按规则累计已移除视频数，面板独立页签查看明细；统计存 sessionStorage，关闭标签页/浏览器自动清零
- ⚡ **过滤后自动补页** —— 一页过滤后剩余不足 4 条时自动向后翻页补齐（fetch 异步补、XHR 同步补），并异步预取下一页（按 `scope + 游标 + 稳定参数` 缓存，签名参数每次变化也能命中），滚动时不再出现空页/零星几条

对比原版：685 KB → ~110 KB，零 `@require` 外部依赖。

## 安装

1. 安装 [TamperMonkey](https://www.tampermonkey.net/) / ScriptCat / ViolentMonkey
2. 新建脚本，粘贴 [`douyin-optimized-lite.user.js`](douyin-optimized-lite.user.js) 全文保存（或通过 Raw 链接安装）
3. 打开 [douyin.com](https://www.douyin.com/)，油猴菜单 →「抖音优化：设置」

## 功能说明

### 画质

| 模式 | 行为 |
|---|---|
| 记住手动选择（推荐） | 播放器里选一次画质，脚本自动记住并在下次恢复 |
| 强制 | 始终使用指定档位（最高超清 4K） |
| 不干预 | 完全不写画质配置 |

「解锁更高画质」开启后：播放器若把画质降级（如 4K→1080P），脚本每秒检测并自动强制回目标档位。开关状态持久保存，刷新不重置。

### 视频过滤器

面板 →「自定义视频过滤器」→「导入规则 JSON」→ 选择 [`rules/抖音优化-视频过滤规则.json`](rules/抖音优化-视频过滤规则.json)。

共 27 条规则（可直接导入，也可自行增删）：

| 规则 | 机制 |
|---|---|
| 屏蔽新闻/资讯/媒体类内容 | 昵称/文案/话题/标签/合集名关键词（媒体名、记者、通报、辟谣、快讯等） |
| 屏蔽政治/时政/国际局势内容 | 政治/时政/国际冲突/涉政人物与口号关键词 |
| 屏蔽相亲/婚恋交友内容 | 相亲角/征婚/催婚/婚恋平台关键词（`相亲(?!相爱)` 不误杀「相亲相爱」） |
| 屏蔽华为/余承东/花粉相关 | 文案/话题/标签/昵称/合集名关键词（含余大嘴/大嘴/菊厂/华子） |
| 屏蔽小米/雷军/米粉相关 | 同上（含雷布斯/军儿/雷总/卢十瓦/Are you OK） |
| 屏蔽汽车相关 | 品牌/车型/购车/驾考等 ~75 词 |
| 屏蔽广告视频 | 字段级 `isAds`：`is_ads` / `is_ad` / `raw_ad_data` / `ad_info` / `brand_ad.is_ad` |
| 屏蔽商品推广/带货 | 字段级 `isProduct`：`product_info` / `commerce_info` / `promotions` / `cart_info` / `anchor_info`（type=2 或 extra 含 product_id） |
| 屏蔽广告话术 | ~55 个带货/引流关键词（仅匹配文案不匹配作者名） |
| 屏蔽直播/直播间卡片 | 字段级 `isLive`：`cell_room` / `aweme_type=101` / `live_reason` / `live_info` |
| 屏蔽女权/男女对立/觉醒内容 | 女权/男女对立/婚恋引战/女性成长/觉醒关键词（含少量高召回泛词，误杀可删词） |
| 屏蔽AI生成视频 | 字段级 `isAigc`：`is_aigc_media` / `is_aigc` / 非空 `aigc_info` / `aigc_type>0`（含 video 内）+ 关键词兜底（横幅文案/话题标签） |
| 屏蔽网赚/刷单/荐股/博彩引流 | 引流话术关键词 |
| 屏蔽短剧/小说推文引流 | 推文引流关键词 |
| 屏蔽卖课/知识付费 | 卖课话术 |
| 屏蔽玄学/算命/风水 | 玄学关键词（含作者昵称） |
| 屏蔽探店/团购广告 | 探店推广话术 |
| 屏蔽成功学/鸡汤 | 鸡汤话术 |
| 屏蔽医疗养生谣言 | 谣言关键词 |
| 屏蔽超短视频（<3秒） | `duration < 3000`（数值比较） |
| 屏蔽卖惨/苦情营销 | 卖惨关键词 |
| 屏蔽省份/地域相关 | 地域话题 + 省/直辖市/自治区/特别行政区名与简称（省名段可整段删减） |
| 屏蔽菜系/美食做菜内容 | 八大菜系/地方菜 + 做菜教程/美食吃播关键词 |
| 屏蔽英雄联盟/LOL相关 | 英雄联盟/云顶之弈/金铲铲/LPL/LCK/战队选手/英雄名/装备术语（英文用词边界，易歧义词未收） |
| 屏蔽零点赞视频（默认关） | `diggCount = 0`，需要时手动启用 |
| 作者黑名单（函数） | 自定义函数（支持函数体 / `function(data){}` / 箭头函数），把作者昵称填进 `BLOCK` 数组即可生效 |

### 屏蔽统计

- 油猴菜单实时显示「已屏蔽 N 条（点击查看完整明细）」，点击直达统计页
- 面板「屏蔽统计」页签：累计总数 + 按规则明细 + 一键清零
- 统计按规则 uuid 累计，新增/改名规则自动反映
- 存储于 sessionStorage：关闭标签页/浏览器自动清零

### 预加载下一条视频

- 单次过滤移除 ≥ 5 条时，按原始请求方法（GET/POST）主动请求下一页
- POST 接口在 body 里替换游标，避免拿到空页
- 过滤结果按 URL 缓存（LRU 最多 3 个），抖音请求同一 URL 时直接命中
- 用原始 fetch 发请求（绕过自身 hook），避免死循环
- 限制：推荐页 `/aweme/v1/web/tab/feed/` 以 `refresh_index` 翻页且查询参数带 `a_bogus` 签名，改参数重放会被服务端 404 拒绝；该接口只做过滤，补页/预取自动跳过，不会发出无效请求
- 限制：推荐页首次进入的视频由页面 SSR（`__pace_f` / `RENDER_DATA`）内嵌，不经 XHR/fetch，无法拦截；用户真实滚动后的翻页（`/aweme/v1/web/tab/feed/`）才会被过滤

### 性能

- 正则编译缓存、规则内存缓存、统计写入合并、响应处理去重
- 滚动分页全同步过滤（实测每响应 < 12ms）
- 规则数量增长不影响加载速度

## 规则写法速查

| 属性类型 | 写法 |
|---|---|
| 字符串（desc/nickname/textExtra…） | 正则：`电影\|解说` |
| 数值（duration/diggCount…） | 比较：`>180000`、`<=300`、`=300` |
| 布尔（isAds/isLive/isProduct…） | `true` / `false` |
| 自定义函数 | 函数体，`return true` 表示过滤，`data.transformAwemeInfo` 取字段，fetch 接口支持 `await` |

作用域：规则可限定生效接口（推荐/关注/搜索等），`all` 为全部。

## 开发与测试

```bash
node tests/selftest.js   # 127 项断言：字段解析/匹配语义/4种响应结构改写/异步规则/游标与缓存键/规则文件校验
node tests/hook-test.js  # 15 项断言：fetch/XHR hook、补页、预取缓存、responseType=json、统计
```

## 版本

**2.0.1**：
- 脚本头新增 `@updateURL` / `@downloadURL`，指向本仓库 `main` 分支的脚本原始文件；篡改猴之后按版本号自动检查更新
- 已安装的旧版（1.0.0）需手动更新一次到带更新地址的版本

**2.0.0** 重构版：
- 修复自定义函数规则（`ruleName: "custom"` 永不命中、`function(data){}` 写法编译失败、`transformAwemeInfo()` 调用报错）
- 补全 `isAds` / `isProduct` / `isLive` / `isAigc` 的结构化字段判定（挂车 `anchor_info`、`commerce_info`、`promotions`、`aweme_type=101` 等）
- fetch hook 改为返回新的 `Response`，`clone()` / `json()` / `text()` 任何读法都拿到过滤后内容
- XHR hook 在 `send()` 时即改写实例 getter，支持同步 XHR 与 `responseType="json"`
- 过滤后自动补页 + 按游标归一化缓存的异步预取（修复 POST body 游标正则转义丢失、缓存键被 `a_bogus` 打穿的问题）
- 分类补充 `channel/feed`、`search/stream` 等接口；响应结构解析更容错
- 自测从 88 项扩到 127 项（新增规则文件解析/uuid 唯一/正则可编译校验），并新增 hook 集成测试 15 项
- 实测修复：`commerce_info` 全为 null 的空壳、`anchor_info.type=13017` 游戏锚点不再被误判为 `isProduct`

**1.0.0** 综合版：画质记忆 + 解锁更高画质 + 自定义视频过滤器（21 条规则）+ 屏蔽统计 + 预加载下一条。

## 致谢与许可

- 原脚本：[WhiteSevs/TamperMonkeyScript](https://github.com/WhiteSevs/TamperMonkeyScript)（GPL-3.0）
- 本脚本同样以 **GPL-3.0-only** 发布
