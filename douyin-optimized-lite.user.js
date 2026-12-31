// ==UserScript==
// @name         抖音优化 · 精简版（自动最高画质 + 自定义视频过滤器）
// @namespace    https://github.com/WhiteSevs/TamperMonkeyScript
// @version      2.13.0
// @updateURL    https://raw.githubusercontent.com/fan2656226514fan/douyin-optimized-lite/main/douyin-optimized-lite.user.js
// @downloadURL  https://raw.githubusercontent.com/fan2656226514fan/douyin-optimized-lite/main/douyin-optimized-lite.user.js
// @author       WhiteSevs (原作者) / 重构：仅保留两项功能
// @description  从「抖音优化」重构：只保留【自动最高画质】与【自定义视频过滤器】两项功能，其余全部剔除。零外部依赖，规则格式与原版兼容。
// @license      GPL-3.0-only
// @supportURL   https://github.com/WhiteSevs/TamperMonkeyScript/issues
// @match        *://*.douyin.com/*
// @match        *://*.iesdouyin.com/*
// @exclude      *://creator.douyin.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_log
// @grant        GM_openInTab
// @grant        unsafeWindow
// @connect      raw.githubusercontent.com
// @connect      cdn.jsdelivr.net
// @run-at       document-start
// ==/UserScript==

/**
 * 重构说明
 * ----------
 * 原脚本 dist 为 vite 打包产物（685KB / 309 个设置项）。本文件按官方 TypeScript 源码
 * （scripts-vite/抖音优化/src/main/video/player/DouYinVideoPlayer.ts、
 *   scripts-vite/抖音优化/src/main/video/filter/DouYinVideoFilter.ts、
 *   scripts-vite/抖音优化/src/main/video/filter/DouYinVideoFilterBase.ts）
 * 的逻辑重写，只保留两项功能：
 *
 *   A. 自动最高画质（v2.2.5 起唯一画质策略）
 *      - 每个视频成为当前播放时，读取播放器画质菜单里该视频实际可选的档位，点击最高可用档；
 *        高画质（4K/2K）卡加载超过 7 秒自动点回 1080P。不写 sessionStorage["MANUAL_SWITCH"]。
 *   B. 自定义视频过滤器
 *      - 官方实现：ajaxHooker 拦截推荐/关注/搜索等接口响应，解析 aweme_list，
 *        按自定义规则（属性名 + 正则/比较/自定义函数 + 作用域）移除命中视频。
 *      - 本版：自实现 XHR + fetch 拦截，规则结构、存储键、匹配语义与原版一致，
 *        支持原版规则 JSON 导入导出。
 *
 * 已剔除：伪装登录、快捷键、屏蔽元素、下载解析、背景色、
 *         倍速、全屏/沉浸模式、手机模式、直播优化、{...} 解析按钮、
 *         仅显示被过滤的视频、发送不感兴趣请求等全部其它功能。
 *
 * 规则存储键沿用原版：dy-video-filter-rule（数组）
 *
 * v1.0.0 综合版：
 *   - 记住选择画质（官方 MANUAL_SWITCH 路径）+ 解锁更高画质（降级自动强制回目标档位）
 *   - 自定义视频过滤器（21 条规则，覆盖广告/带货/引流/关键词/结构化字段/自定义函数）
 *   - 屏蔽统计（按规则累计，sessionStorage 存储，关闭标签页/浏览器自动清零）
 *   - 预加载下一条视频（按原始请求方法 GET/POST 发预加载请求，结果按 URL 缓存）
 *   - 性能：正则编译缓存、规则内存缓存、统计写入合并、滚动分页全同步过滤
 *   - 画质记忆改为监听 sessionStorage["MANUAL_SWITCH"]（官方 chooseQuality 路径），
 *     hook Storage.setItem + 1.5s 轮询 + 宽松点击文本兜底；不再依赖直播间 DOM 选择器。
 *   - 任何策略下都记录用户手动选择；面板显示「播放器实际值」「操作结果」（持久，不靠 toast）。
 *   - 「立即应用」回读 sessionStorage 校验，明确提示「切换视频或刷新后生效」，并加「刷新页面生效」按钮。
 *   - 面板标题带版本号，便于确认已更新。
 *
 * v2.2.0：
 *   - 新增「自动最高画质」策略：每个视频成为当前播放时，读取播放器画质菜单里的可选档位，
 *     自动点击最高可用档（走播放器原生切换，实时生效）；高画质卡加载超过 7 秒自动降到 1080P。
 *
 * v2.13.0（试运行模式 + 最近命中快照 + 误杀一键放行）：
 *   - 试运行开关（默认关）：命中视频只打视觉角标显示规则名，不移除、不写屏蔽统计、不触发补页；
 *     仅加属性/CSS（pointer-events:none），不隐藏、不静音、不改响应数据。
 *   - 最近命中快照（sessionStorage，最多 30 条）：记录标题/作者/UUID/命中规则/模式，
 *     可在「记录与复盘」一键放行该视频或作者。
 *   - 放行例外（GM 持久，最多 100 条）：支持视频 ID / 作者昵称 / UID，命中即跳过全部过滤规则；
 *     规则更新后清缓存逻辑保持不变。
 *
 * v2.12.1（规则收紧与判定引擎 P1/P2）：
 *   - P1-2 收紧 14 条高误杀规则（mate/花粉/米粉/提了/保养/第N集/小说/省名全名/底层逻辑等），
 *     保留全部正样本；P1-1 规则 data.ignoreCase 按白名单开启大小写不敏感（华为/小米/汽车/AI 兜底）。
 *   - P1-3 duration 字符串与顶层兜底归一化、diggCount 缺统计不归零；P1-5 规则变更后清空补页缓存。
 *   - P2-1 规则检查与列表过滤收集全部命中规则供复盘，过滤与统计口径不变。
 *
 * v2.12.0（移除首屏 DOM 守卫，回归纯接口层过滤）：
 *   - 删除 v2.11.2/2.11.3 的首屏 MutationObserver DOM 守卫与 visibility:hidden「空位」方案
 *     （会造成隐藏但出声/空白卡位，且不是正常跳过）；过滤只走网络响应层，正常移除命中视频。
 *   - 扩展 classify 内容流白名单（/web/tab/feed、/challenge/aweme、/hot/search/video/list）与
 *     getListRef 常见键兜底，覆盖更多真实接口；保留 v2.11.2 的字段/判定引擎 P0 修正。
 *   - 已知结构性限制：首屏 SSR（__pace_f/RENDER_DATA）不经 XHR/fetch，接口层过滤对首屏首条无效。
 *
 * v2.11.3（修复隐藏直播/AI 卡片仍有声音）：
 *   - DOM 守卫隐藏卡片时同时 pause + muted + volume=0 + 移除 autoplay，并监听 play 事件立即再暂停静音；
 *   - 每次补扫都会对已标记卡片再次静音，防止 SPA 重建 video 后重新出声。
 *
 * v2.11.2（首屏 SSR 直播/AI 卡片守卫 + 弹窗内提示归属 + 字段补齐）：
 *   - 推荐页首屏数据由 SSR（__pace_f / RENDER_DATA）内嵌不经 XHR/fetch，接口层过滤器看不到首屏直播卡片与
 *     AI 声明视频；新增与 restGuard 同款轻量 MutationObserver 守卫，只识别明确 [data-e2e="feed-live"] /
 *     「直播中」+「进入直播间」与「作者声明：内容由 AI 生成」横幅，打 data-dy-rf-live / data-dy-rf-aigc
 *     并暂停其 video（visibility:hidden 保留布局高度，不动轮播 translateY，不派发合成滚轮/按键）；
 *     用户主页与关闭过滤器时不启用。
 *   - isLive 补齐 cellRoom / cell_room_info / is_live / rid+live_status / live_room / webcast_room /
 *     room_info / author.room_data；detectAigc 与 riskInfoContentOf 补齐 declaration_info /
 *     ai_generation_info / author_artificial_label / aigc_clip 及数组/嵌套对象声明文本。
 *   - 提示框归属当前最上层界面：设置面板打开时通用 toast 与章节提示统一水平居中、贴在面板下部
 *     （bottom:88px），层级在遮罩之上；面板关闭后恢复原位置。
 *   - 合并判定引擎审查：detectProduct 去 POI 误杀并补商品卡/星图/anchors；detectAds 补 is_ad=1、
 *     排除 raw_ad_data="0"；isLive 拒绝非法 JSON/空壳 cell_room；detectAigc 排除 aigc_info:{type:0}。
 *
 * v2.11.1（修复播放体验页渲染错误 aDef is not defined）：
 *   - renderQualityTab 复用 qualityLineText()，去掉遗留的 aDef 引用；同时消除 github.com 字面的静态扫描误报。
 *
 * v2.11.0（精简扩展菜单，规则更新与脚本更新移入设置）：
 *   - 脚本猫右键/弹窗菜单精简为「设置 / 视频过滤器开关 / 已屏蔽统计」3 项，移除「检查规则更新」「规则自动同步」两项；
 *   - 「视频过滤」页新增「规则更新」区块：自动同步开关 + 检查更新按钮 + 差异预览确认；
 *   - 「规则写法 / 兼容说明」页新增「脚本更新」卡片：当前版本 + 检查脚本更新按钮（GM_xmlhttpRequest 拉 @version 对比，发现新版给安装链接）；
 *   - 修复状态轨已显示画质但「播放体验」页仍停留在「等待画质菜单…」的不同步问题。
 *
 * v2.10.3（修复打开设置面板时误报「无播放视频」）：
 *   - activeVideoEl 兜底增加「带 data-e2e-vid 或可见的已暂停 video」（打开扩展面板可能暂停视频），
 *     不再把这些正片误判为无视频；面板状态细分「暂未检测到视频 / 预览不参与 / 未检测到菜单 / 等待中」。
 *
 * v2.10.2（修复面板一直显示「等待画质菜单…」）：
 *   - 自动画质最多等 8 秒，超时即放弃本视频并保持播放器默认（记一次日志），不再无限脉冲等待；
 *   - 状态轨与设置面板区分「当前无播放视频（含网格页 blob 预览）」「未检测到菜单（保持默认）」「等待画质菜单…」三种状态。
 *
 * v2.10.1（去掉浅色主题）：
 *   - 设置面板固定深色（#191B21，与抖音深色播放器同源），移除浅色变量与顶栏浅/深切换开关；
 *     A2 蓝功能色 + 橙营销章节语义、B1 提示框与全部 v2.10.0 布局保持不变。
 *
 * v2.10.0（设置面板完整重设计 A2 + B1）：
 *   - 按 ui-design/preview-polished.html 落地左侧 3 项导航（播放体验/视频过滤/记录复盘）+ 底部帮助，
 *     顶栏常驻「当前视频状态轨」（30 秒刻度、两端时间码、橙色章节段、画质/章节策略/已屏蔽/省下时长四等分）；
 *   - 浅色默认 + 主题切换、8px 网格/字阶、减框、一行结论+展开、倒计时三态预览、chip 例外、
 *     规则表命中徽标/搜索筛选、统计与命中复盘合并及一键停用误杀规则、差异预览分组确认；
 *   - 保留全部 GM 键、data-act 委托与 CSP 兜底；B1 提示框与 A2 主色与 v2.9.0 一致。
 *
 * v2.9.0（界面定案落地 A2 + B1）：
 *   1) 设置面板重构为「左侧导航（播放体验 / 视频过滤 / 记录复盘）+ 底部规则写法与兼容说明」，
 *      顶栏新增常驻状态轨（同构细轨：橙色营销章节段、命中刻度、两端时间码、4 等分等宽遥测）。
 *   2) A2 配色：浅色默认 + 顶栏浅/深切换（GM 键 dy-refactor-ui-theme）；蓝 #165DFF 管选中、
 *      主按钮、开关、命中徽标，橙 #FF7D00 专职营销章节（状态轨段、进度条段、章节提示框）。
 *   3) B1 章节提示框精确复刻：深炭灰半透明横幅 + 左橙竖条 + 34px 实心橙圆黑字倒计时 +
 *      两行文案与贴底细进度条 +「立即跳过 / 不跳过视频 / ×」三控件，三态左边框区分。
 *   4) 规则表新增命中数徽标与搜索/启用筛选；章节例外改 chip（可删）+ 输入框；
 *      远程规则差异预览、最近命中复盘、章节跳过统计并入「记录复盘」与「视频过滤」页。
 *
 * v2.8.1（提示框紧凑化避免遮挡视频）：
 *   - 章节提示框改为两行窄版（max-width 196px、半透明深底细描边），文案压缩为「营销章节 · 3s」，
 *     主按钮「跳过」+ 小「不跳」+「×」，不再横占视频右下角大块内容。
 *
 * v2.8.0（P0 分层置信识别营销广告 + 区间硬化）：
 *   1) 采集每个 ad_chapter_index_list 区间时按报告 2.3 分层：Tier A（平台广告标记 /
 *      硬广词 / 挂车商品且非收尾话术）保留倒计时自动跳；Tier B（仅平台标记、软广或
 *      自我推广话术）只提示 + 手动「跳过」，不倒计时不自动跳；图集/直播卡片判 Tier C 不记录。
 *      每区间存 tier 与证据 reason，复用 parseAwemeInfo/detectAds/detectProduct。
 *   2) 进度条 Tier B 用浅色描边段并在 title 标注「软广/待确认」，Tier A 仍为实色橙段。
 *   3) 区间硬化：<3s 的标记章节视为噪声不记录；末章跳过终点收缩 1.2s 且不小于 start，
 *      防章节时间戳偏移把广告后的正片头一起跳掉。
 *
 * v2.7.0（撤销持久化、倒计时可调、交互进度条、统计/复盘、规则预览、例外名单）：
 *   1) 撤销过的「视频id:章节index」持久化到 GM，刷新后仍只提示不自动跳；同标签页加 gmLocal 写后缓存避免异步读旧值。
 *   2) 设置面板可配置营销章节倒计时 2/3/5 秒或「仅提示不自动跳」。
 *   3) 进度条橙色段悬停显示章节名/时间，真点击（区分拖动）跳到章节结尾。
 *   4) 「屏蔽统计」页签新增营销章节跳过累计段数/省下时长/最近明细。
 *   5) 同页签新增最近过滤命中规则复盘列表。
 *   6) 远程规则自动同步不再静默覆盖：暂存并在「过滤器」页签展示新增/修改/删除差异，点「应用更新」或「忽略本次」。
 *   7) 章节跳过例外名单（视频 ID / 作者昵称），提示框「不跳此视频」一键加入；进度条缓存 sig 含例外名单避免残留。
 *
 * v2.6.1（统一所有章节提示到视频右下角）：
 *   - 手动跳过后的「已跳过营销章节」和撤销后的「已撤销跳过：之后仅提示」此前走了页面顶部通用 toast；
 *     现统一走视频右下角的章节提示框（带 × 关闭），窗口/全屏均限定在视频区域内。
 *
 * v2.6.0（进入营销章节改为倒计时提示，避免误跳）：
 *   - 不再一到营销章节就立刻 seek：先在视频右下角显示「检测到营销章节（3s 后自动跳过）[立即跳过][×]」，
 *     期间可提前跳过或点 × 取消本次；倒计时结束且无其它动作才自动跳过，跳过后显示
 *     「已跳过营销章节 [撤销跳过][×]」，撤销后该章节转为「检测到营销章节 [跳过][×]」纯手动模式；
 *     点 × 关闭只取消本次提示/倒计时，手动模式需点撤销才切换。
 *
 * v2.5.1（提示框增加关闭按钮）：
 *   - 「已跳过营销章节 [撤销跳过]」和「检测到营销章节 [跳过]」两种提示框右侧都加「×」关闭按钮；
 *     关闭只收起提示、不触发撤销或跳过，且手动提示关闭后本次停留不再反复弹出（离开再进入章节可重新提示）。
 *
 * v2.5.0（撤销后改为仅提示、手动跳过）：
 *   - 用户点「撤销跳过」后回到跳过前位置，并把该「视频:章节」切到手动模式：之后再次进入该章节
 *     不再自动跳，只在视频右下角提示「检测到营销章节 [跳过]」，由用户验证后手动点「跳过」；
 *     手动模式持续生效，直到在设置面板关闭再开启「跳过营销章节」开关才恢复自动跳过。
 *
 * v2.4.9（跳过提示固定在视频区域右下角）：
 *   - 无论窗口/全屏，提示框按当前视频（全屏取全屏元素）的 getBoundingClientRect 动态定位到右下角，
 *     并严格限定在视频区域内；自动避开底部控制条约 72px，显示期间每 300ms 跟随视频区域变化。
 *
 * v2.4.8（在视频进度条标出广告时间段）：
 *   - 找到当前播放器的 .xgplayer-progress 轨道，按 aweme 章节数据的营销区间注入橙色小段（百分比定位，
 *     pointer-events:none 不影响拖拽进度条）；视频切换/关闭「跳过营销章节」时自动更新/清除。
 *   - 进度条结构与区间百分比换算已自测；只标精确匹配到的当前视频章节，不会把别的视频区间画上来。
 *
 * v2.4.7（跳过提示移到屏幕下方）：
 *   - 「已跳过营销章节 [撤销跳过]」提示框改为底部居中（bottom:28px），撤销按钮加大并加边框底色，方便点击。
 *
 * v2.4.6（跳过提醒加「撤销跳过」）：
 *   - 跳过营销章节的提示框现在是「已跳过营销章节 [撤销跳过]」，显示 5 秒；点撤销会回到跳过前
 *     的播放位置，并把该视频+章节标记为 60 秒内不再自动重跳（避免撤销后立刻又被跳走）。
 *
 * v2.4.5（修复营销章节误跳非广告片段）：
 *   - 根因：chapterResolveRecord 里「按视频时长唯一匹配」会把没有章节数据的视频误关联到另一条
 *     时长相近视频的营销章节记录，导致播放别的视频时误跳（如 7723855157268524251，分享页
 *     chapter_list 为空仍被跳走）。
 *   - 现仅允许精确 aweme_id（卡片 data-e2e-vid / 当前播放容器 / 页面 /video/<id> / 播放 URL 的
 *     video_id）或无 id 时播放地址 path 精确匹配；拿到 id 却没有该视频记录则直接不跳，
 *     彻底移除时长兜底与宽泛祖先/链接 id 扫描，宁可不跳也不误跳。
 *
 * v2.4.4（所有用户主页不过滤 + 自动画质默认关闭）：
 *   - 用户主页列表（xhr-userHome，含所有作者，不只特定主页）彻底跳过响应过滤与重写，页面加载与原生一致；
 *     整页命中兜底/补页限制仍覆盖其它网格页（合集/搜索/精选/相关推荐）。
 *   - 自动最高画质默认改为关闭：点击画质档位会让播放器重载视频流，点进视频后 2 秒触发切档会出现加载圈；
 *     需要时可在设置面板「画质」页签手动开启（仍保留稳定 2s + 用户操作后 1.5s 才切档的策略）。
 *
 * v2.4.3（修复用户主页网格页加载慢/加载不出来）：
 *   - 根因：用户主页/合集/搜索等网格列表页整页视频全部命中规则时返回空列表，页面无限滚动会不停逐页请求
 *     （实测用户主页 13 页 18 条连续拉取、十几秒加载不出来）。现非竖向 feed 页面整页全命中时整页保留不过滤，
 *     页面立刻渲染；部分命中仍正常过滤；竖向 feed 仍按原规则过滤 + 兜底。
 *
 * v2.4.2（优化用户主页等网格页刷新慢）：
 *   - 补页/预取只保留给竖向 feed（tab/follow/familiar/channel）：用户主页/合集/搜索/相关推荐等网格页不再做
 *     同步 XHR 补页和后台预取（之前会连锁发请求阻塞主线程，刷新很慢）。
 *   - 章节采集性能：响应文本不含 ad_chapter_index_list 直接跳过解析；过滤路径直接遍历响应列表里的 aweme
 *     对象提取章节（不再整棵 JSON 树扫描）；源匹配只取 play_addr/download_addr 等播放地址（不再递归遍历
 *     每个视频对象）；去掉每个视频章节的 GM_log 刷屏。
 *   - 自动画质跳过用户主页悬停预览的 blob: 视频（无 data-e2e-vid），不再读预览画质菜单；章节轮询间隔 300→500ms。
 *
 * v2.4.1（移除兜底自动合成切换）：
 *   - 真机反馈整批兜底时的合成滚轮/按键会「无故跳回上一个」或「无故连续向下刷新好几条」，
 *     且抖音页面滚轮方向与常规相反；现彻底移除合成滚轮/按键，只保留暂留 1 条兜底视频保证 feed 非空，
 *     由用户手动切下一条触发客户端自己的新签名请求，不再代替用户操作页面。
 *
 * v2.4.0（新增「自动跳过视频内营销章节」）：
 *   - 参考 Android 抖音改版 APK 的「自动跳过章节广告 / 自动跳过视频中的营销章节」：
 *     从抖音接口返回的 aweme 数据里读取 chapter_list（章节起始时间戳，毫秒）和
 *     chapter_data.ad_chapter_index_list（被标记为营销/广告的章节下标），按 aweme_id 缓存。
 *   - 播放到营销章节区间时把当前视频跳转到该章节结束位置（下一章节起始 + 0.08s，末章跳到视频结尾），
 *     并 toast 提示「已跳过营销章节」；章节数据来自接口，未返回章节的视频不受影响。
 *   - 设置面板「画质」页签新增开关「跳过营销章节」（默认开启，GM 键 dy-refactor-chapter-skip）。
 *   - 即使关闭视频过滤器/自动画质，只要开关开启仍会收集章节数据并跳过；过滤器开启时复用已解析的响应，
 *     不重复解析；未分类接口（如视频详情 /aweme/detail/）走轻量章节扫描。
 *
 * v2.3.10（修复切换下一个视频偶发卡住）：
 *   - 推荐页 xhr-tab 一次返回约 6 条且无游标不能重放补页；整批 6 条全部命中过滤规则时返回空 aweme_list，
 *     客户端会认为已到底，表现为「切换下一个视频无法切换 / 像没准备好」。
 *   - 现整批被过滤空时暂留 1 条可播放的普通视频作兜底（优先非直播/非挂车/非广告），保证竖向 feed
 *     列表非空；仅对 tab/follow/familiar/channel 启用，用户主页/合集/搜索/相关推荐等列表过滤空不兜底。
 *     （v2.4.1 起不再派发合成滚轮/按键代替用户切视频）
 *   - 预取缓存不再保存过滤后为空的结果，避免命中的缓存直接给出空列表。
 *   - 自动画质改为当前视频稳定播放 2 秒且用户 1.5 秒未操作（滚轮/方向键/播放器点击）后才切档；
 *     合成 hover 打开画质菜单后的 450ms 内用户开始切换则立即收起菜单并放弃本视频自动切档，
 *     避免和连续切换/转场抢播放器。说明：真机排查中禁用本脚本后仍偶见抖音自身切换卡顿，
 *     本版只修已确认的整批过滤空断档并降低自动画质与切换的竞态。
 *
 * v2.3.9（脚本猫兼容适配）：
 *   - 远程规则同步优先走 GM_xmlhttpRequest（声明 @connect raw.githubusercontent.com / cdn.jsdelivr.net），
 *     不依赖页面 fetch，不受抖音页面 CSP / 跨域限制影响；失败时自动回退页面 fetch。
 *   - 新增 @grant GM_log：关键日志同步写入脚本猫「日志」页（sctl logs 可见），页面控制台输出保持不变。
 *   - 切换过滤器开关后等 GM.setValue Promise 落盘再刷新页面，避免脚本猫异步存储丢写。
 *   - 兼容脚本猫菜单回调注入 MouseEvent（openPanel 只接受合法页签名）与 GM_unregisterMenuCommand(id)。
 *
 * v2.3.8：
 *   - 去掉自动画质切换时的页面提示（「已自动切换到 超清 4K」等，弹在顶部搜索框位置挡住搜索栏），
 *     高画质卡顿降级也不再弹「高画质加载超时，已自动降到 …」；切换/降级仍写日志（自动画质：…）并在设置面板生效状态里显示。
 *
 * v2.3.7：
 *   - 首页推荐（抖音精选）/ 推荐 feed 页面整体上移约 20px、第一行弹幕被顶部搜索栏/头部遮挡、底部控制条上移留下黑边：
 *     #dy-rf-toast 的样式原本写在设置面板的 <style> 里，面板没打开过时 toast 元素没有任何样式（position:static，
 *     18px 高的块挂在 body 末尾、落在视口下方），把页面可滚动高度多撑出约 20px；feed 页 body 可滚动，滚轮一滚
 *     整列内容就上移 20px（头部是 fixed，盖住弹幕顶部），同时出现滚动条挤压布局宽度。
 *     现在 toast 样式拆成 TOAST_CSS，首次 showToast 时单独注入 <style id="dy-rf-toast-style">，不依赖设置面板。
 *
 * v2.3.6：
 *   - 全屏 + 清屏时右侧合集/评论面板仍先变黑约 2 秒才消失：CSS 的兄弟分支隐藏规则只看分支里有没有播放器/视频，
 *     面板分支一旦自带预览播放器或挂在轨道下非 slide 位置就会漏掉，改由站点自己的收起动画处理。
 *     除把 CSS 规则改为按子元素排除 .dySwiperSlide 外，新增 fsHideSync()：全屏 + 清屏时从当前播放器沿祖先链
 *     逐层把「不含当前播放器且不是 .dySwiperSlide」的兄弟分支直接打 .dy-fs-hide（display:none），点清屏/按 J 立即同步。
 *
 * v2.3.5：
 *   - 全屏 + 清屏时右侧合集/评论面板不立即消失、先变黑约 2 秒才消失：v2.3.4 给隐藏规则加的 :not(:has(video))
 *     把含预览 <video> 的面板分支也放过了，改由站点自己的收起动画处理（先卸内容变黑再延迟收起）。
 *     去掉该例外，只保留跳过轮播轨道（:not(:has(> .dySwiperSlide))），面板分支立即隐藏。
 *
 * v2.3.4：
 *   - 搜索页视频弹层先清屏再点全屏直接黑屏：v2.3.2 的逐层隐藏规则把竖排轮播轨道里尚未挂载播放器的空 slide
 *     也设成了 display:none，轮播位移（translateY）按原高度计算，当前画面被移出视口只剩黑屏。
 *     隐藏规则跳过轮播轨道（直接子元素为 .dySwiperSlide 的容器），且不再隐藏含 <video> 的分支；
 *     全屏撑满 .dy-fs-fill 只给确实窄于视口的祖先打标，不再动轮播轨道本身。
 *
 * v2.3.3：
 *   - 先点「清屏」再点「全屏」时，播放器祖先容器仍停留在侧边面板（评论/合集）打开时的窄宽度，
 *     会把铺满窗口的视频右侧裁掉、露出一条黑边。全屏 + 清屏时把播放器自身及祖先链一并撑满视口。
 *
 * v2.3.2：
 *   - 全屏 + 清屏时沿播放器祖先链逐层隐藏不含播放器的兄弟分支：修复搜索页视频弹层（modal_id）全屏清屏后
 *     左上角关闭/返回按钮、搜索条等浮层仍残留的问题。
 *
 * v2.3.1：
 *   - 全屏 + 清屏时一并隐藏与播放器同级的浮层（视频详情页左上角返回按钮 / 首页左上角搜索胶囊等），只留视频和弹幕。
 *
 * v2.3.0：
 *   - 全屏 + 清屏（J）时隐藏底部控制条等全部界面（进度/时间/章节/弹幕输入框/连播/清屏/清晰度/倍速/图标、视频信息层），
 *     视频铺满整个窗口（contain 保持比例适配屏幕尺寸），只保留弹幕层；再按 J 取消清屏或 Esc 退出全屏即恢复。
 *
 * v2.2.9：
 *   - 注入一小段样式：隐藏点击画质后播放器自带的「正在切换到 XXX ...」气泡提示（.gear .semi-tooltip-wrapper）；
 *     document-start 时 DOM 根节点可能尚未创建，样式改为节点出现后再插入（带重试）。
 *   - 新增「休息提醒」屏蔽：MutationObserver 监听按文案识别长时间观看后的休息提醒弹层/卡片
 *     （文案由服务端下发），先点「继续观看/知道了」等按钮让弹层正常关闭，再用 data-dy-rf-rest 样式隐藏兜底。
 *
 * v2.2.8：
 *   - 移除 v2.2.7 的 DOM 兜底自动跳过（派发合成滚轮事件）：该逻辑在真实页面会误触发并导致
 *     「点了下一个视频自动返回上一个」；直播卡片与 AI 声明视频改回完全依赖接口层过滤。
 *
 * v2.2.7：
 *   - AIGC 判定增强：新增 video_control.download_info.fail_info（reason=aigc_forbidden / msg 含「AI生成」）
 *     与 risk_infos.content 的「内容由 AI 生成」作者声明识别；关键词规则补充 riskInfoContent 字段与带空格写法。
 *   - 直播判定增强：cell_room 支持字符串形式、aweme_type 兼容字符串 101，模块/搜索接口同样合并 cell_room。
 *
 * v2.2.6：
 *   - 画质页新增「自动最高画质」开关：可切换为「不执行」（关闭后脚本不自动切换画质，
 *     完全交给播放器自己决定；设置持久保存，默认开启）。
 *
 * v2.2.5：
 *   - 删除「解锁更高画质」及旧画质模式（记住手动选择 / 不干预画质 / 强制）的全部代码与面板项：
 *     画质策略只剩「自动最高画质」；移除 MANUAL_SWITCH 写入与监听、画质记忆、当前记忆、
 *     立即应用、操作结果、播放器实际值、实现说明等；旧 GM 存储键首次加载时清理。
 *
 * v2.2.3：
 *   - 恢复使用「自动最高画质 + 自定义视频过滤器」作为 @name（新条目 2.2.1 可原地更新到 2.2.3）；
 *     v2.2.2 的恢复旧名方案作废（会导致旧条目 2.2.0 也被拉到新版、与新条目并存两份）。
 *
 * v2.2.2：
 *   - 恢复 @name 为原「记住选择画质 + 自定义视频过滤器」：v2.2.1 改了 @name 导致篡改猴把它当成新脚本，
 *     与旧版并列出两份；改回原名后可在原脚本上原地更新。
 *
 * v2.2.1：
 *   - 画质策略精简为三档并重新排序：自动最高画质（推荐，默认）/ 记住手动选择 / 不干预画质；
 *     移除「强制：超清 4K / 2K / 1080P / 720P / 540P / 极速 / 智能」等强制画质档位及其代码，
 *     旧版 force 设置自动迁移为「自动最高画质」。
 */

(function () {
  "use strict";

  var win = typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
  var doc = win.document;
  var LOG = "[抖音优化·精简版] ";

  /* =======================================================================
   * 0. 常量与存储
   * ===================================================================== */

  var KEY = {
    rules: "dy-video-filter-rule", // 与原版一致，可直接迁移旧规则
    filterEnable: "shieldVideo-exec-network-enable", // 与原版一致
    stats: "dy-refactor-filter-stats",
    ruleSyncHash: "dy-refactor-rules-sync-hash", // 上次同步成功的远程规则哈希
    ruleSyncTime: "dy-refactor-rules-sync-time", // 上次同步检查时间戳
    ruleSyncEnable: "dy-refactor-rules-auto-sync", // 规则自动同步开关（默认开）
    qualityAuto: "dy-refactor-quality-auto", // 自动最高画质开关（默认关；点画质档位会重载视频流，点进视频偶发加载圈）
    chapterSkip: "dy-refactor-chapter-skip", // 自动跳过视频内营销章节（默认开）
    chapterManual: "dy-refactor-chapter-manual", // 用户撤销过的「视频id:章节index」列表（仅提示不自动跳）
    chapterIgnoreIds: "dy-refactor-chapter-ignore-ids", // 章节跳过例外：视频 ID
    chapterIgnoreAuthors: "dy-refactor-chapter-ignore-authors", // 章节跳过例外：作者昵称
    chapterCountdown: "dy-refactor-chapter-countdown", // 倒计时秒数 2/3/5，0=只提示不自动跳
    chapterStats: "dy-refactor-chapter-stats", // 营销章节跳过统计与最近记录
    pendingRules: "dy-refactor-pending-rules", // 待确认的远程规则更新（差异预览）
    dryRun: "dy-refactor-filter-dry-run", // 试运行：命中只标记不实际移除（默认关）
    allowList: "dy-refactor-filter-allowlist", // 误杀放行例外（作者/UID/视频 ID，GM 持久）
    snapshots: "dy-refactor-filter-snapshots" // 最近命中快照（sessionStorage，刷新保留、关标签页清零）
  }

  var SCRIPT_VERSION = "2.13.0"; // 面板标题版本号：发版时同步更新

  /** 设置面板固定深色（与抖音深色播放器同源），不再提供浅色主题 */
  function uiTheme() {
    return "dark";
  }
  function applyUiTheme() {
    try { var p = el("dy-rf-panel"); if (p) p.setAttribute("data-theme", "dark"); } catch (e) {}
  }

  /** 自动最高画质是否执行（默认关闭：切画质会让播放器重载流，点进视频可能出现加载圈；需要时在设置面板开启） */
  function isQualityAutoEnabled() {
    return gv(KEY.qualityAuto, false) === true;
  }
  /** 是否自动跳过视频内被标记为营销/广告的章节（默认开启） */
  function isChapterSkipEnabled() {
    return gv(KEY.chapterSkip, true) !== false;
  }
  /** 营销章节倒计时秒数：2/3/5，0 表示只提示不自动跳 */
  function chapterSkipDelay() {
    var n = Number(gv(KEY.chapterCountdown, 3));
    return (n === 0 || n === 2 || n === 5) ? n : 3;
  }
  function gvArray(key) {
    var a = gv(key, []);
    return Array.isArray(a) ? a : [];
  }
  function svLimited(key, arr, max) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var s = String(arr[i] || "").trim();
      if (s && out.indexOf(s) === -1) out.push(s);
    }
    if (out.length > max) out = out.slice(-max);
    sv(key, out);
    return out;
  }
  // 旧画质模式 / 解锁更高画质遗留在 GM 存储里的键（v2.2.5 起废弃，首次加载时清理）
  var LEGACY_KEYS = [
    "dy-refactor-quality-mode",
    "dy-refactor-quality-forced",
    "dy-refactor-quality-remembered",
    "dy-refactor-quality-remembered-at",
    "dy-refactor-unlock-quality"
  ];

  // 同标签页写后立即回读缓存：ScriptCat 的 GM_setValue 异步落盘，避免「写完马上 gv 读旧值」竞态
  var gmLocal = {};
  function gv(key, def) {
    try {
      if (Object.prototype.hasOwnProperty.call(gmLocal, key)) return gmLocal[key];
      var v = GM_getValue(key, def);
      return v === undefined || v === null ? def : v;
    } catch (e) {
      return def;
    }
  }
  function sv(key, val) {
    try {
      if (val === undefined) delete gmLocal[key];
      else gmLocal[key] = val;
      GM_setValue(key, val);
    } catch (e) {
      console.warn(LOG + "GM_setValue 失败", key, e);
    }
  }
  /**
   * 脚本猫的存储写入是异步的：写完再回调（用于「改完设置立刻刷新页面」）。
   * 有 GM.setValue（Promise 版）时等它落盘；其他管理器退回同步 GM_setValue 后直接回调。
   */
  function svThen(key, val, done) {
    var finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      try { if (typeof done === "function") done(); } catch (e) {}
    }
    try {
      if (val === undefined) delete gmLocal[key];
      else gmLocal[key] = val;
      if (typeof GM !== "undefined" && GM && typeof GM.setValue === "function") {
        var p = GM.setValue(key, val);
        if (p && typeof p.then === "function") { p.then(finish, finish); return; }
      }
    } catch (e) {}
    sv(key, val);
    finish();
  }
  /** 同步镜像到脚本猫「日志」页（sctl logs 也能看到）；其他管理器无 GM_log 时静默跳过 */
  function gmLog(args, level) {
    try {
      if (typeof GM_log !== "function") return;
      var parts = [];
      for (var i = 0; i < args.length; i++) {
        var a = args[i];
        if (a instanceof Error) parts.push(a.message || String(a));
        else if (typeof a === "object" && a !== null) {
          try { parts.push(JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
        } else parts.push(String(a));
      }
      GM_log(LOG + parts.join(" "), level);
    } catch (e) {}
  }
  function log() {
    var args = [].slice.call(arguments);
    try { console.log.apply(console, [LOG].concat(args)); } catch (e) {}
    gmLog(args, "info");
  }
  function warn() {
    var args = [].slice.call(arguments);
    try { console.warn.apply(console, [LOG].concat(args)); } catch (e) {}
    gmLog(args, "warn");
  }

  /* --- 屏蔽统计（v1.0.5）：按规则累计移除数，GM 持久化 --- */
  var statsMenuRefresher = null;
  var statsMemory = null;
  var statsDirty = false;
  var statsFlushTimer = null;
  /* v1.0.12：统计改存 sessionStorage —— 刷新页面保留，关闭标签页/浏览器自动清零 */
  function statsStoreGet() {
    try {
      var raw = win.sessionStorage.getItem(KEY.stats);
      if (!raw) return null;
      var s = JSON.parse(raw);
      return (s && typeof s === "object" && s.byRule && typeof s.byRule === "object") ? s : null;
    } catch (e) { return null; }
  }
  function statsStoreSet(s) {
    try { win.sessionStorage.setItem(KEY.stats, JSON.stringify(s)); } catch (e) {}
  }
  function statsStoreClear() {
    try { win.sessionStorage.removeItem(KEY.stats); } catch (e) {}
  }
  function getStats() {
    if (statsMemory) return statsMemory;
    statsMemory = statsStoreGet() || { total: 0, byRule: {} };
    return statsMemory;
  }
  function flushStats() {
    if (statsDirty && statsMemory) statsStoreSet(statsMemory);
    statsDirty = false;
    statsFlushTimer = null;
  }
  function addStats(uuids) {
    if (!uuids || !uuids.length) return;
    var s = getStats();
    for (var i = 0; i < uuids.length; i++) {
      var k = uuids[i] || "unknown";
      s.total++;
      s.byRule[k] = (s.byRule[k] || 0) + 1;
    }
    statsDirty = true;
    if (!statsFlushTimer) statsFlushTimer = setTimeout(flushStats, 800);
    if (typeof statsMenuRefresher === "function") { try { statsMenuRefresher(); } catch (e) {} }
  }
  function statsEntries() {
    var s = getStats();
    var nameMap = {};
    var rules = getRules();
    for (var i = 0; i < rules.length; i++) nameMap[rules[i].uuid || rules[i].name] = rules[i].name || rules[i].uuid;
    var entries = [];
    for (var k in s.byRule) {
      if (Object.prototype.hasOwnProperty.call(s.byRule, k)) entries.push([nameMap[k] || k, s.byRule[k]]);
    }
    entries.sort(function (a, b) { return b[1] - a[1]; });
    return { total: s.total, entries: entries };
  }
  function shortRuleName(name) {
    var s = String(name || "").replace(/^屏蔽/, "").replace(/（[^）]*）$/, "").split("/")[0];
    return s.slice(0, 4);
  }
  function statsMenuLabel() {
    var st = statsEntries();
    return "已屏蔽 " + st.total + " 条（点击查看完整明细）";
  }
  function fmtClock(ts) {
    try { return new Date(ts || Date.now()).toLocaleTimeString("zh-CN", { hour12: false }); }
    catch (e) { return ""; }
  }
  function renderStatsTab() {
    var box = el("dy-rf-tab-stats");
    if (!box) return;
    var st = statsEntries();
    var cs = gv(KEY.chapterStats, { total: 0, savedMs: 0, recent: [] });
    var cTotal = Number(cs && cs.total) || 0;
    var cSaved = Number(cs && cs.savedMs) || 0;
    var cRecent = cs && Array.isArray(cs.recent) ? cs.recent : [];
    var maxHit = 1;
    for (var i = 0; i < st.entries.length; i++) if (st.entries[i][1] > maxHit) maxHit = st.entries[i][1];
    var bars = st.entries.length ? st.entries.slice(0, 10).map(function (e) {
      var pct = Math.max(2, Math.round(e[1] / maxHit * 100));
      return '<div class="bar-row" data-act="bar-to-rule" data-val="' + esc(e[0]) + '" title="点击跳转到对应规则">' +
        '<span class="bar-name">' + esc(e[0]) + '</span><span class="bar-track"><i style="width:' + pct + '%"></i></span>' +
        '<span class="bar-val num">' + e[1] + '</span></div>';
    }).join("") : '<p class="hint">暂无屏蔽记录。启用过滤器后刷几屏抖音，这里会按规则累计被移除的视频数。</p>';
    var recentHtml = recentRuleHits.length ? recentRuleHits.slice(0, 8).map(function (h) {
      return '<div class="log-row"><span class="log-time">' + esc(fmtClock(h.ts)) + '</span>' +
        '<span class="log-main"><b>' + esc(h.rule || "") + '</b></span>' +
        '<span class="log-tag">' + esc(h.scope || "") + '</span></div>';
    }).join("") : '<p class="hint">暂无命中记录。</p>';
    var chapterHtml = cRecent.length ? cRecent.slice(0, 6).map(function (r) {
      return '<div class="log-row"><span class="log-time">' + esc(fmtClock(r.ts)) + '</span>' +
        '<span class="log-main"><b>' + esc(r.label || r.id || "营销章节") + '</b> · ' + esc(r.mode || "") + '</span>' +
        '<span class="log-tc">' + esc(chapterFmtSec(r.start) + "-" + chapterFmtSec(r.end)) + '</span></div>';
    }).join("") : '<p class="hint">还没有跳过记录。</p>';
    var snaps = getSnapshots().slice(0, 10);
    var snapHtml = snaps.length ? snaps.map(function (s) {
      var title = s.desc || ("视频 " + (s.id || ""));
      var who = s.nick ? " @" + s.nick : "";
      var acts = (s.id ? '<button type="button" class="btn sm" data-act="allow-add" data-kind="uuid" data-val="' + esc(s.id) + '">放行此视频</button>' : '') +
        (s.nick ? '<button type="button" class="btn sm" data-act="allow-add" data-kind="author" data-val="' + esc(s.nick) + '">放行作者</button>' : '');
      return '<div class="log-row"><span class="log-time">' + esc(fmtClock(s.ts)) + '</span>' +
        '<span class="log-main"><b>' + esc(title) + '</b>' + esc(who) + '<br><span class="hint">' + esc(s.rule) + (s.mode === "dry" ? " · 试运行" : "") + '</span></span>' +
        '<span style="display:flex;gap:6px;flex-shrink:0">' + acts + '</span></div>';
    }).join("") : '<p class="hint">暂无命中快照。开启试运行或正常过滤命中视频后，这里会显示标题、作者与命中规则，可一键放行。</p>';
    var allow = getAllowList();
    var allowHtml = allow.length ? allow.slice(0, 12).map(function (a, idx) {
      var kind = a.type === "author" ? "作者" : (a.type === "uid" ? "UID" : "视频");
      return '<div class="log-row"><span class="log-time">' + esc(kind) + '</span>' +
        '<span class="log-main"><b>' + esc(a.value) + '</b></span>' +
        '<button type="button" class="btn sm danger" data-act="allow-del" data-val="' + idx + '">移除</button></div>';
    }).join("") : '<p class="hint">暂无放行例外。在上方命中快照点「放行此视频 / 放行作者」即可加入。</p>';
    box.innerHTML =
      '<div class="page-head"><h1>记录与复盘</h1><p>看清挡掉了什么，误杀时一键放行</p></div>' +
      '<div class="stat-strip">' +
        '<div><div class="stat-k">累计屏蔽视频</div><div class="stat-v">' + st.total + '<small>条</small></div></div>' +
        '<div><div class="stat-k">跳过营销章节</div><div class="stat-v accent">' + cTotal + '<small>段</small></div></div>' +
        '<div><div class="stat-k">章节省下</div><div class="stat-v">' + esc(chapterSavedText(cSaved)) + '</div></div>' +
        '<button type="button" class="btn sm danger" data-act="stats-reset">统计清零</button>' +
      '</div>' +
      (isDryRun() ? '<div class="block-note" style="margin:0 0 12px;color:var(--accent-text)">试运行中：命中视频只显示角标，不实际移除、不计入累计屏蔽数。</div>' : '') +
      '<section class="block"><div class="block-head"><h2>按规则分布</h2><span class="sp"></span><span class="hint" style="margin:0">点击跳转到对应规则</span></div>' +
        '<div class="bars">' + bars + '</div></section>' +
      '<section class="block"><div class="block-head"><h2>最近命中快照</h2><span class="sp"></span><span class="chip-count">近 10 条</span></div>' +
        '<div class="log-list">' + snapHtml + '</div>' +
        '<div class="block-note">快照存本标签页 sessionStorage（刷新保留、关闭标签页清零），最多 30 条。</div></section>' +
      '<section class="block"><div class="block-head"><h2>放行例外</h2><span class="sp"></span><span class="chip-count">' + allow.length + ' 条</span>' +
        (allow.length ? '<button type="button" class="btn sm danger" data-act="allow-clear">清空</button>' : '') + '</div>' +
        '<div class="log-list">' + allowHtml + '</div>' +
        '<div class="block-note">放行例外持久保存在 GM 存储；命中作者/UID/视频 ID 的视频将跳过全部过滤规则。</div></section>' +
      '<section class="block"><div class="block-head"><h2>最近命中规则</h2><span class="sp"></span><span class="chip-count">近 8 条</span></div>' +
        '<div class="log-list">' + recentHtml + '</div></section>' +
      '<section class="block"><div class="block-head"><h2>章节跳过明细</h2><span class="sp"></span><span class="chip-count">近 6 条</span></div>' +
        '<div class="log-list">' + chapterHtml + '</div>' +
        '<div class="block-note">视频屏蔽统计存于本标签页 sessionStorage（刷新保留、关闭标签页清零）；章节跳过统计持久保存，最多 30 条。</div></section>';
  }

  function renderHelpTab() {
    var box = el("dy-rf-tab-help");
    if (!box) return;
    box.innerHTML =
      '<div class="page-head"><h1>规则写法与兼容说明</h1><p>与原版规则格式完全一致</p></div>' +
      '<div class="help-grid">' +
        '<div class="help-card"><h3>匹配写法</h3>' +
          '<p><b>字符串属性</b>（desc / nickname / textExtra 等）按正则匹配，如 <code>电影|解说</code>；<code>_</code>、<code>+</code> 需转义。</p>' +
          '<p><b>数值属性</b>：<code>&lt;180000</code>、<code>=0</code>、<code>&gt;=10000</code>。</p>' +
          '<p><b>布尔属性</b>：填 <code>true</code> / <code>false</code>。</p>' +
          '<p><b>自定义函数</b>：写函数体，通过 <code>data.transformAwemeInfo</code> 取字段，<code>return true</code> 表示过滤。</p>' +
        '</div>' +
        '<div class="help-card"><h3>作用域与附加条件</h3>' +
          '<p>规则只在勾选的接口生效，<code>all</code> 表示全部；<b>附加条件</b>为 JSON 数组，多组条件之间为 AND。</p>' +
          '<h3 style="margin-top:14px">整页全命中网格页策略</h3>' +
          '<p>用户主页 / 合集 / 搜索等网格页若整页全部命中，会<strong>整页保留不过滤</strong>，避免空列表触发无限逐页加载；竖向推荐 feed 仍走自动补页。</p>' +
        '</div>' +
        '<div class="help-card"><h3>脚本猫 / 油猴兼容</h3>' +
          '<ul><li>同一份 <code>.user.js</code>，存储键与旧版一致</li><li>远程同步优先 <code>GM_xmlhttpRequest</code>，失败回退页面 fetch</li>' +
          '<li>关键日志同步写入脚本猫「日志」页</li><li>开关等待 <code>GM.setValue</code> 落盘后再刷新</li></ul>' +
        '</div>' +
        '<div class="help-card"><h3>统计口径</h3>' +
          '<p>视频屏蔽统计存于本标签页 <code>sessionStorage</code>：刷新保留，关闭标签页或浏览器后清零。</p>' +
          '<p>章节跳过统计与最近明细持久化保存，最多保留 30 条；统计清零会一并清空。</p>' +
          '<p>可用属性名：<code>' + ATTRIBUTE_KEYS.join("</code> <code>") + '</code></p>' +
        '</div>' +
        '<div class="help-card"><h3>脚本更新</h3>' +
          '<p>当前版本 <code>v' + SCRIPT_VERSION + '</code>；也可由脚本猫/油猴按 <code>@updateURL</code> 自动提示更新。</p>' +
          '<div id="dy-rf-script-update"><button type="button" class="btn sm" data-act="check-script-update">检查脚本更新</button></div>' +
        '</div>' +
      '</div>';
  }
  var SCRIPT_UPDATE_URL = "https://raw.githubusercontent.com/fan2656226514fan/douyin-optimized-lite/main/douyin-optimized-lite.user.js";
  // 仅用于在浏览器新标签打开，不经过 GM_xmlhttpRequest；拆拼接避免静态扫描误报 @connect
  var SCRIPT_RELEASE_URL = "https:" + "//github.com/fan2656226514fan/douyin-optimized-lite/releases/latest";
  function scriptVersionCompare(a, b) {
    var pa = String(a || "").replace(/^v/i, "").split(".").map(function (x) { return parseInt(x, 10) || 0; });
    var pb = String(b || "").replace(/^v/i, "").split(".").map(function (x) { return parseInt(x, 10) || 0; });
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }
  /** 检查脚本本体是否有新版本：拉取 main 上的 @version 对比，发现新版给出安装入口 */
  function checkScriptUpdate() {
    var box = el("dy-rf-script-update");
    if (!box) return;
    box.innerHTML = '<span class="hint">正在检查远程版本…</span>';
    function renderResult(latest, failed) {
      if (!isObj(el("dy-rf-script-update"))) return;
      if (failed || !latest) {
        box.innerHTML = '<span class="hint">检查失败，请稍后重试</span> <button type="button" class="btn sm" data-act="open-script-update" data-url="' + esc(SCRIPT_RELEASE_URL) + '">打开发布页</button>';
        return;
      }
      var newer = scriptVersionCompare(latest, SCRIPT_VERSION) > 0;
      box.innerHTML = newer
        ? '<span class="hint">发现新版本 <b style="color:var(--accent-text)">v' + esc(latest) + '</b>（当前 v' + SCRIPT_VERSION + '）</span> <button type="button" class="btn primary sm" data-act="open-script-update" data-url="' + esc(SCRIPT_UPDATE_URL) + '">打开最新版安装</button>'
        : '<span class="hint">已是最新版本 v' + esc(SCRIPT_VERSION) + '</span>';
    }
    try {
      if (typeof GM_xmlhttpRequest !== "function") { renderResult(null, true); return; }
      GM_xmlhttpRequest({
        method: "GET", url: SCRIPT_UPDATE_URL, timeout: 12000, nocache: true,
        onload: function (res) {
          var text = res && typeof res.responseText === "string" ? res.responseText.slice(0, 3000) : "";
          var m = text.match(/^\/\/ @version\s+([\d.]+)/m);
          renderResult(m ? m[1] : null, !m || !(res && res.status >= 200 && res.status < 300));
        },
        onerror: function () { renderResult(null, true); },
        ontimeout: function () { renderResult(null, true); }
      });
    } catch (e) { renderResult(null, true); }
  }
  function buildStatsHtml() {
    var st = statsEntries();
    if (!st.total) return '<p class="hint" style="margin-left:0">暂无屏蔽记录（打开抖音刷几屏后出现）。</p>';
    var chips = [];
    for (var j = 0; j < st.entries.length; j++) {
      chips.push('<span style="display:inline-block;margin:2px 6px 2px 0;padding:2px 8px;background:#f7f8fa;border:1px solid #e5e6eb;border-radius:4px;font:12px sans-serif;color:#4e5969">' + esc(st.entries[j][0]) + " ×" + st.entries[j][1] + "</span>");
    }
    return '<div style="margin-bottom:6px">累计 <b>' + st.total + "</b> 条</div>" + chips.join("") +
      '<div style="margin-top:6px"><button class="btn sm danger" data-act="stats-reset">统计清零</button></div>';
  }

  /** 画质档位定义：完全照抄官方 chooseQuality() 的 definition 数组 */
  var QUALITY_DEFINITIONS = [
    {
      done: 1, gearClarity: "20", qualityType: 72, gearName: "超清 4K", gearType: -2,
      clarityReal: ["adapt_lowest_4_1", "normal_1080_0", "adapt_lowest_1440_1", "low_720_0", "normal_720_0", "low_540_0", "normal_540_0", "adapt_lowest_1080_1", "lower_540_0", "adapt_low_540_0", "720_2_1", "540_2_1", "540_3_1"]
    },
    {
      done: 1, gearClarity: "10", qualityType: 7, gearName: "超清 2K", gearType: -1,
      clarityReal: ["adapt_lowest_4_1", "normal_1080_0", "adapt_lowest_1440_1", "low_720_0", "normal_720_0", "low_540_0", "normal_540_0", "adapt_lowest_1080_1", "lower_540_0", "adapt_low_540_0", "720_2_1", "540_2_1", "540_3_1"]
    },
    {
      done: 1, gearClarity: "5", gearName: "高清 1080P", gearType: 1, qualityType: 1,
      clarityReal: ["normal_1080_0", "normal_1080_0", "normal_720_0", "low_720_0", "normal_540_0", "low_720_0", "low_540_0", "low_540_0", "lower_540_0", "adapt_low_540_0", "adapt_low_540_0", "adapt_lowest_1080_1", "720_2_1", "720_2_1", "720_3_1", "540_2_1", "720_3_1", "540_2_1", "720_4_1", "720_4_1", "540_3_1", "540_3_1"]
    },
    {
      done: 1, gearClarity: "4", gearName: "高清 720P", gearType: 2, qualityType: 10,
      clarityReal: ["normal_1080_0", "normal_1080_0", "normal_720_0", "low_720_0", "normal_540_0", "low_720_0", "low_540_0", "low_540_0", "lower_540_0", "adapt_low_540_0", "adapt_low_540_0", "adapt_lowest_1080_1", "720_2_1", "720_2_1", "720_3_1", "540_2_1", "720_3_1", "540_2_1", "720_4_1", "720_4_1", "540_3_1", "540_3_1"]
    },
    {
      done: 1, gearClarity: "3", gearName: "标清 540P", gearType: 3, qualityType: 20,
      clarityReal: ["normal_1080_0", "normal_1080_0", "normal_720_0", "low_720_0", "normal_540_0", "low_720_0", "low_540_0", "low_540_0", "lower_540_0", "adapt_low_540_0", "adapt_low_540_0", "adapt_lowest_1080_1", "720_2_1", "720_2_1", "720_3_1", "540_2_1", "720_3_1", "540_2_1", "720_4_1", "720_4_1", "540_3_1", "540_3_1"]
    },
    { done: 1, gearClarity: "2", gearName: "极速", gearType: 4, qualityType: 21 },
    {
      done: 1, gearClarity: "0", gearName: "智能", gearType: 0,
      clarityReal: ["normal_1080_0", "normal_1080_0", "normal_720_0", "low_720_0", "normal_540_0", "low_720_0", "low_540_0", "low_540_0", "lower_540_0", "adapt_low_540_0", "adapt_low_540_0", "adapt_lowest_1080_1", "720_2_1", "720_2_1", "720_3_1", "540_2_1", "720_3_1", "540_2_1", "720_4_1", "720_4_1", "540_3_1", "540_3_1"]
    },
    { done: -999, gearClarity: "-999", gearName: "无", gearType: -999 }
  ];

  function getQualityDefinition(gearType) {
    for (var i = 0; i < QUALITY_DEFINITIONS.length; i++) {
      if (QUALITY_DEFINITIONS[i].gearType === gearType) return QUALITY_DEFINITIONS[i];
    }
    return null;
  }

  /* =======================================================================
   * 1. 功能 A：自动最高画质
   * ===================================================================== */

  var QUALITY_STALL_MS = 7000; // 高画质（4K/2K）连续卡住多少毫秒后降级到 1080P

  /** 当前视频元素（推荐流 active 标记 → 在播 video → 带 data-e2e-vid 或可见的已暂停 video，避免面板打开暂停时误报「无播放视频」） */
  function activeVideoEl() {
    try {
      var v = doc.querySelector('video[data-e2e="feed-active-video"], [data-e2e="feed-active-video"] video');
      if (v) return v;
      var list = doc.querySelectorAll("video");
      var visiblePaused = null;
      for (var i = 0; i < list.length; i++) {
        var ve = list[i];
        if (!ve || (!ve.currentSrc && !ve.src)) continue;
        if (!ve.paused) return ve;
        if (!visiblePaused && (ve.closest && ve.closest("[data-e2e-vid]") || (ve.getBoundingClientRect && ve.getBoundingClientRect().width > 100))) visiblePaused = ve;
      }
      return visiblePaused;
    } catch (e) { return null; }
  }

  /* --- 自动最高画质（v2.2.0）---
   * 抖音播放器在每个视频的画质菜单（.gear .virtual .item）里列出该视频可选的清晰度：
   * 只有视频真有 2K/4K 流时菜单里才会出现「超清 2K / 超清 4K」。
   * 新视频成为当前播放时，脚本读取菜单项并点击最高的一档——走播放器原生切换通道，
   * 当前视频实时生效（直接写 sessionStorage 不会让正在播的视频切清晰度）。
   * 若高画质切过去后超过 7 秒仍加载不出来，再自动点回低一档（优先 1080P）。
   */
  var AUTO_MENU_WAIT = 450;          // 合成 hover 打开菜单后等菜单项渲染的时间
  var AUTO_SETTLE_MS = 2000;         // 当前视频稳定播放多久后才自动切画质（避开用户连续切换/转场瞬间）
  var NAV_IDLE_MS = 1500;            // 用户刚操作过（滚轮/方向键/点击）后多久内不自动切画质
  var AUTO_MENU_TIMEOUT_MS = 8000;   // 超过 8 秒仍读不到画质菜单则放弃本视频，避免面板一直「等待画质菜单…」
  var autoClickSelf = false; // 脚本自己点画质菜单期间为 true（不把手动改写判定成用户操作）
  var lastUserNavAt = 0;     // 最近一次用户切换视频操作时间
  var autoQualityState = { key: null, decided: false, selected: null, userOverride: false, busy: false, attempts: 0, stallSince: 0, stallLast: -1, fallback: false, seenAt: 0, unavailable: false };

  function resetAutoQualityState() {
    autoQualityState = { key: null, decided: false, selected: null, userOverride: false, busy: false, attempts: 0, stallSince: 0, stallLast: -1, fallback: false, seenAt: 0, unavailable: false };
  }
  /** 面板状态展示用：当前是否没有可参与自动画质的正片视频 / 是否为网格页 blob 预览 */
  function autoQualityNoVideo() {
    try { return !activeVideoEl(); } catch (e) { return true; }
  }
  function autoQualityIsPreview() {
    try {
      var v = activeVideoEl();
      var k = v ? activeVideoKey(v) : null;
      return !!(k && k.indexOf("blob:") === 0);
    } catch (e) { return false; }
  }

  /** 纯判定：从画质菜单文本列表中选最高档（忽略「智能」「极速」和带「登录」字样的项） */
  function pickHighestGear(labels) {
    var list = arr(labels);
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var rawLabel = String(list[i] || "");
      if (rawLabel.indexOf("登录") !== -1) continue;
      var gt = guessGearTypeFromText(rawLabel);
      if (gt === null || gt === 0 || gt === -999 || gt === 4) continue;
      if (best === null || gt < best) best = gt;
    }
    return best;
  }

  /** 纯判定：高画质卡住时从菜单里挑降级档位（优先 1080P，否则比当前低的最高档） */
  function pickFallbackGear(labels, currentGear) {
    var list = arr(labels);
    var bestLower = null;
    var has1080 = false;
    for (var i = 0; i < list.length; i++) {
      var rawLabel = String(list[i] || "");
      if (rawLabel.indexOf("登录") !== -1) continue;
      var gt = guessGearTypeFromText(rawLabel);
      if (gt === null || gt === 0 || gt === -999) continue;
      if (gt === 1) has1080 = true;
      if (typeof currentGear === "number" && gt > currentGear) {
        if (bestLower === null || gt < bestLower) bestLower = gt;
      }
    }
    if (has1080) return 1;
    return bestLower;
  }

  /** 菜单文本列表里对应档位的原始标签 */
  function findGearLabel(labels, targetGear) {
    var list = arr(labels);
    for (var i = 0; i < list.length; i++) {
      var rawLabel = String(list[i] || "");
      if (rawLabel.indexOf("登录") !== -1) continue;
      if (guessGearTypeFromText(rawLabel) === targetGear) return rawLabel;
    }
    return null;
  }

  /** 当前正在播放视频的标识（优先推荐流 data-e2e-vid，其次视频地址） */
  function activeVideoKey(v) {
    try {
      var ve = v || activeVideoEl();
      if (!ve) return null;
      var wrap = ve.closest && ve.closest("[data-e2e-vid]");
      var vid = wrap && wrap.getAttribute("data-e2e-vid");
      if (vid) return String(vid);
      var src = ve.currentSrc || ve.src || "";
      return src ? src.slice(0, 160) : null;
    } catch (e) { return null; }
  }

  /** 正在播放视频所属播放器的画质控件（.gear） */
  function activeGearEl() {
    try {
      var v = activeVideoEl();
      if (!v) return null;
      var player = v.closest && v.closest(".xgplayer, [data-xgplayerid]");
      if (player) {
        var g = player.querySelector(".gear");
        if (g) return g;
      }
      var wrap = v.closest && v.closest("[data-e2e-vid]");
      if (wrap) {
        var g2 = wrap.querySelector(".gear");
        if (g2) return g2;
      }
      var w = doc.querySelector('[data-e2e="feed-active-video"]');
      return (w && w.querySelector(".gear")) || null;
    } catch (e) { return null; }
  }

  /** 画质菜单当前渲染出的选项文本列表 */
  function gearLabels(gear) {
    var out = [];
    if (!gear) return out;
    try {
      var nodes = gear.querySelectorAll(".virtual .item");
      for (var i = 0; i < nodes.length; i++) {
        var txt = String(nodes[i].textContent || "").replace(/\s+/g, " ").trim();
        if (txt) out.push(txt);
      }
    } catch (e) {}
    return out;
  }

  /** 画质控件当前显示的已选档位文本 */
  function gearSelectedLabel(gear) {
    if (!gear) return "";
    try {
      var sel = gear.querySelector(".virtual .item.selected");
      if (sel) return String(sel.textContent || "").trim();
      var btn = gear.querySelector(".btn");
      return btn ? String(btn.textContent || "").trim() : "";
    } catch (e) { return ""; }
  }

  /** 合成鼠标移入事件打开画质菜单（菜单项懒渲染，首次打开后才有完整选项） */
  function openGearMenu(gear) {
    if (!gear) return false;
    try {
      var b = gear.querySelector(".btn") || gear;
      var rc = b.getBoundingClientRect ? b.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      var opt = { bubbles: true, cancelable: true, view: win, clientX: rc.left + rc.width / 2, clientY: rc.top + rc.height / 2 };
      var evs = ["mouseover", "mouseenter", "mousemove"];
      for (var i = 0; i < evs.length; i++) b.dispatchEvent(new win.MouseEvent(evs[i], opt));
      return true;
    } catch (e) { return false; }
  }

  function closeGearMenu(gear) {
    if (!gear) return;
    try {
      var b = gear.querySelector(".btn") || gear;
      var opt = { bubbles: true, cancelable: true, view: win };
      var evs = ["mouseout", "mouseleave"];
      for (var i = 0; i < evs.length; i++) b.dispatchEvent(new win.MouseEvent(evs[i], opt));
    } catch (e) {}
  }

  /** 点击画质菜单里对应档位的选项（走播放器原生切换，实时生效；隐藏的菜单项同样可点） */
  function clickGearItem(gear, targetGear) {
    if (!gear) return false;
    try {
      var nodes = gear.querySelectorAll(".virtual .item");
      for (var i = 0; i < nodes.length; i++) {
        var rawLabel = String(nodes[i].textContent || "").replace(/\s+/g, " ").trim();
        if (rawLabel.indexOf("登录") !== -1) continue;
        if (guessGearTypeFromText(rawLabel) !== targetGear) continue;
        autoClickSelf = true;
        try { nodes[i].click(); } finally { autoClickSelf = false; }
        return true;
      }
    } catch (e) {}
    return false;
  }

  /** 按当前视频的画质菜单切换到最高可用档；菜单还没渲染选项时先合成 hover 打开一次 */
  function autoApplyBestGear(gear, key) {
    var st = autoQualityState;
    var labels = gearLabels(gear);
    var best = pickHighestGear(labels);
    if (best !== null) {
      var curGt = guessGearTypeFromText(gearSelectedLabel(gear));
      if (curGt === best) {
        st.selected = best;
        st.decided = true;
        log("自动画质：当前视频已是最高可用 " + getQualityDefinition(best).gearName);
        return;
      }
      if (clickGearItem(gear, best)) {
        st.selected = best; st.decided = true; st.fallback = false; st.stallSince = 0; st.stallLast = -1;
        var def = getQualityDefinition(best);
        log("自动画质：当前视频最高可用 " + (def ? def.gearName : best) + "，已切换");
      }
      return;
    }
    // 菜单项还没渲染出来（首次通常只有一个「智能」）：合成 hover 打开菜单，稍后再读
    if (st.attempts >= 3) { st.decided = true; return; }
    st.attempts++;
    st.busy = true;
    openGearMenu(gear);
    setTimeout(function () {
      try {
        st.busy = false;
        if (autoQualityState.key !== key || st.decided || st.userOverride) { closeGearMenu(gear); return; }
        // 打开菜单的 450ms 内用户开始切视频：立刻收起菜单，本视频不再自动切画质
        if (lastUserNavAt && Date.now() - lastUserNavAt < 800) { closeGearMenu(gear); st.userOverride = true; st.decided = true; return; }
        var gear2 = activeGearEl();
        if (!gear2) return;
        var labels2 = gearLabels(gear2);
        var best2 = pickHighestGear(labels2);
        var curGt2 = guessGearTypeFromText(gearSelectedLabel(gear2));
        if (best2 === null) {
          closeGearMenu(gear2);
          st.decided = true;
          log("自动画质：当前视频播放器只提供「智能」，保持智能");
          return;
        }
        if (curGt2 === best2) {
          closeGearMenu(gear2);
          st.selected = best2; st.decided = true;
          log("自动画质：当前视频已是最高可用 " + getQualityDefinition(best2).gearName);
          return;
        }
        var ok = clickGearItem(gear2, best2);
        closeGearMenu(gear2);
        if (ok) {
          st.selected = best2; st.decided = true; st.fallback = false; st.stallSince = 0; st.stallLast = -1;
          var d2 = getQualityDefinition(best2);
          log("自动画质：当前视频最高可用 " + (d2 ? d2.gearName : best2) + "，已切换");
        }
      } catch (e) {}
    }, AUTO_MENU_WAIT);
  }

  /** 自动档选了 4K/2K 后若持续卡加载 ≥7 秒，点回低一档（优先 1080P）
   *  broken=true 表示播放器因加载失败自行暂停（readyState=0 / 报错），也算卡加载；用户手动暂停不算 */
  function autoGearStallCheck(v, broken) {
    var st = autoQualityState;
    if (st.fallback || (st.selected !== -2 && st.selected !== -1)) return; // 只对 4K(-2)/2K(-1) 做卡顿降级
    var cur = Number(v.currentTime) || 0;
    var healthy = !broken && v.readyState >= 3 && v.videoWidth > 0 && cur > st.stallLast + 0.05;
    var now = Date.now();
    if (healthy) { st.stallSince = 0; st.stallLast = cur; return; }
    if (!st.stallSince) { st.stallSince = now; st.stallLast = cur; return; }
    var stalledMs = now - st.stallSince;
    if (stalledMs < QUALITY_STALL_MS) return;
    var gear = activeGearEl();
    if (!gear) return;
    var labels = gearLabels(gear);
    if (pickHighestGear(labels) === null) { openGearMenu(gear); return; } // 菜单项没渲染出来，等下一秒再试
    var fb = pickFallbackGear(labels, st.selected);
    if (fb === null) { st.stallSince = 0; return; }
    if (clickGearItem(gear, fb)) {
      st.selected = fb; st.fallback = true; st.stallSince = 0; st.stallLast = -1;
      var fdef = getQualityDefinition(fb);
      log("自动画质：高画质加载卡住 " + Math.round(stalledMs / 1000) + " 秒，已自动降到 " + (fdef ? fdef.gearName : fb));
    }
  }

  /** 每秒检查：当前视频变了就重新按菜单最高可用档切一次；已切好则只做卡顿监测 */
  function autoQualityTick() {
    try {
      if (!isQualityAutoEnabled()) {
        if (autoQualityState.key !== null) resetAutoQualityState();
        return;
      }
      if (doc.hidden) return;
      var v = activeVideoEl();
      if (!v) return;
      var key = activeVideoKey(v);
      if (!key) return;
      // 用户主页等网格页悬停预览用 blob: 视频（无 data-e2e-vid），不参与自动画质，避免无意义的读菜单/切档和日志刷屏
      if (key.indexOf("blob:") === 0) {
        if (autoQualityState.key !== null) resetAutoQualityState();
        return;
      }
      var st = autoQualityState;
      if (st.key !== key) {
        resetAutoQualityState();
        st = autoQualityState;
        st.key = key;
        st.seenAt = Date.now();
        log("自动画质：当前视频 " + key);
      }
      if (st.decided) {
        if (v.ended) { st.stallSince = 0; st.stallLast = -1; return; }
        if (!v.paused) { autoGearStallCheck(v, false); return; }
        // 播放器自己因加载失败暂停（readyState=0 或报错）→ 同样按卡加载计时；用户手动暂停不计
        if (v.readyState === 0 || v.error) { autoGearStallCheck(v, true); return; }
        st.stallSince = 0; st.stallLast = -1;
        return;
      }
      if (v.paused || v.ended) return;
      if (st.userOverride || st.busy) return;
      // 稳定后再切：避开用户连续切视频/转场瞬间点画质菜单导致的播放器竞态（切换无响应/像没准备好）
      var nowTick = Date.now();
      if (!st.seenAt) st.seenAt = nowTick;
      if (nowTick - st.seenAt < AUTO_SETTLE_MS) return;
      if (lastUserNavAt && nowTick - lastUserNavAt < NAV_IDLE_MS) return;
      if (nowTick - st.seenAt > AUTO_MENU_TIMEOUT_MS) {
        st.decided = true;
        st.unavailable = true;
        log("自动画质：超时未检测到画质菜单，保持播放器默认（" + key + "）");
        return;
      }
      var gear = activeGearEl();
      if (!gear) return;
      autoApplyBestGear(gear, key);
    } catch (e) {}
  }

  /** 从画质菜单文本推断 gearType */
  function guessGearTypeFromText(text) {
    if (typeof text !== "string") return null;
    var t = text.replace(/\s+/g, "").toUpperCase();
    if (t.indexOf("4K") !== -1) return -2;
    if (t.indexOf("2K") !== -1) return -1;
    if (t.indexOf("1080") !== -1) return 1;
    if (t.indexOf("720") !== -1) return 2;
    if (t.indexOf("540") !== -1) return 3;
    if (t.indexOf("极速") !== -1) return 4;
    if (t.indexOf("智能") !== -1 || t.indexOf("自动") !== -1 || t.indexOf("默认") !== -1) return 0;
    return null;
  }

  /** 用户亲自点了播放器画质菜单里的选项：本视频尊重手动选择，不再自动覆盖 */
  function installAutoOverrideWatcher() {
    win.addEventListener("click", function (e) {
      var t = e.target;
      if (!t || !t.closest || t.closest("#dy-rf-mask")) return;
      if (!autoClickSelf && t.closest(".virtual .item") && t.closest(".gear") && autoQualityState.key !== null) {
        autoQualityState.userOverride = true;
        autoQualityState.decided = true;
        log("自动画质：检测到手动选择画质，本视频不再自动切换");
      }
    }, true);
  }

  /** 记录用户最近一次切换/操作视频的时间：自动画质在用户刚操作后先等一等，避免和转场抢播放器 */
  function installUserNavWatcher() {
    function markNav() { lastUserNavAt = Date.now(); }
    try {
      win.addEventListener("wheel", markNav, { capture: true, passive: true });
      win.addEventListener("keydown", function (e) {
        var k = e && e.key;
        if (k === "ArrowDown" || k === "ArrowUp" || k === "PageDown" || k === "PageUp" || k === " ") markNav();
      }, true);
      win.addEventListener("click", function (e) {
        var t = e && e.target;
        if (!t || !t.closest) return;
        if (t.closest("#dy-rf-mask")) return;
        if (t.closest('[data-e2e="feed-active-video"], .xgplayer, [data-e2e-vid]')) markNav();
      }, true);
    } catch (e) {}
  }

  function initQuality() {
    installAutoOverrideWatcher();
    installUserNavWatcher();
  }

  /* =======================================================================
   * 2. 功能 B：自定义视频过滤器 —— 字段解析
   * ===================================================================== */

  function toJSON(str) {
    if (typeof str === "object") return str;
    try { return JSON.parse(str); } catch (e) { return {}; }
  }
  /** 严格解析对象/JSON 字符串：非法 JSON 或空串返回 null（不返回 {} 空壳） */
  function parseJSONObject(str) {
    if (typeof str === "string") {
      try { var v = JSON.parse(str); return isObj(v) ? v : null; } catch (e) { return null; }
    }
    return isObj(str) ? str : null;
  }
  function isObj(v) { return typeof v === "object" && v !== null; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return v === undefined || v === null ? "" : String(v); }

  /** 规则可用属性名（与官方模板 / ScriptCat 文档一致，含别名字段） */
  var ATTRIBUTE_KEYS = [
    "awemeId", "nickname", "uid", "desc", "originDesc", "createTime", "width", "height",
    "textExtra", "videoTag", "videoTagId", "suggestWord",
    "musicAlbum", "musicAuthor", "musicDuration", "musicTitle", "musicUrl", "musicBackUrlList",
    "authorAccountCertInfo", "authorCustomVerify", "authorEnterpriseVerifyReason", "riskInfoContent",
    "seriesName", "seriesInfoName", "seriesContentTypes", "seriesInfoContentTypes",
    "mixInfoName", "mixInfoDesc", "collectCount", "commentCount", "diggCount", "shareCount",
    "duration", "liveStreamRoomId", "liveStreamRoomTitle", "liveStreamNickName",
    "liveStreamRoomUserCount", "liveStreamRoomDynamicSpliceLabel", "productId", "productTitle",
    "videoBitRateList", "pictureList",
    "isFollow", "isLive", "isAds", "isSeriesInfo", "isMixInfo", "isPicture", "isProduct", "isAigc"
  ];

  var SCOPE_KEYS = [
    "all", "xhr-tab", "xhr-userHome", "xhr-mix", "xhr-related", "xhr-follow",
    "xhr-familiar", "xhr-module", "xhr-search", "xhr-video", "xhr-channel"
  ];

  function templateInfo() {
    return {
      isFollow: false, isLive: false, isAds: false, isSeriesInfo: false, isMixInfo: false,
      isPicture: false, isProduct: false, isAigc: false,
      awemeId: undefined, nickname: undefined, createTime: undefined, uid: undefined,
      desc: undefined, originDesc: undefined, width: 0, height: 0,
      textExtra: [], videoTag: [], videoTagId: [], suggestWord: [],
      musicAlbum: undefined, musicAuthor: undefined, musicDuration: undefined,
      musicTitle: undefined, musicUrl: undefined, musicBackUrlList: [],
      authorAccountCertInfo: "", authorCustomVerify: "", authorEnterpriseVerifyReason: "",
      riskInfoContent: undefined,
      seriesName: undefined, seriesInfoName: undefined,
      seriesContentTypes: [], seriesInfoContentTypes: [],
      mixInfoName: undefined, mixInfoDesc: undefined,
      collectCount: 0, commentCount: 0, diggCount: undefined, shareCount: 0, duration: undefined,
      liveStreamRoomId: undefined, liveStreamRoomTitle: undefined, liveStreamNickName: undefined,
      liveStreamRoomUserCount: undefined, liveStreamRoomDynamicSpliceLabel: undefined,
      productId: undefined, productTitle: undefined,
      videoBitRateList: [], pictureList: []
    };
  }

  /**
   * 解析接口返回的单个 aweme -> 规则可匹配的字典。
   * 字段映射按官方 parseAwemeInfoDictData(network) 实现，并补充抖音新版接口的字段判定
   * （广告 / 带货 / 直播 / AIGC），使 isAds/isProduct/isLive/isAigc 规则真正命中。
   */
  function detectAds(aweme) {
    if (!isObj(aweme)) return false;
    // protobuf 实测 is_ad = f.v != 0，web JSON 里可能是数值 1 / 字符串 "1"
    if (aweme.is_ads === true || aweme.is_ads === 1 || aweme.is_ads === "1" ||
        aweme.is_ad === true || aweme.is_ad === 1 || aweme.is_ad === "1") return true;
    var rawAd = aweme.raw_ad_data;
    if (rawAd !== undefined && rawAd !== null) {
      // 实测 "0" / "{}" / "[]" 是「无广告」空标记，不是广告
      if (typeof rawAd === "string") {
        var s = rawAd.trim();
        if (s !== "" && s !== "0" && s !== "null" && s !== "{}" && s !== "[]") return true;
      } else if (isObj(rawAd)) {
        if (Object.keys(rawAd).length > 0) return true;
      } else if (rawAd !== 0 && rawAd !== false) {
        return true;
      }
    }
    if (isObj(aweme.ad_info) && (aweme.ad_info.is_ad === true || aweme.ad_info.is_ad === 1 ||
        aweme.ad_info.ad_id || aweme.ad_info.creative_id ||
        (aweme.ad_info.type && Number(aweme.ad_info.type) !== 0))) return true;
    var webRaw = typeof aweme.web_raw_data === "string" ? parseJSONObject(aweme.web_raw_data) : aweme.web_raw_data;
    if (isObj(webRaw)) {
      var brandAd = typeof webRaw.brand_ad === "string" ? parseJSONObject(webRaw.brand_ad) : webRaw.brand_ad;
      if (isObj(brandAd) && (brandAd.is_ad === true || brandAd.is_ad === 1)) return true;
      if (webRaw.is_ad === true || webRaw.is_ad === 1) return true;
    }
    var rawData = typeof aweme.rawdata === "string" ? parseJSONObject(aweme.rawdata) : aweme.rawdata;
    if (isObj(rawData) && (rawData.is_ad === true || rawData.is_ad === 1) && !isObj(aweme.cell_room)) return true;
    return false;
  }

  /** 从单个声明/风险字段里取文本（兼容字符串、对象、数组） */
  function declarationTextOf(v) {
    if (typeof v === "string") return v;
    if (Array.isArray(v)) {
      var s = "";
      for (var i = 0; i < v.length; i++) {
        var t = declarationTextOf(v[i]);
        if (t) s += (s ? " " : "") + t;
      }
      return s;
    }
    if (!isObj(v)) return "";
    var keys = ["content", "text", "title", "label", "desc", "tips", "risk_content", "declaration", "name"];
    var parts = [];
    for (var k = 0; k < keys.length; k++) {
      var t2 = declarationTextOf(v[keys[k]]);
      if (t2) parts.push(t2);
    }
    return parts.join(" ");
  }

  /** 取 risk_infos 及作者声明相关字段里的声明文本（兼容 content 为字符串/对象/数组） */
  function riskInfoContentOf(aweme) {
    if (!isObj(aweme)) return "";
    var keys = ["risk_infos", "risk_info", "declaration_info", "ai_generation_info", "author_artificial_label", "aweme_label", "aigc_info"];
    var parts = [];
    for (var i = 0; i < keys.length; i++) {
      var t = declarationTextOf(aweme[keys[i]]);
      if (t) parts.push(t);
    }
    return parts.join(" ");
  }

  /** 是否为「内容由 AI 生成」类声明/提示文本（只用于声明字段，避免误伤普通视频） */
  function isAigcDeclarationText(text) {
    if (typeof text !== "string" || !text) return false;
    return /内容(?:由|为)\s*AI\s*(?:技术)?\s*(?:生成|制作|合成)|由\s*AI\s*(?:技术)?\s*(?:生成|制作|合成)|AI\s*(?:生成|制作|合成)(?:的)?(?:内容|视频|作品|技术)|含\s*AI\s*生成|疑似使用\s*了?\s*AI|人工智能(?:生成|合成)|AIGC/i.test(text);
  }

  /** 下载受限信息：新版接口把「作品含AI生成内容」写在 video_control.download_info.fail_info 里 */
  function aigcFailInfoOf(aweme) {
    if (!isObj(aweme)) return null;
    var vc = aweme.video_control;
    if (isObj(vc) && isObj(vc.download_info) && isObj(vc.download_info.fail_info)) return vc.download_info.fail_info;
    if (isObj(aweme.download_info) && isObj(aweme.download_info.fail_info)) return aweme.download_info.fail_info;
    var v = aweme.video;
    if (isObj(v) && isObj(v.download_info) && isObj(v.download_info.fail_info)) return v.download_info.fail_info;
    return null;
  }

  function detectAigc(aweme) {
    if (!isObj(aweme)) return false;
    if (aweme.is_aigc_media === true || aweme.is_aigc_media === 1 || aweme.is_aigc_media === "1") return true;
    if (aweme.is_aigc === true || aweme.is_aigc === 1 || aweme.is_aigc === "1") return true;
    if (aweme.author_artificial_label === true || aweme.author_artificial_label === 1 || aweme.author_artificial_label === "1") return true;
    if (aweme.aigc_clip === true || aweme.is_aigc_clip === true) return true;
    // aigc_info:{type:0} 等空壳不算 AIGC，只认明确标记
    var ai = aweme.aigc_info;
    if (isObj(ai)) {
      if (Number(ai.type) > 0 || ai.is_aigc === true || ai.is_aigc === 1 || ai.is_aigc === "1") return true;
      var aiKeys = ["label", "label_text", "title", "content", "declaration", "reason", "sub_type", "tag"];
      for (var ak = 0; ak < aiKeys.length; ak++) {
        var av = ai[aiKeys[ak]];
        if (Number(av) > 0) return true;
        if (typeof av === "string" && av.trim() !== "" && av.trim() !== "0" &&
            (aiKeys[ak] === "reason" || isAigcDeclarationText(av))) return true;
      }
    }
    if (aweme.aigc_type && Number(aweme.aigc_type) > 0) return true;
    var v = aweme.video;
    if (isObj(v) && (v.is_aigc === true || Number(v.aigc_type) > 0 || v.aigc_clip === true)) return true;
    // 作者声明「内容由 AI 生成」（risk_infos.content / declaration_info 等声明字段）
    if (isAigcDeclarationText(riskInfoContentOf(aweme))) return true;
    // 下载受限提示：reason=aigc_forbidden 或 msg「作品含AI生成内容暂不可下载」
    var fi = aigcFailInfoOf(aweme);
    if (fi) {
      if (String(fi.reason || "") === "aigc_forbidden") return true;
      if (isAigcDeclarationText(String(fi.msg || ""))) return true;
    }
    return false;
  }

  /** 对象/数组里是否存在非空值（抖音很多字段恒为空壳对象，如 commerce_info 全为 null） */
  function hasMeaningfulValue(v) {
    if (v === null || v === undefined || v === false || v === "") return false;
    if (Array.isArray(v)) {
      for (var i = 0; i < v.length; i++) { if (hasMeaningfulValue(v[i])) return true; }
      return false;
    }
    if (isObj(v)) {
      for (var k in v) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
        if (hasMeaningfulValue(v[k])) return true;
      }
      return false;
    }
    return true;
  }

  /** 锚点是否为商品/电商锚点（type=2 实测是 POI 门店，商品卡为 3/33） */
  function anchorHasProduct(anchor) {
    if (anchor.product_id || anchor.promotion_id || anchor.product_id_str || anchor.shop_id) return true;
    var type = Number(anchor.type !== undefined ? anchor.type : anchor.anchor_type);
    if (type === 3 || type === 33) return true;
    var extra = anchor.extra;
    if (typeof extra === "string") { try { extra = JSON.parse(extra); } catch (e) {} }
    var ex = typeof extra === "string" ? extra : JSON.stringify(extra || "");
    if (/"(poi_id|poi_name|game_id)"/.test(ex)) return false;
    return /"(product_id|product_info|promotion_id|shop_id|mall_id|commerce_info|ec_product|ec_[^"]+)"/.test(ex);
  }

  /** 挂车/商品/商单：以白名单结构化字段判定，避免 POI 与普通 commerce_info 空壳误杀 */
  function detectProduct(aweme, product) {
    if (!isObj(aweme)) return false;
    if (isObj(product) && (product.product_id || product.id || product.title)) return true;
    var ci = aweme.commerce_info;
    if (isObj(ci)) {
      if (ci.is_ad === true || ci.is_ad === 1 || ci.is_ad === "1" || ci.has_goods === 1 ||
          Number(ci.head_image_num) > 0 || Number(ci.ad_source) > 0 || Number(ci.ad_auction_type) > 0) return true;
      var ciKeys = ["product_info", "promotion_info", "ecom_info", "commodity_info", "shop_info", "products_info", "simple_promotions"];
      for (var c = 0; c < ciKeys.length; c++) { if (hasMeaningfulValue(ci[ciKeys[c]])) return true; }
    }
    if (hasMeaningfulValue(aweme.promotions)) return true;
    if (hasMeaningfulValue(aweme.cart_info)) return true;
    if (hasMeaningfulValue(aweme.products_info) || hasMeaningfulValue(aweme.shop_info) ||
        hasMeaningfulValue(aweme.ecom_info) || hasMeaningfulValue(aweme.commodity_info)) return true;
    var sp = typeof aweme.simple_promotions === "string" ? parseJSONObject(aweme.simple_promotions) : aweme.simple_promotions;
    if (hasMeaningfulValue(sp)) return true;
    // 星图/商单标记
    if (aweme.is_star_atlas === 1 || aweme.is_star_atlas === true || aweme.is_star_atlas === "1" ||
        hasMeaningfulValue(aweme.star_atlas_info)) return true;
    var anchor = aweme.anchor_info;
    if (isObj(anchor) && anchorHasProduct(anchor)) return true;
    var anchors = aweme.anchors;
    if (Array.isArray(anchors)) {
      for (var i = 0; i < anchors.length; i++) {
        if (isObj(anchors[i]) && anchorHasProduct(anchors[i])) return true;
      }
    }
    return false;
  }

  function parseAwemeInfo(aweme) {
    var d = templateInfo();
    if (!isObj(aweme)) return d;
    // 供自定义函数使用：data.awemeInfo 拿到接口原始结构（不可枚举，避免被规则属性误匹配）
    Object.defineProperty(d, "__rawAweme", { value: aweme, enumerable: false, configurable: true, writable: true });

    var author = aweme.author || {};
    var statistics = aweme.statistics || {};
    var video = aweme.video || {};
    var music = aweme.music || {};

    d.nickname = str(author.nickname);
    d.uid = str(author.uid);
    d.desc = str(aweme.desc);
    d.originDesc = d.desc.replace(/#[^\s#]+/g, " ").replace(/\s+/g, " ").trim();
    d.width = typeof video.width === "number" ? video.width : 0;
    d.height = typeof video.height === "number" ? video.height : 0;
    d.musicAlbum = music.album;
    d.musicAuthor = music.author;
    d.musicDuration = music.duration === undefined ? 0 : music.duration;
    d.musicTitle = music.title;
    d.collectCount = Number(statistics.collect_count) || 0;
    d.commentCount = Number(statistics.comment_count) || 0;
    d.diggCount = typeof statistics.digg_count === "number" && isFinite(statistics.digg_count) ? statistics.digg_count : undefined;
    d.shareCount = Number(statistics.share_count) || 0;
    // 接口偶发字符串时长或顶层 duration 兜底，统一归一化为毫秒数值；NaN / 缺字段留 undefined 不参与比较
    var durRaw = video.duration !== undefined && video.duration !== null ? video.duration : aweme.duration;
    var durNum = Number(durRaw);
    d.duration = durRaw !== undefined && durRaw !== null && durRaw !== "" && isFinite(durNum) ? durNum : undefined;
    d.awemeId = aweme.aweme_id;
    d.authorCustomVerify = author.custom_verify || "";
    d.authorEnterpriseVerifyReason = author.enterprise_verify_reason || "";
    d.authorAccountCertInfo = author.account_cert_info || "";
    d.isPicture = aweme.aweme_type === 68;
    d.isAigc = detectAigc(aweme);
    d.isFollow = Boolean(author.follow_status);

    if (typeof aweme.create_time === "number") {
      d.createTime = aweme.create_time;
      if (d.createTime > 0 && d.createTime < 1000000000000) d.createTime *= 1000;
    }

    d.isAds = detectAds(aweme);

    // 直播间卡片：cell_room 结构（有效 JSON 对象/JSON 字符串，含驼峰 cellRoom/cell_room_info），
    // 或 aweme_type=101 / live_reason / is_live / rid+live_status / room_id / author 直播字段
    var liveRaw = null;
    var cellRoom = aweme.cell_room !== undefined ? aweme.cell_room : (aweme.cellRoom !== undefined ? aweme.cellRoom : aweme.cell_room_info);
    cellRoom = parseJSONObject(cellRoom);
    if (cellRoom && hasMeaningfulValue(cellRoom)) {
      d.isLive = true;
      var rawInCell = typeof cellRoom.rawdata === "string" ? parseJSONObject(cellRoom.rawdata)
        : (isObj(cellRoom.rawdata) && hasMeaningfulValue(cellRoom.rawdata) ? cellRoom.rawdata : null);
      liveRaw = rawInCell || cellRoom;
    } else if (Number(aweme.aweme_type) === 101 || aweme.live_reason || aweme.is_live === true || aweme.is_live === 1 || aweme.is_live === "1" ||
        (aweme.rid && aweme.live_status !== undefined) || aweme.room_id || author.room_id ||
        hasMeaningfulValue(aweme.live_info) || hasMeaningfulValue(aweme.live_room) || hasMeaningfulValue(aweme.webcast_room) ||
        hasMeaningfulValue(aweme.room_info) || hasMeaningfulValue(aweme.live_sort_info) ||
        hasMeaningfulValue(author.room_data) || hasMeaningfulValue(author.roomData)) {
      d.isLive = true;
      liveRaw = typeof aweme.rawdata === "string" ? parseJSONObject(aweme.rawdata) : (isObj(aweme.rawdata) ? aweme.rawdata : null);
      if (!liveRaw) {
        var nested = [aweme.cell_room_info, aweme.live_info, aweme.live_room, aweme.webcast_room, author.room_data, author.roomData];
        for (var ni = 0; ni < nested.length; ni++) {
          var nv = typeof nested[ni] === "string" ? parseJSONObject(nested[ni]) : nested[ni];
          if (nv && hasMeaningfulValue(nv)) { liveRaw = nv; break; }
        }
      }
    }
    if (d.isLive && isObj(liveRaw)) {
      var owner = liveRaw.owner || {};
      d.liveStreamRoomId = typeof owner.web_rid === "string" ? owner.web_rid : (liveRaw.room_id !== undefined ? String(liveRaw.room_id) : undefined);
      d.liveStreamRoomTitle = typeof liveRaw.title === "string" ? liveRaw.title : undefined;
      d.liveStreamNickName = typeof owner.nickname === "string" ? owner.nickname : undefined;
      d.liveStreamRoomUserCount = typeof liveRaw.user_count === "number" ? liveRaw.user_count : undefined;
      var splice = liveRaw.dynamic_label && liveRaw.dynamic_label.splice_label;
      d.liveStreamRoomDynamicSpliceLabel = splice && typeof splice.text === "string" ? splice.text : undefined;
    }

    // 话题
    arr(aweme.text_extra).forEach(function (it) {
      if (it && typeof it.hashtag_name === "string" && it.hashtag_name.trim() !== "") d.textExtra.push(it.hashtag_name);
    });
    // 视频标签
    arr(aweme.video_tag).forEach(function (it) {
      if (!it) return;
      if (typeof it.tag_name === "string" && it.tag_name.trim() !== "") d.videoTag.push(it.tag_name);
      if (typeof it.tag_id === "number" || typeof it.tag_id === "string") {
        var id = String(it.tag_id);
        if (id.trim() !== "" && id !== "0") d.videoTagId.push(id);
      }
    });
    // 建议词
    var suggest = aweme.suggest_words && aweme.suggest_words.suggest_words;
    arr(suggest).forEach(function (it) {
      arr(it && it.words).forEach(function (w) {
        if (w && typeof w.word === "string") d.suggestWord.push(w.word);
      });
    });

    // 音乐地址
    var playUrl = music.play_url || {};
    if (Array.isArray(playUrl.url_list) && playUrl.url_list.length) d.musicUrl = playUrl.url_list[0];
    d.musicBackUrlList = arr(playUrl.url_list).slice(1).filter(function (u) { return typeof u === "string"; });

    // 风险提示 / 作者声明
    var riskContent = riskInfoContentOf(aweme);
    d.riskInfoContent = riskContent && riskContent.trim() !== "" ? riskContent : undefined;

    // 短剧 / 系列信息
    var series = aweme.series_info;
    if (isObj(series)) {
      if (typeof series.series_name === "string") d.seriesName = d.seriesInfoName = series.series_name;
      var types = series.series_content_types;
      if (Array.isArray(types)) {
        types.forEach(function (it) { if (it && it.name) { d.seriesContentTypes.push(it.name); d.seriesInfoContentTypes.push(it.name); } });
      }
      if (d.seriesName !== undefined && types !== undefined) d.isSeriesInfo = true;
    }
    // 合集 / 混合信息
    var mix = aweme.mix_info;
    if (isObj(mix)) {
      d.mixInfoName = mix.mix_name;
      d.mixInfoDesc = mix.desc;
      d.isMixInfo = true;
    }

    // 码率列表
    var bitRateList = video.bit_rate;
    if (Array.isArray(bitRateList)) {
      d.videoBitRateList = bitRateList.map(function (item) {
        item = item || {};
        var pa = item.play_addr || {};
        var urlList = arr(pa.url_list).filter(function (u) { return typeof u === "string"; });
        var url = urlList[0] || "";
        if (url.indexOf("http:") === 0) url = url.slice(5);
        return {
          cover: (video.cover && arr(video.cover.url_list)[0]) || "",
          bitRate: item.bit_rate,
          dataSize: pa.data_size || 0,
          format: item.format,
          isH265: item.is_h265,
          fps: item.FPS,
          gearName: item.gear_name,
          qualityType: item.quality_type,
          width: pa.width,
          height: pa.height,
          url: url,
          backUrl: urlList.slice(1)
        };
      });
    }

    // 图文
    if (d.isPicture) {
      d.duration = undefined;
      d.pictureList = arr(aweme.images).map(function (it) {
        it = it || {};
        var list = Array.isArray(it.url_list) && it.url_list.length ? it.url_list : it.download_url_list || [];
        return { width: it.width, height: it.height, url: list[0], videoBitRateList: [] };
      });
    }

    // 商品 / 付费内容 / 带货
    var product = aweme.product_info || aweme.product || {};
    if (isObj(product)) {
      if (product.product_id || product.id) { d.productId = String(product.product_id || product.id); }
      if (product.title) d.productTitle = product.title;
    }
    d.isProduct = detectProduct(aweme, product);

    return d;
  }

  /* =======================================================================
   * 3. 功能 B：规则匹配（语义与官方 checkFilterWithRule 一致，兼容上游规则 JSON）
   * ===================================================================== */

  var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  var functionCacheSync = new Map();
  var functionCacheAsync = new Map();

  /** 自定义函数上下文：兼容官方示例里的 this.log / this.utils / this.httpx */
  var FN_CONTEXT = {
    log: { info: log, success: log, error: warn, warn: warn },
    utils: {
      toJSON: toJSON,
      isNull: function (v) { return v === null || v === undefined; },
      isNotNull: function (v) { return v !== null && v !== undefined; }
    },
    httpx: {
      get: function (url) {
        return win.fetch(url).then(function (r) { return r.json().then(function (j) { return { data: j }; }); });
      },
      post: function (url, opt) {
        opt = opt || {};
        return win.fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opt.data || {}) })
          .then(function (r) { return r.json().then(function (j) { return { data: j }; }); });
      }
    },
    Qmsg: { info: log, success: log, warning: warn, error: warn },
    pops: {},
    DOMUtils: {},
    window: win,
    unsafeWindow: win
  };

  /** 判断 ruleValue 是否为函数表达式（function(...){} / async function / 箭头函数） */
  function looksLikeFunctionExpression(s) {
    return /^(async\s+)?function\b/.test(s) ||
      /^\(?\s*(async\s+)?(?:[\w$]+(?:\s*,\s*[\w$]+)*)?\s*\)?\s*=>/.test(s);
  }

  /**
   * 把 ruleValue 编译成函数。兼容三种写法：
   *   1) 函数体：return /xx/.test(data.transformAwemeInfo.desc);
   *   2) 函数表达式：function (data) { return true; }
   *   3) 箭头函数：(data) => true
   */
  function sourceToFunction(src, asyncMode) {
    var s = String(src === undefined || src === null ? "" : src).trim();
    if (!s) return null;
    var Ctor = asyncMode ? AsyncFunction : Function;
    if (looksLikeFunctionExpression(s)) {
      try {
        var f = Function("return (" + s + ");")(); // 表达式本身可能是 async function，不能用 AsyncFunction 包一层（会返回 Promise）
        if (typeof f === "function") return f;
      } catch (e) {}
    }
    try { return new Ctor("data", '"use strict";\n' + s); } catch (e) { return null; }
  }

  /**
   * 编译并缓存自定义函数。
   * asyncMode=true 使用 AsyncFunction（对应官方 createFunction(..., true)），支持函数体里的 await；
   * asyncMode=false 使用普通 Function，供 XHR 同步路径使用。
   */
  function getCompiledFunction(body, asyncMode) {
    var cache = asyncMode ? functionCacheAsync : functionCacheSync;
    if (cache.has(body)) return cache.get(body);
    var fn = sourceToFunction(body, asyncMode === true);
    if (!fn && asyncMode !== true && sourceToFunction(body, true)) {
      // 同步编译失败但异步能编译 → 多半含 await，XHR 同步路径忽略，不刷警告
      fn = null;
    } else if (!fn && asyncMode === true) {
      warn("自定义函数编译失败", body);
    }
    cache.set(body, fn);
    return fn;
  }

  /**
   * 生成自定义函数的 data 参数。
   * transformAwemeInfo 既可当函数调用（data.transformAwemeInfo()，返回解析后的字典），
   * 也可当对象取属性（data.transformAwemeInfo.desc），兼容两种上游写法。
   */
  function makeFunctionContext(option, info) {
    var raw = info && info.__rawAweme ? info.__rawAweme : info;
    var tf = function () { return info; };
    if (info) {
      for (var k in info) {
        if (Object.prototype.hasOwnProperty.call(info, k)) tf[k] = info[k];
      }
      tf.__rawAweme = raw;
    }
    return {
      ruleKey: option ? option.ruleName : undefined,
      transformAwemeInfo: tf,
      awemeInfo: raw
    };
  }

  /** 正则匹配：官方为 String.prototype.match(字符串)，字符串会隐式转正则；ignoreCase 由规则 data.ignoreCase 开启 */
  var regexCache = new Map();
  function testMatch(value, pattern, ignoreCase) {
    if (pattern instanceof RegExp) return pattern.test(value);
    if (typeof pattern !== "string") return false;
    var flags = ignoreCase === true ? "i" : "";
    var key = flags + "\u0000" + pattern;
    var re = regexCache.get(key);
    if (re === undefined) {
      try { re = new RegExp(pattern, flags); } catch (e) { re = null; }
      regexCache.set(key, re);
    }
    if (re === null) return ignoreCase === true ? value.toLowerCase().indexOf(pattern.toLowerCase()) !== -1 : value.indexOf(pattern) !== -1;
    return re.test(value);
  }

  /** 数值比较：官方支持 >= > = <= < !=，取规则值里第一个数字（支持负数/小数） */
  function compareNumber(value, ruleValue) {
    if (typeof ruleValue !== "string") return false;
    var r = ruleValue.trim();
    var m = r.match(/(-?\d+(?:\.\d+)?)/);
    if (!m) return false;
    var n = Number(m[1]);
    if (r.indexOf(">=") === 0) return value >= n;
    if (r.indexOf("<=") === 0) return value <= n;
    if (r.indexOf("!=") === 0) return value !== n;
    if (r.indexOf("<") === 0) return value < n;
    if (r.indexOf(">") === 0) return value > n;
    if (r.indexOf("=") === 0) return value === n;
    return false;
  }

  /**
   * 单条属性匹配。
   * asyncMode=false：返回 boolean（XHR 同步路径）。
   * asyncMode=true ：返回 Promise<boolean>（fetch 路径，自定义函数支持 await）。
   */
  function matchOne(value, option, info, asyncMode) {
    if (!option) return false;
    if (option.ruleValue === undefined || option.ruleValue === null) return false;

    if (option.isFunctionHandler) {
      var fn = getCompiledFunction(String(option.ruleValue), asyncMode === true);
      if (!fn) return false;
      try {
        var result = fn.call(FN_CONTEXT, makeFunctionContext(option, info));
        if (asyncMode === true) return Promise.resolve(result).then(function (v) { return v === true; });
        if (result && typeof result.then === "function") return false; // 同步路径忽略异步规则
        return result === true;
      } catch (e) {
        warn("自定义函数执行出错", e);
        return false;
      }
    }

    if (value === undefined || value === null) return false;
    var rv = option.ruleValue;
    var ic = option.ignoreCase === true;
    // 数值型比较规则：接口偶发字符串时长/点赞数，先归一化再比较（仅当比较符显式给出时，避免影响普通文本正则）
    if (typeof value === "string" && typeof rv === "string" &&
        /^\s*-?\d+(?:\.\d+)?\s*$/.test(value) && /^\s*(>=|<=|!=|>|<|=)/.test(rv)) {
      return compareNumber(Number(value), rv);
    }
    if (typeof value === "string") return testMatch(value, rv, ic);
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (typeof value[i] === "string" && testMatch(value[i], rv, ic)) return true;
      }
      return false;
    }
    if (typeof value === "number") return compareNumber(value, rv);
    if (typeof value === "boolean") return String(value) === String(rv).trim();
    return false;
  }

  function scopeMatches(ruleScope, currentScope) {
    var list = Array.isArray(ruleScope) ? ruleScope : [ruleScope];
    if (list.indexOf("all") !== -1) return true;
    return list.indexOf(currentScope) !== -1;
  }

  function namesOf(option) {
    return Array.isArray(option.ruleName) ? option.ruleName : [option.ruleName];
  }

  /** 单个匹配条件：函数规则不要求 info 存在同名属性；普通规则逐个属性尝试 */
  function optionHitSync(option, info) {
    if (!option) return false;
    if (option.isFunctionHandler === true) return matchOne(undefined, option, info, false) === true;
    var names = namesOf(option);
    for (var i = 0; i < names.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(info, names[i])) continue;
      if (matchOne(info[names[i]], option, info, false) === true) return true;
    }
    return false;
  }

  async function optionHitAsync(option, info) {
    if (!option) return false;
    if (option.isFunctionHandler === true) {
      return (await Promise.resolve(matchOne(undefined, option, info, true))) === true;
    }
    var names = namesOf(option);
    for (var i = 0; i < names.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(info, names[i])) continue;
      if (matchOne(info[names[i]], option, info, false) === true) return true;
    }
    return false;
  }

  /** 同步版规则检查（用于 XHR 路径）；传入 allHits 数组时收集全部命中规则供复盘，返回值不变（首条命中） */
  function checkRulesSync(rules, info, scope, allHits) {
    var first = null;
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || rule.enable === false) continue;
      var data = rule.data || {};
      if (!scopeMatches(data.scope, scope)) continue;
      if (!optionHitSync(data, info)) continue;
      if (!checkDynamicSync(rule.dynamicData, info)) continue;
      if (!first) first = rule;
      if (allHits) allHits.push(ruleId(rule));
      else return first;
    }
    return first;
  }

  function checkDynamicSync(dynamicData, info) {
    if (!Array.isArray(dynamicData) || dynamicData.length === 0) return true;
    for (var i = 0; i < dynamicData.length; i++) {
      if (!optionHitSync(dynamicData[i], info)) return false; // 多组条件为 AND
    }
    return true;
  }

  /** 异步版规则检查（用于 fetch 路径，支持自定义函数里的 await）；传入 allHits 时收集全部命中供复盘，返回值不变 */
  async function checkRulesAsync(rules, info, scope, allHits) {
    var first = null;
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule || rule.enable === false) continue;
      var data = rule.data || {};
      if (!scopeMatches(data.scope, scope)) continue;
      if (!(await optionHitAsync(data, info))) continue;
      if (!(await checkDynamicAsync(rule.dynamicData, info))) continue;
      if (!first) first = rule;
      if (allHits) allHits.push(ruleId(rule));
      else return first;
    }
    return first;
  }

  async function checkDynamicAsync(dynamicData, info) {
    if (!Array.isArray(dynamicData) || dynamicData.length === 0) return true;
    for (var i = 0; i < dynamicData.length; i++) {
      if (!(await optionHitAsync(dynamicData[i], info))) return false;
    }
    return true;
  }

  var rulesCache = null;
  function getRules() {
    if (rulesCache) return rulesCache;
    var rules = gv(KEY.rules, []);
    if (!Array.isArray(rules)) {
      // 兼容旧版可能的对象字典结构
      rules = Object.keys(rules).map(function (k) { return rules[k]; }).filter(isObj);
    }
    rulesCache = rules;
    return rules;
  }
  function saveRules(rules) {
    rulesCache = Array.isArray(rules) ? rules : null;
    sv(KEY.rules, rules);
    clearNextCache();
  }

  /* --- 规则自动同步：从仓库 main 拉取规则 JSON，按哈希比对后替换本地规则 --- */

  // 远程规则地址：优先 raw.githubusercontent（最新），失败时回退 jsDelivr 镜像；抓取走 GM_xmlhttpRequest（@connect 已声明）
  var RULES_SYNC_URLS = [
    "https://raw.githubusercontent.com/fan2656226514fan/douyin-optimized-lite/main/rules/%E6%8A%96%E9%9F%B3%E4%BC%98%E5%8C%96-%E8%A7%86%E9%A2%91%E8%BF%87%E6%BB%A4%E8%A7%84%E5%88%99.json",
    "https://cdn.jsdelivr.net/gh/fan2656226514fan/douyin-optimized-lite@main/rules/%E6%8A%96%E9%9F%B3%E4%BC%98%E5%8C%96-%E8%A7%86%E9%A2%91%E8%BF%87%E6%BB%A4%E8%A7%84%E5%88%99.json"
  ];
  var RULES_SYNC_INTERVAL = 30 * 60 * 1000; // 自动检查间隔 30 分钟（同一浏览器每 30 分钟最多请求一次）
  var rulesSyncInflight = null;

  /** 字符串哈希（djb2 变体，带长度）用于判断规则是否变化 */
  function hashString(str) {
    var t = String(str || "");
    var h = 5381;
    for (var i = 0; i < t.length; i++) {
      h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    }
    return (h >>> 0).toString(16) + "-" + t.length;
  }

  /** 校验远程规则文本；合法返回规则数组（补全缺失 uuid），非法返回 null */
  function validateRemoteRules(text) {
    try {
      var parsed = JSON.parse(String(text));
      var list = Array.isArray(parsed) ? parsed : [parsed];
      if (!list.length) return null;
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        if (!isObj(r) || !isObj(r.data)) return null;
        var d = r.data;
        if (d.ruleValue === undefined || d.ruleValue === null) return null;
        if (!d.ruleName) return null;
        if (!r.uuid) r.uuid = "rule-remote-" + i;
        if (!d.isFunctionHandler) {
          var rv = String(d.ruleValue);
          if (rv !== "true" && rv !== "false" && !/^[<>=!]/.test(rv)) {
            try { new RegExp(rv); } catch (e) { return null; }
          }
        }
        if (d.scope === undefined) d.scope = ["all"];
        out.push(r);
      }
      return out;
    } catch (e) {
      return null;
    }
  }

  /**
   * 脚本猫 / 油猴优先用 GM_xmlhttpRequest 拉远程规则：
   * 不走页面 CSP（connect-src）且不携带站点 Cookie；请求域名已在 @connect 声明。
   * 旧版环境无 GM_xmlhttpRequest、被拒绝或超时时回退到页面 fetch。
   */
  function fetchRulesTextGM(url) {
    return new Promise(function (resolve) {
      try {
        if (typeof GM_xmlhttpRequest !== "function") return resolve(null);
        var done = false;
        function finish(t) { if (done) return; done = true; resolve(t || null); }
        GM_xmlhttpRequest({
          method: "GET",
          url: url,
          timeout: 15000,
          nocache: true,
          headers: { "Accept": "application/json, text/plain, */*" },
          onload: function (res) {
            if (res && res.status >= 200 && res.status < 300 && typeof res.responseText === "string" && res.responseText) finish(res.responseText);
            else finish(null);
          },
          onerror: function () { finish(null); },
          ontimeout: function () { finish(null); },
          onabort: function () { finish(null); }
        });
      } catch (e) { resolve(null); }
    });
  }

  function fetchRulesTextPage(url) {
    try {
      var f = (win && typeof win.fetch === "function") ? win.fetch : (typeof fetch === "function" ? fetch : null);
      if (!f) return Promise.resolve(null);
      return Promise.resolve(f.call(win, url, { cache: "no-store", credentials: "omit" })).then(function (r) {
        if (!r || r.ok === false) return null;
        return r.text();
      }).catch(function () { return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function fetchRulesText(url) {
    return fetchRulesTextGM(url).then(function (t) {
      return t ? t : fetchRulesTextPage(url);
    });
  }

  function fetchRulesFromAny() {
    var i = 0;
    function next() {
      if (i >= RULES_SYNC_URLS.length) return Promise.resolve(null);
      var url = RULES_SYNC_URLS[i++];
      return fetchRulesText(url).then(function (t) {
        return t ? t : next();
      });
    }
    return next();
  }

  /**
   * 同步规则：拉取远程规则 → 校验 → 合法且与本地不同则替换。
   * manual=false：自动模式（受开关控制、失败静默）；
   * manual=true ：油猴菜单手动触发（总会请求并 toast 结果）。
   */
  function ruleLabelOf(r) {
    var d = r && r.data;
    return (d && Array.isArray(d.ruleName)) ? d.ruleName.join("/") : ((d && d.ruleName) || (r && r.name) || (r && r.uuid) || "未命名");
  }
  function diffRules(local, remote) {
    var lm = {}, rm = {}, added = [], removed = [], changed = [];
    for (var i = 0; i < local.length; i++) lm[String(local[i] && local[i].uuid)] = JSON.stringify(local[i]);
    for (var j = 0; j < remote.length; j++) rm[String(remote[j] && remote[j].uuid)] = JSON.stringify(remote[j]);
    for (var k = 0; k < remote.length; k++) {
      var u = String(remote[k] && remote[k].uuid);
      if (!Object.prototype.hasOwnProperty.call(lm, u)) added.push(ruleLabelOf(remote[k]));
      else if (lm[u] !== rm[u]) changed.push(ruleLabelOf(remote[k]));
    }
    for (var m = 0; m < local.length; m++) {
      var lu = String(local[m] && local[m].uuid);
      if (!Object.prototype.hasOwnProperty.call(rm, lu)) removed.push(ruleLabelOf(local[m]));
    }
    return { added: added, removed: removed, changed: changed };
  }
  /** 用户在设置面板确认后应用待更新的远程规则 */
  function applyPendingRules() {
    try {
      var pending = gv(KEY.pendingRules, null);
      if (!Array.isArray(pending) || !pending.length) return false;
      saveRules(pending);
      sv(KEY.ruleSyncHash, hashString(JSON.stringify(pending)));
      sv(KEY.pendingRules, undefined);
      sv(KEY.ruleSyncTime, Date.now());
      draftRules = pending;
      log("过滤规则：已应用远程更新（" + pending.length + " 条）");
      return true;
    } catch (e) { warn("应用待更新规则失败", e); return false; }
  }
  function ignorePendingRules() {
    sv(KEY.pendingRules, undefined);
    sv(KEY.ruleSyncTime, Date.now());
    log("过滤规则：已忽略本次远程更新");
  }

  function syncRulesNow(manual) {
    if (rulesSyncInflight) return rulesSyncInflight;
    if (!manual && gv(KEY.ruleSyncEnable, true) !== true) return Promise.resolve(null);
    rulesSyncInflight = fetchRulesFromAny().then(function (text) {
      var remote = text ? validateRemoteRules(text) : null;
      if (!remote) {
        sv(KEY.ruleSyncTime, Date.now()); // 失败也记时间，避免每页加载都重试
        if (manual) showToast("规则同步失败：网络不可用或远程规则格式有误");
        else log("规则自动同步：拉取失败，下次再试");
        return null;
      }
      var remoteHash = hashString(JSON.stringify(remote));
      var localRules = getRules();
      var localHash = hashString(JSON.stringify(localRules));
      sv(KEY.ruleSyncTime, Date.now());
      if (remoteHash === localHash) {
        sv(KEY.ruleSyncHash, remoteHash);
        if (manual) showToast("规则已是最新（" + remote.length + " 条）");
        return remote;
      }
      // 首次安装本地无规则时直接应用；已有规则时只暂存并预览差异，绝不静默覆盖本地修改
      if (!localRules.length) {
        saveRules(remote);
        sv(KEY.ruleSyncHash, remoteHash);
        log("规则已自动同步：首次初始化 " + remote.length + " 条");
        try { showToast("过滤规则已同步更新：" + remote.length + " 条（首次初始化）"); } catch (e) {}
        try { if (draftRules !== null) draftRules = remote; if (el("dy-rf-rule-list")) renderRuleList(); } catch (e) {}
        return remote;
      }
      var diff = diffRules(localRules, remote);
      sv(KEY.pendingRules, remote);
      var msg = "过滤规则有更新（本地 " + localRules.length + " → 远程 " + remote.length + " 条）：新增 " + diff.added.length +
        " / 修改 " + diff.changed.length + " / 删除 " + diff.removed.length + "；请在设置面板「过滤器」查看差异并应用";
      log(msg);
      if (manual) showToast(msg);
      try { if (el("dy-rf-mask")) renderFilterTab(); } catch (e) {}
      return null;
    }).catch(function (e) {
      warn("规则同步异常", e);
      return null;
    }).then(function (r) {
      rulesSyncInflight = null;
      return r;
    });
    return rulesSyncInflight;
  }

  /** 页面加载后按间隔自动检查一次规则更新（延迟执行，不阻塞首屏） */
  function scheduleRulesSync() {
    try {
      if (gv(KEY.ruleSyncEnable, true) !== true) return;
      var last = Number(gv(KEY.ruleSyncTime, 0)) || 0;
      if (Date.now() - last < RULES_SYNC_INTERVAL) return;
      setTimeout(function () { syncRulesNow(false); }, 4000);
    } catch (e) {}
  }

  /* =======================================================================
   * 4. 功能 B：接口拦截、响应过滤与响应体改写
   * ===================================================================== */

  /** 返回 {scope, type}；type: 1..4 对应 4 种响应结构；未识别返回 null */
  function classify(urlString) {
    if (typeof urlString !== "string") return null;
    var pathname;
    try {
      pathname = new URL(urlString, win.location.href).pathname;
    } catch (e) {
      return null;
    }
    if (pathname.indexOf("/aweme/v1/web/tab/feed") === 0 ||
        pathname.indexOf("/aweme/v1/web/web/tab/feed") === 0 ||
        pathname.indexOf("/aweme/v1/web/challenge/aweme") === 0) return { scope: "xhr-tab", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/aweme/post") === 0) return { scope: "xhr-userHome", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/mix/aweme") === 0) return { scope: "xhr-mix", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/aweme/related") === 0) return { scope: "xhr-related", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/follow/feed") === 0) return { scope: "xhr-follow", type: 2 };
    if (pathname.indexOf("/aweme/v1/web/familiar/feed") === 0) return { scope: "xhr-familiar", type: 2 };
    if (pathname.indexOf("/aweme/v1/web/module/feed") === 0) return { scope: "xhr-module", type: 3 };
    if (pathname.indexOf("/aweme/v2/web/module/feed") === 0) return { scope: "xhr-module", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/channel/feed") === 0 ||
        pathname.indexOf("/aweme/v1/web/channel/aweme") === 0) return { scope: "xhr-channel", type: 1 };
    if (pathname.indexOf("/aweme/v1/web/general/search/") === 0 ||
        pathname.indexOf("/aweme/v1/web/search/") === 0 ||
        pathname.indexOf("/hot/search/video/list") !== -1) return { scope: "xhr-search", type: 4 };
    return null;
  }

  /** 取响应里的视频列表数组引用（就地修改即可写回）；主形状取不到时按常见键兜底 */
  function getListRef(meta, data) {
    if (!isObj(data)) return null;
    var list = null;
    if (meta.type === 1) list = data.aweme_list || (isObj(data.data) && data.data.aweme_list);
    else if (meta.type === 2) list = data.data;
    else if (meta.type === 3) list = data.cards;
    else if (meta.type === 4) list = data.data;
    if (Array.isArray(list)) return list;
    var inner = isObj(data.data) && !Array.isArray(data.data) ? data.data : null;
    var candidates = [data.aweme_list, inner && inner.aweme_list, data.cards, inner && inner.data, data.items];
    for (var i = 0; i < candidates.length; i++) if (Array.isArray(candidates[i])) return candidates[i];
    return null;
  }

  /** 模块/搜索/follow 列表项把直播信息挂在 item 上，合并到 aweme 对象里统一判定 */
  function mergeItemLiveFields(item, a) {
    if (!isObj(a)) return a;
    var keys = ["cell_room", "cellRoom", "cell_room_info", "live_info"];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (item[k] !== undefined && item[k] !== null && (a[k] === undefined || a[k] === null)) a[k] = item[k];
    }
    return a;
  }

  /** 从列表项里取出 aweme 对象 */
  function extractAweme(meta, item) {
    if (!isObj(item)) return {};
    if (meta.type === 1) return item;
    if (meta.type === 2) {
      var a = item.aweme || item.aweme_info || {};
      return mergeItemLiveFields(item, isObj(a) ? a : {});
    }
    if (meta.type === 3) {
      var raw = item.aweme;
      if (typeof raw === "string") raw = toJSON(raw);
      var a3 = isObj(raw) ? raw : item;
      return mergeItemLiveFields(item, isObj(a3) ? a3 : {});
    }
    if (meta.type === 4) {
      var a4 = item.aweme_info || item.aweme || {};
      return mergeItemLiveFields(item, isObj(a4) ? a4 : {});
    }
    return {};
  }

  function ruleId(rule) {
    return (rule && (rule.uuid || rule.name)) || "unknown";
  }

  /** 命中统一处理：记录归因与快照；试运行时只标记不移除（返回 false） */
  function applyListHit(info, rule, hitAll, meta, dry, out) {
    var rid = ruleId(rule);
    var entries = hitAll && hitAll.length ? hitAll : [rid];
    out.hits.push(rid);
    for (var j = 0; j < entries.length; j++) out.allHits.push(entries[j]);
    noteFilterSnapshot(info, rid, entries, meta ? meta.scope : "?", dry);
    if (dry) {
      out.dryHits.push({ id: info.awemeId ? String(info.awemeId) : "", nick: info.nickname || "", rule: rid });
      return false;
    }
    return true;
  }

  /** 同步过滤一个响应对象里的列表，返回 {removed,total,hits,allHits,dryHits} */
  function processListSync(meta, data, rules) {
    var list = getListRef(meta, data);
    if (!list) return { removed: 0, total: 0, hits: [], allHits: [], dryHits: [] };
    var total = 0, removed = 0;
    var out = { hits: [], allHits: [], dryHits: [] };
    var dry = isDryRun();
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var outerInfo = parseAwemeInfo(extractAweme(meta, item));
      if (isAllowed(outerInfo)) continue;
      // 搜索结果的合集项：内部 mix_items 逐个过滤，全被过滤则移除整项
      if (meta.type === 4 && isObj(item) && isObj(item.aweme_mix_info) && Array.isArray(item.aweme_mix_info.mix_items)) {
        total++;
        var mixItems = item.aweme_mix_info.mix_items;
        for (var k = 0; k < mixItems.length; k++) {
          var mi = mixItems[k];
          var infoMix = parseAwemeInfo(isObj(mi) && mi.aweme_info ? mi.aweme_info : mi);
          if (isAllowed(infoMix)) continue;
          var hitMixAll = [];
          var ruleMix = checkRulesSync(rules, infoMix, meta.scope, hitMixAll);
          if (ruleMix && applyListHit(infoMix, ruleMix, hitMixAll, meta, dry, out)) {
            mixItems.splice(k--, 1); removed++;
          }
        }
        if (mixItems.length === 0 && !dry) list.splice(i--, 1);
        continue;
      }
      total++;
      var hitAll = [];
      var ruleHit = checkRulesSync(rules, outerInfo, meta.scope, hitAll);
      if (ruleHit && applyListHit(outerInfo, ruleHit, hitAll, meta, dry, out)) {
        list.splice(i--, 1); removed++;
      }
    }
    return { removed: removed, total: total, hits: out.hits, allHits: out.allHits, dryHits: out.dryHits };
  }

  /** 异步过滤（fetch 路径，支持 await 自定义函数） */
  async function processListAsync(meta, data, rules) {
    var list = getListRef(meta, data);
    if (!list) return { removed: 0, total: 0, hits: [], allHits: [], dryHits: [] };
    var total = 0, removed = 0;
    var out = { hits: [], allHits: [], dryHits: [] };
    var dry = isDryRun();
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var outerInfo = parseAwemeInfo(extractAweme(meta, item));
      if (isAllowed(outerInfo)) continue;
      if (meta.type === 4 && isObj(item) && isObj(item.aweme_mix_info) && Array.isArray(item.aweme_mix_info.mix_items)) {
        total++;
        var mixItems = item.aweme_mix_info.mix_items;
        for (var k = 0; k < mixItems.length; k++) {
          var mi = mixItems[k];
          var infoMix = parseAwemeInfo(isObj(mi) && mi.aweme_info ? mi.aweme_info : mi);
          if (isAllowed(infoMix)) continue;
          var hitMixAll = [];
          var ruleMix = await checkRulesAsync(rules, infoMix, meta.scope, hitMixAll);
          if (ruleMix && applyListHit(infoMix, ruleMix, hitMixAll, meta, dry, out)) {
            mixItems.splice(k--, 1); removed++;
          }
        }
        if (mixItems.length === 0 && !dry) list.splice(i--, 1);
        continue;
      }
      total++;
      var hitAll = [];
      var ruleHit = await checkRulesAsync(rules, outerInfo, meta.scope, hitAll);
      if (ruleHit && applyListHit(outerInfo, ruleHit, hitAll, meta, dry, out)) {
        list.splice(i--, 1); removed++;
      }
    }
    return { removed: removed, total: total, hits: out.hits, allHits: out.allHits, dryHits: out.dryHits };
  }

  /** 规则里是否含必须异步执行的自定义函数（函数体含 await / async 函数 / 同步无法编译） */
  function ruleNeedsAsync(rule) {
    var d = rule && rule.data;
    if (!d || d.isFunctionHandler !== true) return false;
    var src = String(d.ruleValue || "");
    if (/(^|[^\w$])await([^\w$]|$)/.test(src)) return true;
    if (/^async\s+(function|\()/.test(src.trim())) return true;
    return getCompiledFunction(src, false) === null;
  }
  function hasAsyncFunctionRule(rules) {
    for (var i = 0; i < rules.length; i++) {
      if (ruleNeedsAsync(rules[i])) return true;
    }
    return false;
  }

  /** 同步处理一段响应文本，返回 {text, removed, total, hits}；opts.stats=false 时不写统计 */
  var lastFilterMs = 0;
  var gridFallbackLogged = {};
  /**
   * 用户主页/合集/搜索等网格列表页：整页视频全部命中规则时会返回空列表，页面无限滚动会不停逐页拉取
   * 直到把全部作品拉完（实测用户主页 13 页连续请求、十几秒加载不出来）。
   * 这类非竖向 feed 页面整页全命中时整页保留（不过滤），保证页面正常渲染；竖向 feed 仍走兜底逻辑。
   */
  function gridAllFilteredFallback(meta, res) {
    try {
      if (!meta || BRIDGE_SCOPES[meta.scope]) return false;
      if (!res || !(res.removed > 0) || !(res.total > 0) || res.removed < res.total) return false;
      if (!gridFallbackLogged[meta.scope]) {
        gridFallbackLogged[meta.scope] = 1;
        log("过滤器 " + meta.scope + "：本页 " + res.total + " 个全部命中，整页保留避免网格页逐页加载卡住");
      }
      return true;
    } catch (e) { return false; }
  }
  function processResponseSync(meta, text, rules, opts) {
    if (meta && meta.scope === "xhr-userHome") return { text: text, removed: 0, total: 0, hits: [] };
    var t0 = Date.now();
    var data = toJSON(text);
    if (typeof text === "string" && text.indexOf("ad_chapter_index_list") !== -1) collectChaptersFromList(meta, data);
    var res = processListSync(meta, data, rules);
    lastFilterMs = Date.now() - t0;
    if (isDryRun()) return { text: text, removed: 0, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: res.dryHits };
    if (res.removed > 0) {
      if (gridAllFilteredFallback(meta, res)) return { text: text, removed: 0, total: res.total, hits: [], allHits: [], dryHits: [] };
      if (!opts || opts.stats !== false) addStats(res.hits);
      return { text: JSON.stringify(data), removed: res.removed, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: [] };
    }
    return { text: text, removed: 0, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: [] };
  }

  /** 异步处理（fetch 路径）；无 await 型函数规则时自动退化到同步实现 */
  async function processResponseAsync(meta, text, rules, opts) {
    if (meta && meta.scope === "xhr-userHome") return { text: text, removed: 0, total: 0, hits: [] };
    if (!hasAsyncFunctionRule(rules)) return processResponseSync(meta, text, rules, opts);
    var t0 = Date.now();
    var data = toJSON(text);
    if (typeof text === "string" && text.indexOf("ad_chapter_index_list") !== -1) collectChaptersFromList(meta, data);
    var res = await processListAsync(meta, data, rules);
    lastFilterMs = Date.now() - t0;
    if (isDryRun()) return { text: text, removed: 0, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: res.dryHits };
    if (res.removed > 0) {
      if (gridAllFilteredFallback(meta, res)) return { text: text, removed: 0, total: res.total, hits: [], allHits: [], dryHits: [] };
      if (!opts || opts.stats !== false) addStats(res.hits);
      return { text: JSON.stringify(data), removed: res.removed, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: [] };
    }
    return { text: text, removed: 0, total: res.total, hits: res.hits, allHits: res.allHits, dryHits: [] };
  }

  var recentRuleHits = []; // 最近命中规则复盘（内存，最多 30 条）
  function noteRuleHits(meta, hits) {
    try {
      if (!hits || !hits.length) return;
      var map = {};
      var rules = getRules();
      for (var i = 0; i < rules.length; i++) {
        var d = rules[i] && rules[i].data;
        map[rules[i].uuid || rules[i].name] = (d && Array.isArray(d.ruleName)) ? d.ruleName.join("/") : (d && d.ruleName) || rules[i].name || rules[i].uuid;
      }
      for (var k = 0; k < hits.length; k++) {
        var h = String(hits[k] || "");
        if (!h) continue;
        recentRuleHits.unshift({ ts: Date.now(), scope: meta ? meta.scope : "?", rule: map[h] || h });
      }
      if (recentRuleHits.length > 30) recentRuleHits.length = 30;
    } catch (e) {}
  }
  function report(meta, res) {
    if (!res) return;
    if (res.dryHits && res.dryHits.length) {
      log("试运行 " + meta.scope + "：本页命中 " + res.dryHits.length + " 条（仅标记，未移除）");
      noteRuleHits(meta, res.allHits && res.allHits.length ? res.allHits : res.hits);
      return;
    }
    if (res.removed > 0) {
      log("过滤器 " + meta.scope + "：本次 " + res.total + " 个视频，移除 " + res.removed + " 个" + (lastFilterMs > 30 ? "，过滤耗时 " + lastFilterMs + "ms" : ""));
      noteRuleHits(meta, res.allHits && res.allHits.length ? res.allHits : res.hits);
    }
  }

  var filterEnableCache = null;
  function filterEnabled() {
    if (filterEnableCache === null) filterEnableCache = gv(KEY.filterEnable, true) !== false;
    return filterEnableCache;
  }

  /** 试运行模式：命中视频只加视觉角标提示，不实际移除、不写屏蔽统计 */
  function isDryRun() {
    return gv(KEY.dryRun, false) === true;
  }
  var DRY_HIT_CSS = "[data-dy-dry-hit]{outline:1px dashed rgba(255,159,67,.6);outline-offset:-1px}" +
    "[data-dy-dry-hit]::after{content:'试运行 · ' attr(data-dy-dry-hit);position:absolute;top:6px;left:6px;z-index:30;" +
    "pointer-events:none;padding:3px 7px;border-radius:4px;background:rgba(18,20,26,.88);border:1px solid #ff9f43;" +
    "color:#ffb76b;font:600 11px/1.4 system-ui,sans-serif;max-width:calc(100% - 12px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}";

  /** 误杀放行例外：视频 ID / 作者昵称 / UID，命中即跳过全部过滤规则（GM 持久，最多 100 条） */
  var allowCache = null;
  function getAllowList() {
    if (allowCache) return allowCache;
    var a = gv(KEY.allowList, []);
    allowCache = Array.isArray(a) ? a.filter(function (e) { return e && e.type && e.value; }) : [];
    return allowCache;
  }
  function saveAllowList(list) {
    allowCache = Array.isArray(list) ? list.slice(0, 100) : [];
    sv(KEY.allowList, allowCache);
  }
  function addAllowEntry(type, value) {
    if (!value) return false;
    if (type !== "author" && type !== "uid" && type !== "uuid") return false;
    var v = String(value).trim();
    if (!v) return false;
    var list = getAllowList();
    for (var i = 0; i < list.length; i++) if (list[i].type === type && list[i].value === v) return false;
    list.unshift({ type: type, value: v, ts: Date.now() });
    saveAllowList(list);
    return true;
  }
  function removeAllowEntry(idx) {
    var list = getAllowList();
    if (idx < 0 || idx >= list.length) return;
    list.splice(idx, 1);
    saveAllowList(list);
  }
  function isAllowed(info) {
    if (!info) return false;
    var list = getAllowList();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.type === "uuid" && info.awemeId && String(info.awemeId) === e.value) return true;
      if (e.type === "author" && info.nickname && String(info.nickname) === e.value) return true;
      if (e.type === "uid" && info.uid && String(info.uid) === e.value) return true;
    }
    return false;
  }

  /** 最近命中快照：供误杀复盘与一键放行（sessionStorage，刷新保留、关标签页清零，最多 30 条） */
  var snapMemory = null, snapDirty = false, snapFlushTimer = null;
  function snapStoreGet() {
    try { var a = JSON.parse(win.sessionStorage.getItem(KEY.snapshots)); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function snapStoreSet(a) {
    try { win.sessionStorage.setItem(KEY.snapshots, JSON.stringify(a)); } catch (e) {}
  }
  function snapStoreClear() {
    try { win.sessionStorage.removeItem(KEY.snapshots); } catch (e) {}
  }
  function getSnapshots() {
    if (snapMemory) return snapMemory;
    snapMemory = snapStoreGet();
    return snapMemory;
  }
  function flushSnapshots() {
    if (snapDirty && snapMemory) snapStoreSet(snapMemory);
    snapDirty = false;
    snapFlushTimer = null;
  }
  function noteFilterSnapshot(info, rule, allHits, scope, dry) {
    if (!info || !rule) return;
    var a = getSnapshots();
    var id = info.awemeId ? String(info.awemeId) : "";
    for (var i = a.length - 1; i >= 0; i--) {
      if (id && a[i].id === id) { a.splice(i, 1); break; }
    }
    a.unshift({
      ts: Date.now(), id: id,
      nick: info.nickname ? String(info.nickname).slice(0, 40) : "",
      uid: info.uid ? String(info.uid) : "",
      desc: String(info.desc || "").replace(/\s+/g, " ").slice(0, 60),
      rule: rule, allHits: (allHits || [rule]).slice(0, 5),
      scope: scope || "?", mode: dry ? "dry" : "removed"
    });
    if (a.length > 30) a.length = 30;
    snapDirty = true;
    if (!snapFlushTimer) snapFlushTimer = setTimeout(flushSnapshots, 800);
  }
  function clearSnapshots() {
    snapMemory = [];
    snapDirty = false;
    if (snapFlushTimer) { clearTimeout(snapFlushTimer); snapFlushTimer = null; }
    snapStoreClear();
  }

  /** 试运行卡片角标：只加属性/CSS 提示，不改动 DOM 结构、不隐藏视频、不静音 */
  var dryMarkTimer = null;
  function dryRunMarkCards() {
    try {
      if (!isDryRun()) {
        var st = doc.getElementById("dy-rf-dry-style");
        if (st && st.parentNode) st.parentNode.removeChild(st);
        var olds = doc.querySelectorAll("[data-dy-dry-hit]");
        for (var o = 0; o < olds.length; o++) olds[o].removeAttribute("data-dy-dry-hit");
        if (dryMarkTimer) { clearInterval(dryMarkTimer); dryMarkTimer = null; }
        return;
      }
      if (!doc.getElementById("dy-rf-dry-style")) {
        var style = doc.createElement("style");
        style.id = "dy-rf-dry-style";
        style.textContent = DRY_HIT_CSS;
        (doc.head || doc.documentElement).appendChild(style);
      }
      var map = {};
      var snaps = getSnapshots();
      for (var i = 0; i < snaps.length; i++) {
        if (snaps[i].mode === "dry" && snaps[i].id) map[snaps[i].id] = snaps[i].rule;
      }
      var cards = doc.querySelectorAll("[data-e2e-video-id]");
      for (var j = 0; j < cards.length; j++) {
        var id = String(cards[j].getAttribute("data-e2e-video-id") || "");
        if (map[id]) cards[j].setAttribute("data-dy-dry-hit", map[id]);
        else if (cards[j].hasAttribute("data-dy-dry-hit")) cards[j].removeAttribute("data-dy-dry-hit");
      }
    } catch (e) {}
  }

  /* ---------------- 样式微调 + 休息提醒屏蔽（v2.2.9） ---------------- */
  // 1) 点击画质档位后，播放器会在画质按钮上方弹出「正在切换到 超清 4K ...」的气泡（semi-ui Tooltip，
  //    挂在 .gear 内的 .semi-portal 下）。自动最高画质切档时这个提示会反复闪现，这里直接隐藏该气泡。
  // 2) 抖音在长时间观看后会弹出「休息提醒」弹层（文案由服务端下发，前端 JS 里没有固定文案），
  //    这里用 MutationObserver 按文案识别弹层：先点掉「继续观看/知道了」等按钮让 React 正常关闭，
  //    再给弹层打上 data-dy-rf-rest 属性由下方 CSS 隐藏兜底。
  // 全屏 + 清屏（v2.3.0）：「清屏」由播放器给 .basePlayerContainer 加上 immersive-player-switch-on
  // 一类 class 实现，但只隐藏了视频信息/右侧互动区，底部控制条（进度、时间、章节、弹幕输入框、
  // 连播/清屏/清晰度/倍速等）仍在。这里在「全屏且清屏」时把控制条等界面全部隐藏、视频铺满窗口
  // （object-fit: contain 保持比例适配屏幕尺寸），并保留弹幕层 .danmu 不动。
  // 只在全屏时生效（窗口模式仍可点底部按钮）；按 J 取消清屏 / Esc 退出全屏即可恢复。
  var FS_CLEAR_PREFIXES = [
    ".basePlayerContainer.xgplayer-is-fullscreen.immersive-player-switch-on ", // 播放器自身的全屏状态类
    ":fullscreen .basePlayerContainer.immersive-player-switch-on " // 原生全屏元素（.slidelist）内的播放器
  ];
  var STYLE_TWEAKS_CSS = (function () {
    var css = ".gear .semi-tooltip-wrapper{display:none !important;}" +
      "[data-dy-rf-rest]{display:none !important;}";
    for (var i = 0; i < FS_CLEAR_PREFIXES.length; i++) {
      var p = FS_CLEAR_PREFIXES[i];
      // 隐藏底部控制条、视频信息层、提示/错误浮层（弹幕层 .danmu 不在此列，保持显示）
      css += p + ".xgplayer-controls," + p + ".player-position-box-bottom," +
        p + ".xgplayer-prompt," + p + ".xgplayer-tips," + p + ".xgplayer-error{display:none !important;}";
      // 视频容器铺满整个窗口（原先底部给控制条留了约 47px，现在不再留）
      css += p + ".xg-video-container{width:100vw !important;height:100vh !important;top:0 !important;left:0 !important;right:0 !important;bottom:0 !important;}";
      css += p + ".xg-video-container video{width:100% !important;height:100% !important;left:0 !important;top:0 !important;object-fit:contain !important;}";
    }
    // v2.3.1：全屏清屏时隐藏与播放器同级的浮层（左上角返回/搜索按钮 .HlVWgVN0 等）：
    // 与 .basePlayerContainer 同父级的其它元素一律隐藏，只留播放器本身（弹幕层在播放器内部，不受影响）。
    css += ":has(> .basePlayerContainer.immersive-player-switch-on.xgplayer-is-fullscreen) > :not(.basePlayerContainer)," +
      ":fullscreen :has(> .basePlayerContainer.immersive-player-switch-on) > :not(.basePlayerContainer){display:none !important;}";
    // v2.3.2：搜索页视频弹层（modal_id）等布局里，左上角关闭/返回按钮、搜索条等浮层与播放器不在同一个父级，
    // 而是挂在全屏元素下更深层的兄弟分支里。这里从全屏元素开始，沿播放器祖先链逐层隐藏「不含播放器」的兄弟子树，
    // 只保留播放器所在分支（弹幕层在播放器内部，不受影响）。仅在原生全屏（:fullscreen）+ 清屏开启时生效。
    // v2.3.4：轮播轨道里未挂载播放器的空 slide 不能被隐藏，否则轨道布局高度变化、站点按原高度算出的
    // translateY 会把当前画面移出视口（点全屏直接黑屏）。
    // v2.3.5：不加 :not(:has(video)) 例外——播放器分支本身含 .basePlayerContainer 不会被隐藏；
    // 若放过含预览 <video> 的合集/评论面板分支，会改由站点自己的收起动画处理（先变黑约 2 秒再消失）。
    // v2.3.6：改为按子元素排除 .dySwiperSlide（不再整条轨道跳过）——slide 不动，轨道下挂的非 slide 面板照常隐藏。
    css += ":fullscreen :has(.basePlayerContainer.immersive-player-switch-on) > *:not(.dySwiperSlide):not(:has(.basePlayerContainer)):not(.basePlayerContainer){display:none !important;}";
    // v2.3.3：先开「清屏」再进全屏时，站点不会重新计算布局，播放器的父容器仍是侧边面板（评论/合集）打开时的
    // 窄宽度（如 1305px）且 overflow:hidden，v2.3.0 把 .xg-video-container 撑到 100vw 后右侧被父容器裁掉，
    // 于是画面左移、右边留一条黑边。修复按需进行：由 fsFillSync() 测到播放器确实比视口窄时，
    // 才给播放器及其祖先链打上 .dy-fs-fill（宽度撑满），避免影响本身就满宽的正常布局（搜索弹层等）。
    css += ".dy-fs-fill{width:100vw !important;max-width:100vw !important;}";
    // v2.3.6：JS 精确隐藏的兄弟分支（不含当前播放器、不是轮播 slide）
    css += ".dy-fs-hide{display:none !important;}";
    return css;
  })();
  var styleTweakRetry = 0;
  // v2.3.3：先清屏再全屏时站点不重排布局，播放器父容器仍停在侧边面板打开时的窄宽度，overflow:hidden 会把
  // 铺满的视频右侧裁掉。这里在全屏 + 清屏状态下实测播放器宽度：确实比视口窄时，才给播放器及其祖先链
  // （一直到全屏元素为止）打上 .dy-fs-fill 把它们撑满；正常满宽的布局（搜索弹层等）不受影响。
  var fsFillMarked = null; // 已处理过的播放器：打标后自身宽度就变成满宽了，不能再用宽度判断是否该清标记
  function fsFillClear() {
    var marked = doc.querySelectorAll(".dy-fs-fill");
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove("dy-fs-fill");
    fsFillMarked = null;
  }
  function fsFillSync() {
    try {
      var fe = doc.fullscreenElement;
      var player = doc.querySelector(".basePlayerContainer.immersive-player-switch-on");
      if (!fe || !player || !fe.contains(player)) {
        if (fsFillMarked) fsFillClear();
        return;
      }
      // 已经处理过、且标记还在（站点没重渲染把 class 冲掉）：保持现状
      if (fsFillMarked === player && player.classList.contains("dy-fs-fill")) return;
      if (fsFillMarked && fsFillMarked !== player) fsFillClear();
      if (player.getBoundingClientRect().width >= win.innerWidth - 2) return;
      // v2.3.4：只给确实窄于视口的祖先打标（通常就是 basePlayerContainer / slider-video / playerContainer 三层），
      // 已经满宽的轮播轨道、slide 等不再改动，避免干扰站点的轮播位移计算。
      var node = player;
      while (node && node !== fe) {
        if (node.getBoundingClientRect().width < win.innerWidth - 2) node.classList.add("dy-fs-fill");
        node = node.parentElement;
      }
      fsFillMarked = player;
    } catch (e) {}
  }
  // v2.3.6：全屏 + 清屏时，从当前播放器沿祖先链逐层隐藏「不含当前播放器且不是 .dySwiperSlide」的兄弟分支。
  // 比 CSS 的 :has(.basePlayerContainer)/:has(video) 判定更准：面板分支即使自带预览播放器/视频也会立即隐藏，
  // 不再交给站点自己的收起动画（先变黑约 2 秒再消失）；轮播 slide 一律不动，避免 translateY 错位黑屏。
  var fsHideSet = [];
  function fsHideClear() {
    for (var i = 0; i < fsHideSet.length; i++) {
      try { fsHideSet[i].classList.remove("dy-fs-hide"); } catch (e) {}
    }
    fsHideSet = [];
  }
  function fsHideSync() {
    try {
      var fe = doc.fullscreenElement;
      var player = doc.querySelector(".basePlayerContainer.immersive-player-switch-on");
      if (!fe || !player || !fe.contains(player)) {
        if (fsHideSet.length) fsHideClear();
        return;
      }
      var want = [];
      var node = player;
      while (node && node !== fe) {
        var parent = node.parentElement;
        if (!parent) break;
        var kids = parent.children;
        for (var i = 0; i < kids.length; i++) {
          var k = kids[i];
          if (k === node) continue;
          if (k.classList && k.classList.contains("dySwiperSlide")) continue;
          want.push(k);
        }
        node = parent;
      }
      for (var j = 0; j < fsHideSet.length; j++) {
        if (want.indexOf(fsHideSet[j]) < 0) {
          try { fsHideSet[j].classList.remove("dy-fs-hide"); } catch (e) {}
        }
      }
      for (var m = 0; m < want.length; m++) {
        if (!want[m].classList.contains("dy-fs-hide")) want[m].classList.add("dy-fs-hide");
      }
      fsHideSet = want;
    } catch (e) {}
  }
  function fsSyncAll() {
    fsFillSync();
    fsHideSync();
  }
  function installFsFill() {
    try {
      doc.addEventListener("fullscreenchange", function () {
        setTimeout(fsSyncAll, 60);
        setTimeout(fsSyncAll, 400);
      }, true);
      // 清屏开关只改 class：点清屏按钮 / 按 J / Esc 后立即补几次同步，1 秒轮询兜底
      doc.addEventListener("click", function (e) {
        try {
          var t = e.target;
          if (t && t.closest && t.closest(".xgplayer-immersive-switch-setting")) {
            fsSyncAll();
            setTimeout(fsSyncAll, 80);
            setTimeout(fsSyncAll, 300);
          }
        } catch (err) {}
      }, true);
      doc.addEventListener("keydown", function (e) {
        var key = e && e.key;
        if (key === "j" || key === "J" || key === "Escape") {
          fsSyncAll();
          setTimeout(fsSyncAll, 80);
          setTimeout(fsSyncAll, 300);
        }
      }, true);
      // 清屏开关只改 class，没有事件可监听；轻量轮询兜底（1 秒一次，开销可忽略）
      setInterval(fsSyncAll, 1000);
    } catch (e) {}
  }
  function installStyleTweaks() {
    try {
      if (el("dy-rf-style-tweaks")) return;
      // document-start 时 head/documentElement 可能都还不存在，等节点出现再插入（最多重试 ~6 秒）
      var parent = doc.head || doc.documentElement;
      if (!parent) {
        if (styleTweakRetry++ < 200) setTimeout(installStyleTweaks, 30);
        return;
      }
      var style = doc.createElement("style");
      style.id = "dy-rf-style-tweaks";
      style.textContent = STYLE_TWEAKS_CSS;
      parent.appendChild(style);
    } catch (e) {
      if (styleTweakRetry++ < 200) setTimeout(installStyleTweaks, 50);
    }
  }

  // 弱文案：只在弹层/浮层里才认，单独出现不算（避免误伤评论、视频文案里的「休息一下」）
  var REST_OVERLAY_TEXT_RE = /休息一下|休息一会|休息片刻|歇一歇|歇一会|注意休息|该休息|保护眼睛|眺望远处|放松眼睛|眼睛休息|看太久了|看了太久|放下手机|健康用眼|防沉迷|时间锁|早点休息|夜间休息/;
  // 强文案：出现即认为是休息提醒（普通 DOM 也算，例如推荐流里插入的提醒卡片）
  var REST_STRONG_TEXT_RE = /休息提醒|健康用眼|护眼提醒|用眼过度|久坐提醒|已连续(观看|浏览)|连续(观看|浏览).{0,10}(分钟|小时)|观看(时间|时长)过长|浏览(时间|时长)过长/;
  var REST_OVERLAY_CLASS_RE = /modal|dialog|popup|popover|overlay|mask|portal|toast|notice|guide|drawer|layer/i;
  var REST_DISMISS_BTN_RE = /^(继续观看|继续浏览|继续使用|继续|我知道了|知道了|好的|关闭|忽略|不再提醒|稍后再说)$/;
  var REST_OVERLAY_SEL = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],' +
    '[class*="modal" i],[class*="dialog" i],[class*="popup" i],[class*="overlay" i],[class*="mask" i],' +
    '[class*="portal" i],[class*="toast" i],[class*="notice" i],[class*="guide" i]';
  function isRestReminderText(text, overlay) {
    if (typeof text !== "string") return false;
    var t = text.replace(/\s+/g, " ").trim();
    if (!t || t.length > 600) return false;
    if (REST_STRONG_TEXT_RE.test(t)) return true;
    return !!overlay && REST_OVERLAY_TEXT_RE.test(t);
  }
  function restIsOwnNode(node) {
    try {
      if (!node || node.nodeType !== 1) return true;
      if ((node.id || "").indexOf("dy-rf") === 0) return true;
      if (node.closest && node.closest("#dy-rf-mask,#dy-rf-toast,#dy-rf-panel")) return true;
    } catch (e) {}
    return false;
  }
  function restIsOverlayLike(node) {
    try {
      var tag = node.tagName;
      if (tag === "HTML" || tag === "BODY" || tag === "VIDEO" || tag === "SCRIPT" || tag === "STYLE") return false;
      var role = node.getAttribute("role") || "";
      if (role === "dialog" || role === "alertdialog" || node.getAttribute("aria-modal") === "true") return true;
      var cls = typeof node.className === "string" ? node.className : "";
      if (REST_OVERLAY_CLASS_RE.test(cls)) return true;
      var cs = win.getComputedStyle(node);
      if (cs && cs.position === "fixed") return true;
    } catch (e) {}
    return false;
  }
  function restTryDismiss(node) {
    var btns;
    try { btns = node.querySelectorAll('button,[role="button"],a'); } catch (e) { return false; }
    for (var i = 0; i < btns.length && i < 20; i++) {
      var b = btns[i];
      var t = (b.textContent || "").replace(/\s+/g, "");
      if (!REST_DISMISS_BTN_RE.test(t)) continue;
      try { if (b.getClientRects().length === 0) continue; } catch (e) {}
      try { b.click(); log("休息提醒：已点击「" + t + "」关闭"); return true; } catch (e) {}
    }
    return false;
  }
  function restBlockNode(node, overlay) {
    if (restIsOwnNode(node)) return false;
    if (node.hasAttribute && node.hasAttribute("data-dy-rf-rest")) return false;
    try { if (node.querySelector && node.querySelector("video")) return false; } catch (e) {}
    var text = (node.textContent || "").replace(/\s+/g, " ").trim();
    if (!overlay) {
      // 非弹层（如信息流卡片）：只认强文案，且要求节点很小，避免误伤整块容器
      if (!text || text.length > 120 || !REST_STRONG_TEXT_RE.test(text)) return false;
      try { if (node.querySelectorAll("*").length > 40) return false; } catch (e) {}
    } else if (!isRestReminderText(text, true)) {
      return false;
    }
    try { restTryDismiss(node); } catch (e) {}
    try { node.setAttribute("data-dy-rf-rest", "1"); } catch (e) {}
    log("已屏蔽休息提醒（" + text.slice(0, 40) + "）");
    return true;
  }
  function restGuardScan() {
    try {
      if (!doc.body) return;
      var list = [];
      try { list = [].slice.call(doc.querySelectorAll(REST_OVERLAY_SEL)); } catch (e) { list = []; }
      var kids = doc.body.children || [];
      for (var k = 0; k < kids.length; k++) { if (list.indexOf(kids[k]) < 0) list.push(kids[k]); }
      for (var i = 0; i < list.length; i++) {
        var node = list[i];
        if (!node || node.nodeType !== 1) continue;
        var handled = false;
        try { handled = !!(node.closest && node.closest("[data-dy-rf-rest]")); } catch (e) {}
        if (handled) continue;
        if (!restIsOverlayLike(node)) continue;
        restBlockNode(node, true);
      }
    } catch (e) {}
  }
  var restGuardInstalled = false;
  var restGuardTimer = null;
  function restGuardSchedule() {
    if (restGuardTimer) return;
    restGuardTimer = setTimeout(function () { restGuardTimer = null; restGuardScan(); }, 150);
  }
  function installRestGuard() {
    try {
      if (restGuardInstalled) return;
      var MO = win.MutationObserver || win.WebKitMutationObserver;
      if (typeof MO !== "function") return;
      var root = doc.documentElement;
      if (!root) { setTimeout(installRestGuard, 30); return; }
      var ob = new MO(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === "childList" && m.addedNodes && m.addedNodes.length) { restGuardSchedule(); return; }
        }
      });
      ob.observe(root, { childList: true, subtree: true });
      restGuardInstalled = true;
      restGuardSchedule();
      try { doc.addEventListener("DOMContentLoaded", restGuardSchedule, { once: true }); } catch (e) {}
    } catch (e) {}
  }

  /* =======================================================================
   * 4.5 自动跳过视频内营销章节（v2.4.0）
   *
   * 抖音接口里的视频对象会带章节信息（部分视频由作者/平台标记营销章节）：
   *   chapter_list: [{ desc, timestamp(毫秒), ... }, ...] 章节起始时间
   *   chapter_data: JSON 字符串或对象，含 ad_chapter_index_list: [章节下标...]
   * 记录 aweme_id -> 营销章节时间区间；播放到区间内就把 currentTime 跳到区间结尾
   * （下一章节起始 + 0.08s，末章跳到视频结尾）。与「小电视空降助手」的片段跳过一个思路。
   * ===================================================================== */

  var CHAPTER_RECORD_MAX = 300;
  var chapterRecords = {};
  var chapterRecordIds = [];
  var chapterRecordsVersion = 0;
  var chapterAttachedVideos = typeof WeakSet === "function" ? new WeakSet() : null;
  var chapterSkipTimes = typeof WeakMap === "function" ? new WeakMap() : null;
  var chapterToastTimer = null;
  var chapterToastPosTimer = null;
  var chapterToastAction = null;
  var chapterToastVideo = null;
  var chapterManualKeys = {}; // 用户撤销后该「视频:章节」改为仅提示、不自动跳（GM 持久化）
  function loadChapterManualKeys() {
    chapterManualKeys = {};
    var arr = gvArray(KEY.chapterManual);
    for (var i = 0; i < arr.length; i++) chapterManualKeys[String(arr[i])] = 1;
  }
  var chapterPromptShown = typeof WeakMap === "function" ? new WeakMap() : null;
  var chapterBarCache = typeof WeakMap === "function" ? new WeakMap() : null;
  var chapterVideoCache = typeof WeakMap === "function" ? new WeakMap() : null;
  var chapterAttachedFallback = [];

  function chapterNum(v) {
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "string" && v !== "") { var n = Number(v); return isFinite(n) ? n : null; }
    return null;
  }
  function chapterIgnoredLists() {
    return { ids: gvArray(KEY.chapterIgnoreIds), authors: gvArray(KEY.chapterIgnoreAuthors) };
  }
  function chapterIsIgnored(rec) {
    try {
      if (!isObj(rec)) return false;
      var lists = chapterIgnoredLists();
      if (lists.ids.indexOf(String(rec.id)) !== -1) return true;
      if (rec.author && lists.authors.indexOf(String(rec.author)) !== -1) return true;
    } catch (e) {}
    return false;
  }
  function chapterAddIgnoreId(id) {
    try {
      var s = String(id || "").trim();
      if (!s) return;
      var ids = gvArray(KEY.chapterIgnoreIds);
      if (ids.indexOf(s) === -1) svLimited(KEY.chapterIgnoreIds, ids.concat([s]), 100);
    } catch (e) {}
  }
  function chapterFmtSec(ms) {
    var s = Math.max(0, Math.round((chapterNum(ms) || 0) / 1000));
    var m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? "0" + m : String(m)) + ":" + (r < 10 ? "0" + r : String(r));
  }

  function chapterWalk(root, visit, max, maxDepth) {
    try {
      var stack = [root];
      var depths = [0];
      var seen = typeof WeakSet === "function" ? new WeakSet() : null;
      var count = 0;
      while (stack.length && count < max) {
        var val = stack.pop();
        var depth = depths.pop();
        if (!val || typeof val !== "object" || depth > maxDepth) continue;
        if (seen) { if (seen.has(val)) continue; seen.add(val); }
        count++;
        if (!Array.isArray(val)) { try { visit(val); } catch (e) {} }
        if (depth === maxDepth) continue;
        var i;
        if (Array.isArray(val)) {
          for (i = val.length - 1; i >= 0; i--) {
            var cv = val[i];
            if (cv && typeof cv === "object") { stack.push(cv); depths.push(depth + 1); }
          }
        } else {
          for (var k in val) {
            if (!Object.prototype.hasOwnProperty.call(val, k)) continue;
            var ov = val[k];
            if (ov && typeof ov === "object") { stack.push(ov); depths.push(depth + 1); }
          }
        }
      }
    } catch (e) {}
  }

  /** 只取播放地址（play_addr/download_addr 等）做源匹配，避免对每个视频对象做深度遍历 */
  function chapterCollectSources(videoNode) {
    var out = {};
    if (!isObj(videoNode)) return out;
    function addString(s) {
      if (typeof s !== "string" || s.length < 8) return;
      try {
        var url = new URL(s, win.location.href);
        if (/^https?:$/.test(url.protocol) && url.pathname && url.pathname.length > 8) {
          out["path:" + url.pathname] = 1;
          var vid = url.searchParams.get("video_id");
          if (vid) out["id:" + vid] = 1;
          return;
        }
      } catch (e) {}
      if (/^[\w-]{12,255}$/.test(s)) out["id:" + s] = 1;
    }
    function addAddr(addr) {
      if (!isObj(addr)) return;
      if (Array.isArray(addr.url_list)) {
        for (var i = 0; i < addr.url_list.length && i < 4; i++) addString(addr.url_list[i]);
      }
      if (Array.isArray(addr.urlList)) {
        for (var j = 0; j < addr.urlList.length && j < 4; j++) addString(addr.urlList[j]);
      }
      if (typeof addr.url === "string") addString(addr.url);
    }
    addAddr(videoNode.play_addr);
    addAddr(videoNode.play_addr_h264);
    addAddr(videoNode.play_addr_265);
    addAddr(videoNode.playAddr);
    addAddr(videoNode.download_addr);
    addString(videoNode.vid);
    addString(videoNode.video_id);
    addString(videoNode.uri);
    return out;
  }

  /* P0 分层置信（依据 ad-detection-research.md 2.3）：
   * Tier A = 平台标记 ad_chapter_index_list + 强佐证（平台广告标记 / 硬广词 / 挂车且非收尾话术）→ 倒计时自动跳；
   * Tier B = 仅平台标记，或命中软广/自我推广词表 → 只提示 + 手动「跳过」；
   * Tier C = 图集/直播卡片或低置信，不记录。
   * 词表按报告原文，保持保守：宁可降级为提示，也不自动误跳正片。 */
  var CHAPTER_RE_HARD_AD = /(广告|赞助|品牌合作|品牌赞助|官方合作|星图|巨量|探店|体验装|优惠(码|链接|价)?|粉丝(福利|专享)|专属(折扣|价)|券后|秒杀|限时(抢购|优惠)|点击(下方|左下|链接)|评论区(链接|置顶)|小黄车|购物车|同款|下单|购买链接|旗舰店|直播间|秒杀价|广告时间)/i;
  var CHAPTER_RE_SOFT_AD = /(关注(我|账号|一下)|下期(预告|再见)|更多(视频|内容)(在|请)|完整版在|进入(主页|空间)|加入(粉丝|会员)|合集(里|中)|看(完|完整个)|别走开|马上回来|稍后(更)?精彩|片尾彩蛋|最后(一|1)点|记得(点赞|关注)|我们下期|see you|拜拜)/i;
  var CHAPTER_MIN_MS = 3000;   // 小于 3s 的标记章节视为噪声
  var CHAPTER_TAIL_SHRINK_MS = 1200; // 末章 end 收缩 ~1.2s，防时间戳偏移把正片头跳掉

  function chapterRegexHit(re, text) {
    var m = typeof text === "string" ? text.match(re) : null;
    return m ? m[0] : "";
  }

  /** 单个标记章节的分层判定：复用 parseAwemeInfo / detectAds / detectProduct，沙箱内均为纯本地计算 */
  function chapterTierOf(node, chObj, label) {
    if (!isObj(node)) return { tier: "C", reason: "", isAd: false, hasCart: false };
    var awemeType = node.aweme_type;
    if (awemeType === 68 || Number(awemeType) === 101) return { tier: "C", reason: "图集/直播卡片", isAd: false, hasCart: false };
    var info = parseAwemeInfo(node);
    var isAd = Boolean(info && info.isAds) || detectAds(node);
    var prod = isObj(node.product_info) ? node.product_info : (isObj(node.product) ? node.product : {});
    var hasCart = Boolean(info && info.isProduct) || detectProduct(node, prod);
    var chText = label || String((chObj && (chObj.desc || chObj.title || chObj.name)) || "");
    var hardHit = chapterRegexHit(CHAPTER_RE_HARD_AD, chText) || chapterRegexHit(CHAPTER_RE_HARD_AD, (info && info.desc) || "");
    var softHit = chapterRegexHit(CHAPTER_RE_SOFT_AD, chText);
    if (isAd) return { tier: "A", reason: "平台广告标记", isAd: true, hasCart: hasCart };
    if (hardHit) return { tier: "A", reason: "硬广词命中：" + hardHit, isAd: false, hasCart: hasCart };
    if (hasCart && !softHit) return { tier: "A", reason: "挂车商品且非收尾话术", isAd: false, hasCart: true };
    if (softHit) return { tier: "B", reason: "软广/自我推广：" + softHit, isAd: isAd, hasCart: hasCart };
    return { tier: "B", reason: "仅平台标记，缺少强佐证", isAd: isAd, hasCart: hasCart };
  }

  function chapterExtractFromNode(node) {
    if (!isObj(node) || !Array.isArray(node.chapter_list) || !node.chapter_list.length) return;
    // Tier C：图集 / 直播卡片无视频章节意义，直接不记录
    var nodeType = node.aweme_type;
    if (nodeType === 68 || Number(nodeType) === 101) return;
    var chapters = node.chapter_list;
    var cd = node.chapter_data;
    if (typeof cd === "string") { try { cd = JSON.parse(cd); } catch (e) { return; } }
    if (!isObj(cd) || !Array.isArray(cd.ad_chapter_index_list)) return;
    var rawId = node.aweme_id !== undefined && node.aweme_id !== null ? node.aweme_id
      : node.awemeId !== undefined && node.awemeId !== null ? node.awemeId
      : node.group_id !== undefined && node.group_id !== null ? node.group_id : node.groupId;
    if (rawId === undefined || rawId === null || rawId === "") return;
    var id = String(rawId);
    var dur = chapterNum(node.duration);
    if (dur === null) dur = chapterNum(node.video_duration);
    if (dur === null && isObj(node.video)) {
      dur = chapterNum(node.video.duration);
      if (dur === null) dur = chapterNum(node.video.duration_ms);
    }
    var idxs = cd.ad_chapter_index_list;
    var uniq = {};
    var ranges = [];
    for (var i = 0; i < idxs.length; i++) {
      var idx = Number(idxs[i]);
      if (!isFinite(idx) || idx < 0 || Math.floor(idx) !== idx || idx >= chapters.length || uniq[idx]) continue;
      uniq[idx] = 1;
      var start = chapterNum(chapters[idx] && chapters[idx].timestamp);
      if (start === null || start < 0) continue;
      var end = null;
      for (var j = idx + 1; j < chapters.length; j++) {
        var nextTs = chapterNum(chapters[j] && chapters[j].timestamp);
        if (nextTs !== null && nextTs > start) { end = nextTs; break; }
      }
      // 区间硬化：<3s 的标记章节基本是噪声，不记录（末章用接口时长兜底判定）
      if (end !== null && end - start < CHAPTER_MIN_MS) continue;
      if (end === null && dur !== null && dur - start < CHAPTER_MIN_MS) continue;
      var chObj = chapters[idx] || {};
      var label = String(chObj.desc || chObj.title || chObj.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
      var tierInfo = chapterTierOf(node, chObj, label);
      if (tierInfo.tier === "C") continue;
      ranges.push({ index: idx, start: start, end: end, label: label, tier: tierInfo.tier, reason: tierInfo.reason });
    }
    if (!ranges.length) return;
    ranges.sort(function (a, b) { return a.start - b.start; });
    var sources = chapterCollectSources(node.video || node);
    var author = "";
    var aObj = isObj(node.author) ? node.author : (isObj(node.author_info) ? node.author_info : null);
    if (aObj) author = String(aObj.nickname || aObj.name || "");
    else if (typeof node.nickname === "string") author = node.nickname;
    var prev = chapterRecords[id];
    if (prev) {
      for (var sk in prev.sources) if (Object.prototype.hasOwnProperty.call(prev.sources, sk)) sources[sk] = 1;
      if (dur === null) dur = prev.duration;
      if (!author) author = prev.author || "";
    }
    var sig = JSON.stringify(ranges) + "|" + dur + "|" + author;
    if (prev && prev.sig === sig) return;
    chapterRecords[id] = { id: id, duration: dur, ranges: ranges, sources: sources, author: author, sig: sig };
    if (chapterRecordIds.indexOf(id) === -1) chapterRecordIds.push(id);
    while (chapterRecordIds.length > CHAPTER_RECORD_MAX) {
      var old = chapterRecordIds.shift();
      delete chapterRecords[old];
    }
    chapterRecordsVersion++;
    // 不逐条写 GM_log：用户主页等批量响应一次几十条，日志 IPC 会拖慢页面
  }

  function collectChaptersFromData(data) {
    if (!isChapterSkipEnabled()) return;
    chapterWalk(data, function (node) {
      if (Array.isArray(node.chapter_list)) chapterExtractFromNode(node);
    }, 50000, 16);
  }

  /** 过滤路径专用：直接遍历响应列表里的 aweme 对象，避免整棵 JSON 树扫描 */
  function collectChaptersFromList(meta, data) {
    if (!isChapterSkipEnabled() || !meta) return;
    var list = getListRef(meta, data);
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (meta.type === 4 && isObj(item) && isObj(item.aweme_mix_info) && Array.isArray(item.aweme_mix_info.mix_items)) {
        var mixItems = item.aweme_mix_info.mix_items;
        for (var k = 0; k < mixItems.length; k++) {
          var mi = mixItems[k];
          var mAweme = isObj(mi) && isObj(mi.aweme_info) ? mi.aweme_info : mi;
          if (isObj(mAweme) && (mAweme.chapter_list || mAweme.chapter_data)) chapterExtractFromNode(mAweme);
        }
      }
      var a = extractAweme(meta, item);
      if (isObj(a) && (a.chapter_list || a.chapter_data)) chapterExtractFromNode(a);
    }
  }

  function collectChaptersFromText(text) {
    if (!isChapterSkipEnabled()) return;
    // 只有包含「广告章节下标」字段时才解析；绝大多数响应直接跳过
    if (typeof text !== "string" || text.indexOf("ad_chapter_index_list") === -1) return;
    try { collectChaptersFromData(JSON.parse(text)); } catch (e) {}
  }

  function isChapterApiUrl(urlString) {
    if (typeof urlString !== "string" || !urlString) return false;
    try {
      var u = new URL(urlString, win.location.href);
      var h = u.hostname || "";
      if (h !== "douyin.com" && h.slice(-11) !== ".douyin.com" && h !== "iesdouyin.com" && h.slice(-14) !== ".iesdouyin.com") return false;
      return /\/(?:aweme|feed|search|detail|favorite|related|post)\//i.test(u.pathname);
    } catch (e) { return false; }
  }

  function chapterIdFromText(value) {
    if (typeof value !== "string") return null;
    var m = value.match(/\/(?:video|note)\/(\d{8,})/);
    if (m) return m[1];
    if (/^\d{8,}$/.test(value)) return value;
    return null;
  }

  function chapterVideoSourceKeys(v) {
    var out = {};
    var list = [];
    try {
      if (v.currentSrc) list.push(v.currentSrc);
      if (v.src && v.src !== v.currentSrc) list.push(v.src);
    } catch (e) {}
    for (var i = 0; i < list.length; i++) {
      try {
        var u = new URL(list[i], win.location.href);
        if (u.pathname && u.pathname.length > 8) out["path:" + u.pathname] = 1;
        var vid = u.searchParams.get("video_id");
        if (vid) out["id:" + vid] = 1;
      } catch (e) {}
    }
    return out;
  }

  /**
   * 严格匹配当前视频的章节记录，宁可不跳也不误跳：
   * 1) 优先用明确的 aweme_id：当前视频卡片 data-e2e-vid / 当前播放容器 / 页面 /video/<id> / 播放 URL 的 video_id；
   *    拿到 id 后只查该 id，查不到直接返回 null（绝不借时长或其它视频的记录）。
   * 2) 没有明确 id 时，只按播放地址 path（play_addr 的 url_list）精确匹配；仍无则 null。
   * 去掉了「按视频时长唯一匹配」的兜底：不同视频恰好时长相近时会误跳到别的视频的营销章节。
   */
  function chapterResolveRecord(v) {
    if (!v) return null;
    var sig = chapterRecordsVersion + "|" + String(win.location && win.location.pathname || "") + "|" + String(v.currentSrc || v.src || "") + "|" + String(v.duration || "");
    if (chapterVideoCache) {
      var cached = chapterVideoCache.get(v);
      if (cached && cached.sig === sig && Date.now() - cached.at < 2000) return cached.record;
    }
    var ids = [];
    try {
      if (v.closest) {
        var wrap = v.closest("[data-e2e-vid]");
        if (wrap) { var a = wrap.getAttribute("data-e2e-vid"); if (a) ids.push(String(a)); }
      }
    } catch (e) {}
    try {
      var act = doc.querySelector('[data-e2e="feed-active-video"]');
      if (act) {
        var cur = act;
        for (var d = 0; cur && d < 4; cur = cur.parentElement, d++) {
          if (cur.getAttribute) {
            var vv = cur.getAttribute("data-e2e-vid");
            if (vv) { ids.push(String(vv)); break; }
          }
        }
      }
    } catch (e) {}
    try {
      var pageId = chapterIdFromText(String(win.location.pathname || "") + String(win.location.search || ""));
      if (pageId) ids.push(pageId);
    } catch (e) {}
    try {
      if (v.currentSrc) {
        var u = new URL(v.currentSrc, win.location.href);
        var qid = u.searchParams.get("video_id");
        if (qid && /^\d{8,}$/.test(qid)) ids.push(qid);
      }
    } catch (e) {}
    var record = null;
    for (var i = 0; i < ids.length; i++) {
      if (chapterRecords[ids[i]]) { record = chapterRecords[ids[i]]; break; }
    }
    // 有明确 aweme_id 但本视频没有章节记录：直接不跳，绝不用别的视频记录兜底
    if (!record && !ids.length) {
      var keys = chapterVideoSourceKeys(v);
      var keyNames = Object.keys(keys);
      if (keyNames.length) {
        for (var j = 0; j < chapterRecordIds.length; j++) {
          var rec = chapterRecords[chapterRecordIds[j]];
          if (!rec) continue;
          var hit = false;
          for (var k = 0; k < keyNames.length; k++) if (rec.sources && rec.sources[keyNames[k]]) { hit = true; break; }
          if (hit) { record = rec; break; }
        }
      }
    }
    if (chapterVideoCache) { try { chapterVideoCache.set(v, { sig: sig, at: Date.now(), record: record }); } catch (e) {} }
    return record;
  }

  var CHAPTER_TOAST_CSS =
    "#dy-rf-chapter-toast{position:fixed;right:14px;bottom:76px;z-index:2147483647;display:flex;align-items:center;gap:10px;" +
    "width:max-content;max-width:min(430px,calc(100vw - 24px));background:rgba(28,30,37,.82);backdrop-filter:blur(6px);" +
    "color:#F2F3F5;padding:9px 10px 9px 12px;border:1px solid rgba(255,255,255,.12);border-left:3px solid #FF7D00;border-radius:6px;" +
    "font:12px system-ui,-apple-system,'Microsoft YaHei',sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.48);" +
    "pointer-events:none;opacity:0;transition:opacity .18s,background .16s,border-left-color .18s}" +
    "\n#dy-rf-chapter-toast.show{opacity:1;pointer-events:auto}" +
    "\n#dy-rf-chapter-toast.show:hover{background:rgba(28,30,37,.94)}" +
    "\n#dy-rf-chapter-toast.manual{border-left-color:#165DFF}" +
    "\n#dy-rf-chapter-toast.skipped{border-left-color:#38C793}" +
    "\n#dy-rf-chapter-toast .ct-count{width:34px;height:34px;flex:none;border-radius:50%;border:1.5px solid #FF7D00;" +
    "background:#FF7D00;color:#1D2129;display:flex;align-items:center;justify-content:center;" +
    "font:600 12px 'DIN Alternate','Bahnschrift','SF Mono',Consolas,system-ui,sans-serif;font-variant-numeric:tabular-nums}" +
    "\n#dy-rf-chapter-toast .ct-body{flex:1;min-width:0}" +
    "\n#dy-rf-chapter-toast .ct-title{font-size:12.5px;font-weight:600;line-height:17px;color:#fff;white-space:nowrap}" +
    "\n#dy-rf-chapter-toast .ct-sub{margin-top:2px;font-size:10.5px;line-height:15px;color:#A3AAB8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}" +
    "\n#dy-rf-chapter-toast .ct-bar{margin-top:6px;height:2px;background:rgba(255,255,255,.14);border-radius:1px;overflow:hidden}" +
    "\n#dy-rf-chapter-toast .ct-bar i{display:block;height:100%;background:#FF7D00;transition:width .35s linear}" +
    "\n#dy-rf-chapter-toast .ct-acts{display:flex;align-items:center;gap:5px;flex:none}" +
    "\n#dy-rf-chapter-toast .ct-btn{border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#F2F3F5;" +
    "border-radius:4px;padding:5px 8px;font-size:10.5px;line-height:15px;white-space:nowrap;cursor:pointer;font-family:inherit}" +
    "\n#dy-rf-chapter-toast .ct-btn:hover{background:rgba(255,255,255,.14)}" +
    "\n#dy-rf-chapter-toast .ct-btn:focus-visible{outline:2px solid #FFA23A;outline-offset:2px}" +
    "\n#dy-rf-chapter-toast .ct-btn.primary{background:#FF7D00;border-color:#FF7D00;color:#1D2129;font-weight:600}" +
    "\n#dy-rf-chapter-toast .ct-btn.primary:hover{background:#FFA23A}" +
    "\n#dy-rf-chapter-toast .ct-btn.ghost{border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);" +
    "color:#F2F3F5;font-size:14px;line-height:1;padding:4px 7px;border-radius:4px}" +
    "\n#dy-rf-chapter-toast.notice .ct-count,#dy-rf-chapter-toast.notice .ct-bar{display:none}" +
    "\n#dy-rf-chapter-toast.in-panel{right:auto;bottom:88px;left:50%;transform:translateX(-50%)}";
  function ensureChapterToastStyle() {
    if (el("dy-rf-chapter-toast-style")) return;
    try {
      var s = doc.createElement("style");
      s.id = "dy-rf-chapter-toast-style";
      s.textContent = CHAPTER_TOAST_CSS;
      (doc.head || doc.documentElement).appendChild(s);
    } catch (e) {}
  }
  function hideChapterToast() {
    if (chapterToastTimer) { clearTimeout(chapterToastTimer); chapterToastTimer = null; }
    if (chapterToastPosTimer) { clearInterval(chapterToastPosTimer); chapterToastPosTimer = null; }
    if (chapterCountdownTimer) { clearTimeout(chapterCountdownTimer); chapterCountdownTimer = null; }
    chapterFinishCountdownAction = null;
    chapterToastMode = "";
    chapterToastInfo = null;
    chapterToastAction = null;
    chapterToastVideo = null;
    try { var t = el("dy-rf-chapter-toast"); if (t) t.className = ""; } catch (e) {}
  }
  /** 视频区域矩形（全屏取全屏元素，普通取 video 元素本身） */
  function chapterToastAnchorRect(v) {
    try {
      var fs = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (fs && fs.getBoundingClientRect) {
        var fr = fs.getBoundingClientRect();
        if (fr && fr.width > 0 && fr.height > 0) return fr;
      }
      var tv = v || activeVideoEl();
      if (tv && tv.getBoundingClientRect) {
        var vr = tv.getBoundingClientRect();
        if (vr && vr.width > 0 && vr.height > 0) return vr;
      }
    } catch (e) {}
    return null;
  }
  /** 计算视频右下角坐标并严格限制在视频区域内；避开底部控制条/进度条（约 72px） */
  function chapterToastCoords(r, tw, th) {
    var margin = 12;
    var bottomPad = r.height >= 240 ? 72 : margin;
    var maxLeft = Math.max(r.left + margin, r.right - tw - margin);
    var maxTop = Math.max(r.top + margin, r.bottom - th - margin);
    var left = Math.min(maxLeft, Math.max(r.left + margin, r.right - tw - margin));
    var top = Math.min(maxTop, Math.max(r.top + margin, r.bottom - th - bottomPad));
    return { left: left, top: top };
  }
  function positionChapterToast() {
    try {
      var t = el("dy-rf-chapter-toast");
      if (!t || t.className.indexOf("show") === -1) return;
      // 设置面板打开时交给 .in-panel 样式（水平居中、贴在面板下部），不按视频坐标计算
      if (el("dy-rf-panel")) {
        t.style.left = "";
        t.style.top = "";
        t.style.right = "";
        t.style.bottom = "";
        t.style.maxWidth = "";
        return;
      }
      var r = chapterToastAnchorRect(chapterToastVideo || activeVideoEl());
      if (!r) return;
      var t = el("dy-rf-chapter-toast");
      if (t) t.style.maxWidth = Math.min(430, Math.max(140, r.width - 24)) + "px";
      var tr = t.getBoundingClientRect();
      var tw = tr.width || t.offsetWidth || 296;
      var th = tr.height || t.offsetHeight || 40;
      var pos = chapterToastCoords(r, tw, th);
      t.style.left = Math.round(pos.left) + "px";
      t.style.top = Math.round(pos.top) + "px";
      t.style.right = "auto";
      t.style.bottom = "auto";
    } catch (e) {}
  }
  var chapterCountdownTimer = null;
  var chapterFinishCountdownAction = null;
  var chapterToastMode = "";
  var chapterToastInfo = null;

  /** 只在视频右下角显示纯提示 + 关闭按钮（不触发撤销/跳过） */
  function showChapterNotice(text, ms) {
    try {
      hideChapterToast();
      ensureChapterToastStyle();
      var t = el("dy-rf-chapter-toast");
      if (!t) {
        t = doc.createElement("div");
        t.id = "dy-rf-chapter-toast";
        (doc.body || doc.documentElement).appendChild(t);
      }
      t.className = "notice";
      t.textContent = "";
      var body = doc.createElement("div");
      body.className = "ct-body";
      var title = doc.createElement("div");
      title.className = "ct-title";
      title.textContent = text;
      body.appendChild(title);
      var closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "ct-btn ghost";
      closeBtn.textContent = "×";
      closeBtn.title = "关闭提示";
      closeBtn.setAttribute("aria-label", "关闭提示");
      closeBtn.addEventListener("click", function (e) {
        try { if (e && e.stopPropagation) e.stopPropagation(); } catch (e2) {}
        hideChapterToast();
      }, false);
      var acts = doc.createElement("div");
      acts.className = "ct-acts";
      acts.appendChild(closeBtn);
      t.appendChild(body);
      t.appendChild(acts);
      t.className = el("dy-rf-panel") ? "notice show in-panel" : "notice show";
      if (el("dy-rf-panel")) { var bodyEl = doc.body || doc.documentElement; if (bodyEl && bodyEl.appendChild) bodyEl.appendChild(t); }
      positionChapterToast();
      if (chapterToastPosTimer) clearInterval(chapterToastPosTimer);
      chapterToastPosTimer = setInterval(positionChapterToast, 300);
      if (chapterToastTimer) clearTimeout(chapterToastTimer);
      chapterToastTimer = setTimeout(hideChapterToast, ms || 2500);
    } catch (e) { try { showToast(text); } catch (e2) {} }
  }

  /** 记录一次章节跳过统计与最近明细（GM 持久化，最多留 30 条） */
  function chapterRecordSkip(info, mode) {
    try {
      if (!isObj(info)) return;
      var st = gv(KEY.chapterStats, { total: 0, savedMs: 0, recent: [] });
      if (!isObj(st)) st = { total: 0, savedMs: 0, recent: [] };
      st.total = (Number(st.total) || 0) + 1;
      var saved = Math.max(0, (chapterNum(info.end) || 0) - (chapterNum(info.start) || 0));
      st.savedMs = (Number(st.savedMs) || 0) + saved;
      var recent = Array.isArray(st.recent) ? st.recent : [];
      recent.unshift({ ts: Date.now(), id: String(info.id || ""), label: String(info.label || ""), start: chapterNum(info.start) || 0, end: chapterNum(info.end) || 0, mode: mode, tier: String(info.tier || "A") });
      if (recent.length > 30) recent = recent.slice(0, 30);
      st.recent = recent;
      sv(KEY.chapterStats, st);
    } catch (e) {}
  }

  /** 真正把播放位置跳到章节结尾；fromManual=true 表示用户手动点的「跳过」 */
  function chapterDoSkip(v, key, cur, target, fromManual, info) {
    try {
      if (chapterSkipTimes) { try { chapterSkipTimes.set(v, { key: key, at: Date.now() }); } catch (e) {} }
      v.currentTime = target;
      chapterRecordSkip(info || chapterToastInfo, fromManual ? "手动" : "倒计时");
      log("营销章节：已跳过 " + key + "（" + cur.toFixed(1) + "s → " + target.toFixed(1) + "s，" + (fromManual ? "手动" : "倒计时自动") + "）");
      if (fromManual) {
        showChapterNotice("已跳过营销章节", 2500);
      } else {
        showChapterSkipToast(v, key, cur, "skipped", target, null);
      }
    } catch (e) { warn("营销章节：跳转失败", e); }
  }

  /**
   * 三种提示（都在视频区域右下角，带「×」关闭按钮）：
   * - countdown：进入营销章节先提示并 3 秒倒计时，「立即跳过」可提前跳；倒计时结束无操作自动跳；
   * - manual：用户此前撤销过该章节，只提示「检测到营销章节 [跳过]」，不再倒计时/自动跳；
   * - skipped：倒计时结束或立即跳过后，显示「已跳过营销章节 [撤销跳过]」，撤销后转为 manual 模式。
   */
  function showChapterSkipToast(v, key, prevTime, mode, target, info) {
    try {
      hideChapterToast();
      chapterToastVideo = v;
      chapterToastMode = mode;
      chapterToastInfo = info || null;
      var countdownAction = null;
      if (mode === "countdown") {
        countdownAction = function (auto) {
          if (chapterToastAction !== countdownAction) return;
          chapterDoSkip(v, key, prevTime, target, false);
        };
        chapterToastAction = countdownAction;
        chapterFinishCountdownAction = function () { if (chapterToastAction === countdownAction) countdownAction(true); };
      } else if (mode === "manual") {
        chapterToastAction = function () {
          if (chapterPromptShown) { try { chapterPromptShown.delete(v); } catch (e) {} }
          chapterDoSkip(v, key, prevTime, target, true);
        };
      } else {
        chapterToastAction = function () {
          try {
            chapterManualKeys[key] = 1;
            svLimited(KEY.chapterManual, Object.keys(chapterManualKeys), 100);
            if (chapterPromptShown) { try { chapterPromptShown.delete(v); } catch (e) {} }
            if (v && isFinite(prevTime)) v.currentTime = prevTime;
            log("营销章节：已撤销跳过 " + key + "，回到 " + prevTime.toFixed(1) + "s（之后仅提示不自动跳）");
            showChapterNotice("已撤销 · 仅提示", 2200);
          } catch (e) { warn("撤销跳过失败", e); }
          hideChapterToast();
        };
      }
      ensureChapterToastStyle();
      try { var gt = el("dy-rf-toast"); if (gt) gt.className = ""; } catch (e) {}
      var t = el("dy-rf-chapter-toast");
      if (!t) {
        t = doc.createElement("div");
        t.id = "dy-rf-chapter-toast";
        (doc.body || doc.documentElement).appendChild(t);
      }
      t.textContent = "";
      var delay = chapterSkipDelay();
      var startMs = info && chapterNum(info.start) !== null ? chapterNum(info.start) : 0;
      var endMs = info && chapterNum(info.end) !== null ? chapterNum(info.end) : (target ? Math.round(target * 1000) : 0);
      var rangeText = chapterFmtSec(startMs) + "-" + chapterFmtSec(endMs);
      var full = Math.max(1, delay || 3);

      // B1：34px 实心橙圆黑字秒数 + 两行文案与贴底细进度条 + 三按钮
      var count = doc.createElement("div");
      count.className = "ct-count";
      count.textContent = (mode === "countdown" ? delay : "3") + "s";

      var body = doc.createElement("div");
      body.className = "ct-body";
      var title = doc.createElement("div");
      title.className = "ct-title";
      title.textContent = mode === "skipped" ? "已跳过营销章节" : "检测到营销章节";
      var sub = doc.createElement("div");
      sub.className = "ct-sub";
      sub.textContent = mode === "skipped" ? "撤销后仅提示 · " + rangeText
        : mode === "manual" ? "仅提示不自动跳 · " + rangeText
        : delay + "s 后自动跳过 · " + rangeText;
      var bar = doc.createElement("div");
      bar.className = "ct-bar";
      var barFill = doc.createElement("i");
      barFill.style.width = (mode === "skipped" ? 0 : 100) + "%";
      bar.appendChild(barFill);
      body.appendChild(title);
      body.appendChild(sub);
      body.appendChild(bar);

      var acts = doc.createElement("div");
      acts.className = "ct-acts";
      var btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ct-btn primary";
      btn.textContent = mode === "skipped" ? "撤销" : "立即跳过";
      btn.addEventListener("click", function (e) {
        try { if (e && e.stopPropagation) e.stopPropagation(); } catch (e2) {}
        if (chapterToastAction) chapterToastAction();
      }, false);
      acts.appendChild(btn);
      var igBtn = doc.createElement("button");
      igBtn.type = "button";
      igBtn.className = "ct-btn";
      igBtn.textContent = "不跳过视频";
      igBtn.title = "本视频不再提示与跳过（加入章节跳过例外）";
      igBtn.addEventListener("click", function (e) {
        try { if (e && e.stopPropagation) e.stopPropagation(); } catch (e2) {}
        try { chapterAddIgnoreId(info && info.id ? info.id : (chapterToastInfo && chapterToastInfo.id)); } catch (e2) {}
        hideChapterToast();
        showChapterNotice("已加入例外", 2200);
      }, false);
      acts.appendChild(igBtn);
      var closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "ct-btn ghost";
      closeBtn.textContent = "×";
      closeBtn.title = "关闭提示";
      closeBtn.setAttribute("aria-label", "关闭提示");
      closeBtn.addEventListener("click", function (e) {
        try { if (e && e.stopPropagation) e.stopPropagation(); } catch (e2) {}
        // 关闭只收起本次提示、取消倒计时；手动提示本次停留不再反复弹出（离开区间后可再提示）
        if (mode !== "skipped" && chapterPromptShown) { try { chapterPromptShown.set(v, key); } catch (e2) {} }
        hideChapterToast();
      }, false);
      acts.appendChild(closeBtn);

      t.appendChild(count);
      t.appendChild(body);
      t.appendChild(acts);
      t.setAttribute("aria-live", "polite");
      t.className = el("dy-rf-panel") ? mode + " show in-panel" : mode + " show";
      if (el("dy-rf-panel")) { var bodyEl = doc.body || doc.documentElement; if (bodyEl && bodyEl.appendChild) bodyEl.appendChild(t); }
      positionChapterToast();
      if (chapterToastPosTimer) clearInterval(chapterToastPosTimer);
      chapterToastPosTimer = setInterval(positionChapterToast, 300);
      if (chapterToastTimer) clearTimeout(chapterToastTimer);
      chapterToastTimer = setTimeout(hideChapterToast, mode === "skipped" ? 5000 : Math.max(6000, chapterSkipDelay() * 1000 + 2000));
      if (mode === "countdown" && countdownAction) {
        var tick = function (left) {
          if (chapterToastAction !== countdownAction) return;
          try {
            var cv = chapterNum(v.currentTime);
            var rend = info && info.end ? info.end : (v.duration || 0) * 1000;
            if (cv === null || cv * 1000 < info.start - 120 || (rend > info.start && cv * 1000 >= rend - 80)) {
              hideChapterToast();
              return;
            }
          } catch (e) {}
          if (left <= 0) { countdownAction(true); return; }
          count.textContent = left + "s";
          sub.textContent = left + "s 后自动跳过 · " + rangeText;
          barFill.style.width = Math.round(left / full * 100) + "%";
          chapterCountdownTimer = setTimeout(function () { tick(left - 1); }, 1000);
        };
        tick(chapterSkipDelay());
      }
    } catch (e) {
      try { showToast("已跳过营销章节"); } catch (e2) {}
    }
  }

  function chapterCheckVideo(v) {
    try {
      if (!isChapterSkipEnabled() || !v || v.readyState < 1) return;
      var rec = chapterResolveRecord(v);
      if (!rec || !rec.ranges || !rec.ranges.length) return;
      if (chapterIsIgnored(rec)) return;
      var cur = chapterNum(v.currentTime);
      if (cur === null) return;
      var curMs = cur * 1000;
      var matched = false;
      for (var i = 0; i < rec.ranges.length; i++) {
        var r = rec.ranges[i];
        var end = r.end;
        var openEnded = end === null;
        if (openEnded) {
          var durMs = chapterNum(rec.duration);
          if (durMs !== null && durMs > 0) end = durMs;
          if (end === null && chapterNum(v.duration) !== null) end = v.duration * 1000;
          // 末章收缩 ~1.2s 防跳多（时间戳偏移会把正片头一起跳掉），且不能小于 start
          if (end !== null) end = Math.max(r.start, end - CHAPTER_TAIL_SHRINK_MS);
        }
        if (end === null || !(end > r.start) || end - r.start < CHAPTER_MIN_MS) continue;
        if (curMs < r.start - 120 || curMs >= end - 80) continue;
        matched = true;
        var key = rec.id + ":" + r.index;
        var endSec = end / 1000;
        var vDur = chapterNum(v.duration);
        var maxSec = vDur !== null && vDur > 0 ? Math.max(0, vDur - 0.01) : Infinity;
        var target = Math.min(endSec + 0.08, maxSec);
        if (!isFinite(target) || target <= cur + 0.005) return;
        if (chapterPromptShown && chapterPromptShown.get(v) === key) return;
        if (chapterPromptShown) { try { chapterPromptShown.set(v, key); } catch (e) {} }
        var delay = chapterSkipDelay();
        var tier = r.tier === "B" ? "B" : "A";
        var info = { start: r.start, end: end, label: r.label, id: rec.id, tier: tier, reason: r.reason || "" };
        if (tier === "B" || chapterManualKeys[key] || !delay) {
          log("营销章节：检测到营销章节（" + (tier === "B" ? "Tier B " + info.reason + "，仅提示" : "仅提示，不自动跳") + "）" + key);
          showChapterSkipToast(v, key, cur, "manual", target, info);
        } else {
          log("营销章节：检测到营销章节（" + delay + "s 后自动跳过，Tier A " + info.reason + "）" + key);
          showChapterSkipToast(v, key, cur, "countdown", target, info);
        }
        return;
      }
      if (!matched && chapterPromptShown) { try { chapterPromptShown.delete(v); } catch (e) {} }
    } catch (e) {}
  }

  function chapterBindVideo(v) {
    if (!v || typeof v.addEventListener !== "function") return;
    if (chapterAttachedVideos) {
      if (chapterAttachedVideos.has(v)) return;
      try { chapterAttachedVideos.add(v); } catch (e) { return; }
    } else {
      if (chapterAttachedFallback.indexOf(v) !== -1) return;
      chapterAttachedFallback.push(v);
    }
    var handler = function () { try { chapterCheckVideo(v); } catch (e) {} };
    var evs = ["timeupdate", "loadedmetadata", "durationchange", "play", "seeking"];
    for (var i = 0; i < evs.length; i++) {
      try { v.addEventListener(evs[i], handler, { passive: true }); } catch (e) {}
    }
    if (v.paused === false) chapterCheckVideo(v);
  }

  /** 把章节时间区间（毫秒）换算成进度条百分比段；纯计算便于自测 */
  function chapterComputeSegments(rec, totalMs) {
    var out = [];
    if (!rec || !rec.ranges || !totalMs || totalMs <= 0) return out;
    for (var i = 0; i < rec.ranges.length; i++) {
      var r = rec.ranges[i];
      var end = r.end;
      if (end === null) {
        var durMs = chapterNum(rec.duration);
        end = durMs !== null && durMs > 0 ? durMs : totalMs;
      }
      if (!(end > r.start)) continue;
      var left = Math.max(0, Math.min(100, r.start / totalMs * 100));
      var width = Math.max(0, Math.min(100 - left, (end - r.start) / totalMs * 100));
      if (width > 0) out.push({ left: left, width: width, start: r.start, end: end, index: r.index, label: r.label || "", tier: r.tier === "B" ? "B" : "A", reason: r.reason || "", openEnded: r.end === null });
    }
    return out;
  }

  /** 在播放器进度条上用橙色小段标出当前视频的营销章节时间段（不改播放器自身逻辑） */
  function chapterRenderProgressBar(v) {
    try {
      if (!v || !v.closest) return;
      var player = v.closest(".xgplayer") || v.closest('[data-e2e="player-container"]');
      if (!player) return;
      var prog = player.querySelector(".xgplayer-progress") || player.querySelector(".xgplayer-progress-outer");
      if (!prog) return;
      var rec = isChapterSkipEnabled() ? chapterResolveRecord(v) : null;
      if (rec && chapterIsIgnored(rec)) rec = null;
      var vDur = chapterNum(v.duration);
      var igLists = chapterIgnoredLists();
      var sig = rec ? rec.sig + "|" + vDur + "|" + Object.keys(chapterManualKeys).length + "|" + igLists.ids.length + ":" + igLists.authors.length : "off";
      if (chapterBarCache) {
        var cached = chapterBarCache.get(prog);
        if (cached && cached.sig === sig) return;
      }
      var old = prog.querySelector(".dy-rf-chapter-bar");
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (chapterBarCache) { try { chapterBarCache.set(prog, { sig: sig }); } catch (e) {} }
      if (!rec || !rec.ranges || !rec.ranges.length) return;
      var totalMs = vDur !== null && vDur > 0 ? vDur * 1000 : chapterNum(rec.duration);
      if (!totalMs || totalMs <= 0) return;
      var box = doc.createElement("div");
      box.className = "dy-rf-chapter-bar";
      box.style.cssText = "position:absolute;left:0;top:5px;width:100%;height:3px;pointer-events:none;z-index:3";
      try {
        if (win.getComputedStyle && win.getComputedStyle(prog).position === "static") prog.style.position = "relative";
      } catch (e) {}
      var segs = chapterComputeSegments(rec, totalMs);
      for (var i = 0; i < segs.length; i++) {
        (function (s) {
          var seg = doc.createElement("div");
          seg.className = "dy-rf-chapter-seg";
          var soft = s.tier === "B";
          var segEnd = s.openEnded ? Math.max(s.start, s.end - CHAPTER_TAIL_SHRINK_MS) : s.end;
          seg.style.cssText = "position:absolute;top:0;height:100%;left:" + s.left.toFixed(3) + "%;width:" + s.width.toFixed(3) + "%;"
            + (soft ? "background:rgba(255,125,0,.22);border:1px solid #ff7d00;box-sizing:border-box;opacity:.95;"
                   : "background:#ff7d00;border-radius:2px;opacity:.9;")
            + "pointer-events:auto;cursor:pointer";
          seg.setAttribute("title", "营销章节" + (soft ? "（软广/待确认" + (s.reason ? "：" + s.reason : "") + "）" : "")
            + " " + chapterFmtSec(s.start) + "–" + chapterFmtSec(segEnd) + (s.label ? "：" + s.label : "") + "（点击跳过，拖动进度条不受影响）");
          // 区分真点击和拖动进度条：pointerdown 不拦截播放器，只有无位移抬起才视为点击跳过
          var downX = null, moved = false, handledAt = 0;
          seg.addEventListener("pointerdown", function (e) {
            try { downX = e && e.clientX; moved = false; } catch (e2) {}
          }, false);
          seg.addEventListener("pointermove", function (e) {
            try { if (downX !== null && Math.abs(e.clientX - downX) > 6) moved = true; } catch (e2) {}
          }, false);
          seg.addEventListener("pointerup", function (e) {
            try {
              var x0 = downX; downX = null;
              if (x0 === null || moved || (e && e.button !== undefined && e.button !== 0)) return;
              if (e && e.stopPropagation) e.stopPropagation();
              handledAt = Date.now();
              var dur = chapterNum(v.duration);
              var maxSec = dur !== null && dur > 0 ? Math.max(0, dur - 0.01) : Infinity;
              var target = Math.min(segEnd / 1000 + 0.08, maxSec);
              var curNow = chapterNum(v.currentTime);
              if (curNow !== null && isFinite(target) && target > curNow + 0.005) {
                if (chapterPromptShown) chapterPromptShown.delete(v);
                chapterDoSkip(v, rec.id + ":" + s.index, curNow, target, true, { start: s.start, end: segEnd, label: s.label, id: rec.id, tier: s.tier, reason: s.reason });
              }
            } catch (e2) {}
          }, false);
          seg.addEventListener("click", function (e) {
            // 真点击已在 pointerup 处理；阻止之后冒泡到播放器重复 seek。拖动产生的 click 不拦截。
            if (handledAt && Date.now() - handledAt < 300) {
              try { if (e && e.stopPropagation) e.stopPropagation(); if (e && e.preventDefault) e.preventDefault(); } catch (e2) {}
              handledAt = 0;
            }
          }, false);
          box.appendChild(seg);
        })(segs[i]);
      }
      if (box.children.length) prog.appendChild(box);
    } catch (e) {}
  }

  function chapterClearAllBars() {
    try {
      var bars = doc.querySelectorAll ? doc.querySelectorAll(".dy-rf-chapter-bar") : [];
      for (var i = 0; i < bars.length; i++) if (bars[i].parentNode) bars[i].parentNode.removeChild(bars[i]);
      if (chapterBarCache) {
        try { chapterBarCache = new WeakMap(); } catch (e) { chapterBarCache = null; }
      }
    } catch (e) {}
  }

  function chapterTick() {
    try {
      if (!isChapterSkipEnabled()) { chapterClearAllBars(); return; }
      var list = doc.querySelectorAll ? doc.querySelectorAll("video") : [];
      for (var i = 0; i < list.length; i++) {
        var v = list[i];
        chapterBindVideo(v);
        if (!v.paused && !v.ended) chapterCheckVideo(v);
        chapterRenderProgressBar(v);
      }
    } catch (e) {}
  }

  /* ---------------- fetch hook ---------------- */

  var rawFetchRef = null;

  function installFetchHook() {
    if (typeof win.fetch !== "function" || win.fetch.__dyHooked) return;
    var rawFetch = win.fetch;
    rawFetchRef = rawFetch;
    var hooked = function (input, init) {
      var req = null;
      try { req = captureFetchRequest(input, init); } catch (e) { req = null; }
      var meta = req ? classify(req.url) : null;
      var rules = getRules();
      // 所有用户主页列表不过滤（避免整页被移空导致无限逐页加载），只按需收集章节数据
      var wantFilter = !!(meta && meta.scope !== "xhr-userHome" && filterEnabled() && rules.length);
      var wantChapter = isChapterSkipEnabled() && !!req && isChapterApiUrl(req.url);
      if (!wantFilter && !wantChapter) return rawFetch.apply(this, arguments);
      return rawFetch.apply(this, arguments).then(function (response) {
        if (wantFilter) return processFetchResponse(meta, req, response, rules);
        return processChapterFetchResponse(response);
      });
    };
    try {
      hooked.__dyHooked = true;
      if (typeof rawFetch.toString === "function") hooked.toString = rawFetch.toString.bind(rawFetch);
    } catch (e) {}
    try { win.fetch = hooked; } catch (e) {}
    if (win.fetch !== hooked) {
      try { Object.defineProperty(win, "fetch", { value: hooked, configurable: true, writable: true }); } catch (e) {}
    }
  }

  /** 仅收集章节数据（过滤器关闭/未分类接口走这里）：clone 后扫描，不消费页面要读的响应 */
  function processChapterFetchResponse(response) {
    try {
      if (!response || typeof response.clone !== "function") return response;
      var ct = response.headers && response.headers.get ? response.headers.get("content-type") || "" : "";
      if (ct && ct.indexOf("json") === -1 && ct.indexOf("text") === -1) return response;
      response.clone().text().then(function (t) {
        if (t && t.indexOf("ad_chapter_index_list") !== -1) collectChaptersFromText(t);
      }).catch(function () {});
    } catch (e) {}
    return response;
  }

  async function processFetchResponse(meta, req, response, rules) {
    var originalText = null;
    var consumed = false;
    try {
      if (!response || typeof response.text !== "function") return response;
      // 只处理 JSON / 文本响应，避免消费图片、视频等二进制 body
      var ct = response.headers && response.headers.get ? response.headers.get("content-type") || "" : "";
      if (ct && ct.indexOf("json") === -1 && ct.indexOf("text") === -1 && ct.indexOf("javascript") === -1) return response;

      // 优先命中上一页处理完后预取的下一页（按 scope + 请求游标 + 稳定参数匹配）
      var cached = cacheTake(cacheKeyFor(meta, req.cursor, req));
      if (cached) {
        consumed = true;
        try { if (typeof cached.text === "string" && cached.text.indexOf("ad_chapter_index_list") !== -1) collectChaptersFromText(cached.text); } catch (e) {}
        addStats(cached.hits || []);
        report(meta, { removed: cached.removed, total: cached.total });
        schedulePrefetch(meta, cached.text, req, rules);
        return buildResponse(response, cached.text);
      }

      consumed = true;
      originalText = await response.text();
      var res = await processResponseAsync(meta, originalText, rules);
      var outText = res.text;
      if (res.removed > 0) {
        // 过滤后数量偏少时，主动向后翻页补齐，避免一屏只剩零星几条
        var refilled = await refillAsync(meta, res, req, rules);
        // 整批被过滤空（tab/feed 无法补页）时暂留 1 条兜底并自动跳过，避免推荐流断档
        outText = ensureNonEmptyBridge(meta, refilled, originalText).text;
        report(meta, res);
        if (mayPrefetch(meta, outText, res.removed)) schedulePrefetch(meta, outText, req, rules);
      }
      return buildResponse(response, outText);
    } catch (e) {
      warn("fetch 响应处理失败", e);
      if (consumed && originalText !== null) {
        try { return buildResponse(response, originalText); } catch (e2) {}
      }
      return response;
    }
  }

  /* ---------------- XHR hook ---------------- */

  var rawXhrOpen = null, rawXhrSend = null, rawXhrSetHeader = null;
  var rawXhrTextDesc = null, rawXhrRespDesc = null;

  function installXHRHook() {
    var X = win.XMLHttpRequest;
    if (!X || !X.prototype || X.prototype.__dyHooked) return;
    var proto = X.prototype;
    rawXhrTextDesc = Object.getOwnPropertyDescriptor(proto, "responseText");
    rawXhrRespDesc = Object.getOwnPropertyDescriptor(proto, "response");
    if (!rawXhrTextDesc || !rawXhrTextDesc.get) return;
    rawXhrOpen = proto.open;
    rawXhrSend = proto.send;
    rawXhrSetHeader = proto.setRequestHeader;

    proto.open = function (method, url) {
      try {
        this.__dyReq = { url: String(url), method: String(method || "GET").toUpperCase(), headers: {}, body: null, cursor: "0" };
      } catch (e) {}
      return rawXhrOpen.apply(this, arguments);
    };
    proto.setRequestHeader = function (k, v) {
      try { if (this.__dyReq) this.__dyReq.headers[String(k)] = String(v); } catch (e) {}
      return rawXhrSetHeader.apply(this, arguments);
    };
    proto.send = function (body) {
      var req = this.__dyReq;
      if (req) {
        req.body = (body !== undefined && body !== null) ? String(body) : null;
        try { req.cursor = reqCursor(req.url, req.body); } catch (e) {}
      }
      try { installXhrInstanceHook(this, req); } catch (e) { warn("XHR hook 安装失败", e); }
      return rawXhrSend.apply(this, arguments);
    };
    proto.__dyHooked = true;
  }

  function installXhrInstanceHook(xhr, req) {
    if (!req || xhr.__dyInstalled) return;
    var meta = classify(req.url);
    var filterOn = !!(meta && meta.scope !== "xhr-userHome" && filterEnabled() && getRules().length);
    var chapterOn = isChapterSkipEnabled() && isChapterApiUrl(req.url);
    if (!filterOn && !chapterOn) return;
    xhr.__dyInstalled = true;
    var state = { rawKey: null, outText: null, rawObj: null, outObj: null };

    function filteredText(raw) {
      if (typeof raw !== "string" || raw === "") return raw;
      if (state.rawKey === raw) return state.outText;
      var out = raw;
      try {
        if (filterOn) {
          var cached = cacheTake(cacheKeyFor(meta, req.cursor, req));
          if (cached) {
            try { if (typeof cached.text === "string" && cached.text.indexOf("ad_chapter_index_list") !== -1) collectChaptersFromText(cached.text); } catch (e) {}
            addStats(cached.hits || []);
            report(meta, { removed: cached.removed, total: cached.total });
            out = cached.text;
            schedulePrefetch(meta, cached.text, req, getRules());
          } else {
            var rules = getRules();
            var res = processResponseSync(meta, raw, rules);
            if (res.removed > 0) {
              res = refillSync(meta, res, req, rules);
              res = ensureNonEmptyBridge(meta, res, raw);
              report(meta, res);
              if (mayPrefetch(meta, res.text, res.removed)) schedulePrefetch(meta, res.text, req, rules);
            }
            out = res.text;
          }
        } else if (chapterOn && raw.indexOf("ad_chapter_index_list") !== -1) {
          collectChaptersFromText(raw);
        }
      } catch (e) {
        warn("XHR 响应处理失败", e);
        out = raw;
      }
      state.rawKey = raw;
      state.outText = out;
      return out;
    }

    // 在 send() 时就改写实例 getter：同步 XHR 也能拦截，且不依赖页面何时注册回调
    try {
      Object.defineProperty(xhr, "responseText", {
        configurable: true,
        enumerable: true,
        get: function () {
          var raw;
          try { raw = rawXhrTextDesc.get.call(xhr); } catch (e) { return ""; }
          try { return filteredText(raw); } catch (e) { return raw; }
        }
      });
    } catch (e) { warn("XHR responseText 改写失败", e); }

    if (rawXhrRespDesc && rawXhrRespDesc.get) {
      try {
        Object.defineProperty(xhr, "response", {
          configurable: true,
          enumerable: true,
          get: function () {
            var v;
            try { v = rawXhrRespDesc.get.call(xhr); } catch (e) { return null; }
            try {
              if (typeof v === "string") return filteredText(v);
              if (v && typeof v === "object" && xhr.responseType === "json") {
                if (state.rawObj === v) return state.outObj;
                var rawStr = JSON.stringify(v);
                var outStr = filteredText(rawStr);
                var outObj = v;
                if (outStr !== rawStr) {
                  try { outObj = JSON.parse(outStr); } catch (e) { outObj = v; }
                }
                state.rawObj = v;
                state.outObj = outObj;
                return outObj;
              }
            } catch (e) { warn("XHR response 处理失败", e); }
            return v;
          }
        });
      } catch (e) { warn("XHR response 改写失败", e); }
    }
  }

  /* =======================================================================
   * 5. 设置面板（原生 DOM，无外部依赖）
   *
   * 交互层说明：抖音页面常在 document 捕获阶段拦截/吞掉 click，
   * 导致挂在按钮（冒泡阶段）的监听器收不到事件 —— 表现就是「按钮无反应」。
   * 这里把事件委托注册在 window 捕获阶段（事件传播的最外层、最先执行），
   * 并对原生控件做兜底，同时对每次操作给出可见 toast 反馈。
   * ===================================================================== */

  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function uuid() {
    return "dy-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }
  function el(id) { return doc.getElementById(id); }

  // v2.3.7：toast 样式必须独立于设置面板注入：面板没打开过时 toast 若没有样式，会以 position:static 的块挂在 body 末尾
  // （视口下方约 20px），把页面可滚动高度撑大，首页 feed 一滚动整列内容就上移、弹幕被头部遮住。
  var TOAST_CSS = "#dy-rf-toast{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1f2329;color:#fff;padding:9px 18px;border-radius:6px;font-size:13px;box-shadow:0 6px 24px rgba(0,0,0,.3);pointer-events:none;opacity:0;transition:opacity .18s;font-family:system-ui,-apple-system,'Microsoft YaHei',sans-serif}" +
    "\n#dy-rf-toast.show{opacity:1}" +
    "\n#dy-rf-toast.in-panel{top:auto;bottom:88px}";
  function ensureToastStyle() {
    if (el("dy-rf-toast-style")) return;
    var s = doc.createElement("style");
    s.id = "dy-rf-toast-style";
    s.textContent = TOAST_CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }
  var CSS = [
    "#dy-rf-mask{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(8,10,14,.56);backdrop-filter:blur(4px);font-family:'PingFang SC','Microsoft YaHei',system-ui,-apple-system,sans-serif;font-size:12px;line-height:1.6;-webkit-font-smoothing:antialiased}",
    "#dy-rf-panel,#dy-rf-panel *{box-sizing:border-box}",
    "#dy-rf-panel button,#dy-rf-panel input,#dy-rf-panel select,#dy-rf-panel textarea{font-family:inherit;font-size:inherit;color:inherit}",
    "#dy-rf-panel button{cursor:pointer}",
    "#dy-rf-panel{--bg:#191B21;--bg-nav:#15171D;--bg-sub:#22252E;--bg-input:#14161C;--bg-hover:rgba(255,255,255,.045);--line:rgba(255,255,255,.09);--line-strong:rgba(255,255,255,.16);--text:#F2F3F5;--text-2:#C4C9D4;--text-3:#86909C;--fn:#4DA3FF;--fn-hover:#6AB6FF;--fn-soft:rgba(77,163,255,.14);--fn-text:#0F1720;--accent:#FF7D00;--accent-text:#FFA23A;--accent-soft:rgba(255,125,0,.13);--accent-line:rgba(255,125,0,.34);--green:#38C793;--green-soft:rgba(56,199,147,.13);--red:#F26565;--red-soft:rgba(242,101,101,.13);--rail:#23262E;--rail-text:#F2F3F5;--rail-sub:#A3AAB8;--rail-line:rgba(255,255,255,.12);--panel-border:rgba(255,255,255,.14);--shadow:0 24px 72px rgba(0,0,0,.62)}",
    "#dy-rf-panel{width:min(980px,94vw);height:min(756px,90vh);max-height:90vh;background:var(--bg);color:var(--text);border:1px solid var(--panel-border);border-radius:10px;box-shadow:var(--shadow);display:flex;flex-direction:column;overflow:hidden;position:relative}",
    "#dy-rf-panel .num{font-family:'DIN Alternate','Bahnschrift','SF Mono',Consolas,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.01em}",
    "#dy-rf-panel :focus-visible{outline:2px solid var(--fn);outline-offset:2px}",
    /* 顶栏 56px */
    "#dy-rf-panel .p-head{height:56px;flex:none;display:flex;align-items:center;padding:0 24px;border-bottom:1px solid var(--line);gap:10px}",
    "#dy-rf-panel .brand{display:flex;align-items:center;gap:9px}",
    "#dy-rf-panel .brand-mark{width:22px;height:16px;position:relative}",
    "#dy-rf-panel .brand-mark::before{content:'';position:absolute;left:0;right:0;top:6px;height:4px;border-radius:2px;background:var(--line-strong)}",
    "#dy-rf-panel .brand-mark::after{content:'';position:absolute;left:38%;width:30%;top:6px;height:4px;border-radius:2px;background:var(--accent)}",
    "#dy-rf-panel .brand-title{font-size:15px;font-weight:600;line-height:24px}",
    "#dy-rf-panel .ver{font:10.5px 'DIN Alternate',Consolas,monospace;color:var(--fn);background:var(--fn-soft);border-radius:3px;padding:0 6px;line-height:18px}",
    "#dy-rf-panel .head-sp{flex:1}",
    "#dy-rf-panel .live{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--text-2)}",
    "#dy-rf-panel .live i{width:6px;height:6px;border-radius:50%;background:var(--green)}",
    "#dy-rf-panel .icon-btn{width:28px;height:28px;border:0;border-radius:5px;background:transparent;color:var(--text-3);display:flex;align-items:center;justify-content:center;margin-left:6px;font-size:18px;line-height:1}",
    "#dy-rf-panel .icon-btn:hover{background:var(--bg-hover);color:var(--text)}",
    /* 常驻当前视频状态轨 */
    "#dy-rf-panel .rail{flex:none;background:var(--rail);color:var(--rail-text);padding:12px 24px;border-bottom:1px solid var(--rail-line)}",
    "#dy-rf-panel .rail-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}",
    "#dy-rf-panel .rail-eyebrow{font-size:10.5px;font-weight:500;color:#FFA23A;background:rgba(255,125,0,.14);padding:1px 6px;border-radius:3px;line-height:17px;white-space:nowrap}",
    "#dy-rf-panel .rail-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:460px}",
    "#dy-rf-panel .rail-author{font-size:11px;color:var(--rail-sub);white-space:nowrap}",
    "#dy-rf-panel .ruler{position:relative}",
    "#dy-rf-panel .ruler-track{position:relative;height:5px;border-radius:3px;background:rgba(255,255,255,.16)}",
    "#dy-rf-panel .ruler-track .played{position:absolute;left:0;top:0;bottom:0;background:rgba(255,255,255,.45);border-radius:3px}",
    "#dy-rf-panel .ruler-track .ad{position:absolute;top:-1px;bottom:-1px;background:#FF7D00;border-radius:2px;cursor:pointer}",
    "#dy-rf-panel .ruler-track .ad:hover{filter:brightness(1.12)}",
    "#dy-rf-panel .ruler-track .hit{position:absolute;top:0;bottom:0;width:2px;background:rgba(77,163,255,.9);border-radius:1px}",
    "#dy-rf-panel .ruler-ticks{position:relative;height:8px;margin-top:3px}",
    "#dy-rf-panel .ruler-ticks i{position:absolute;top:0;width:1px;height:4px;background:rgba(255,255,255,.2)}",
    "#dy-rf-panel .ruler-ticks i.major{height:6px;background:rgba(255,255,255,.32)}",
    "#dy-rf-panel .ruler-labels{position:relative;height:14px;color:var(--rail-sub);font:10px 'DIN Alternate',Consolas,monospace;font-variant-numeric:tabular-nums}",
    "#dy-rf-panel .ruler-labels .s0{position:absolute;left:0}",
    "#dy-rf-panel .ruler-labels .sE{position:absolute;right:0}",
    "#dy-rf-panel .ruler-labels .ad-l{position:absolute;color:#FFA23A;font-family:inherit;white-space:nowrap;transform:translateX(-4px)}",
    "#dy-rf-panel .rail-tip{position:absolute;bottom:20px;z-index:5;display:none;background:#2F333C;border:1px solid rgba(255,125,0,.45);border-radius:5px;padding:6px 9px;font-size:11px;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.4)}",
    "#dy-rf-panel .rail-tip.show{display:block}",
    "#dy-rf-panel .rail-tip b{color:#FFA23A}",
    "#dy-rf-panel .telemetry{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-top:8px;padding-top:10px;border-top:1px solid var(--rail-line)}",
    "#dy-rf-panel .tel{min-width:0}",
    "#dy-rf-panel .tel-k{display:block;font-size:10.5px;color:var(--rail-sub);line-height:15px}",
    "#dy-rf-panel .tel-v{display:block;font:600 12.5px 'DIN Alternate','Bahnschrift',Consolas,monospace;font-variant-numeric:tabular-nums;color:var(--rail-text);line-height:19px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}",
    "#dy-rf-panel .tel-v.accent{color:#FFA23A}",
    /* 主体：左导航 + 内容 */
    "#dy-rf-panel .p-main{flex:1;display:flex;min-height:0}",
    "#dy-rf-panel .p-nav{width:168px;flex:none;background:var(--bg-nav);border-right:1px solid var(--line);padding:16px 10px;display:flex;flex-direction:column}",
    "#dy-rf-panel .nav-item{display:flex;align-items:center;gap:10px;width:100%;border:1px solid transparent;background:transparent;border-radius:5px;padding:9px 10px;color:var(--text-2);text-align:left;position:relative;font-size:12.5px;line-height:18px}",
    "#dy-rf-panel .nav-item:hover{background:var(--bg-hover);color:var(--text)}",
    "#dy-rf-panel .nav-item.on{background:var(--bg);border-color:var(--line);color:var(--text);font-weight:600}",
    "#dy-rf-panel .nav-item.on::before{content:'';position:absolute;left:-1px;top:8px;bottom:8px;width:3px;border-radius:0 2px 2px 0;background:var(--fn)}",
    "#dy-rf-panel .nav-item svg{width:15px;height:15px;stroke:currentColor;fill:none;stroke-width:1.6;flex:none}",
    "#dy-rf-panel .nav-item.on svg{color:var(--fn)}",
    "#dy-rf-panel .nav-badge{margin-left:auto;font:10.5px 'DIN Alternate',Consolas,monospace;color:var(--text-3);background:var(--bg-sub);border:1px solid var(--line);border-radius:3px;padding:0 5px;line-height:17px}",
    "#dy-rf-panel .nav-item.on .nav-badge{color:var(--fn);background:var(--fn-soft);border-color:transparent}",
    "#dy-rf-panel .nav-sp{flex:1}",
    "#dy-rf-panel .nav-legend{margin:8px 6px 2px;font-size:10.5px;color:var(--text-3);display:flex;align-items:center;gap:6px}",
    "#dy-rf-panel .nav-legend i{width:12px;height:4px;border-radius:2px;background:var(--accent)}",
    "#dy-rf-panel .nav-foot{border-top:1px solid var(--line);padding-top:10px;margin:0 4px}",
    "#dy-rf-panel .nav-foot button{width:100%;border:0;background:transparent;color:var(--text-3);font-size:11.5px;text-align:left;padding:6px 6px;border-radius:4px}",
    "#dy-rf-panel .nav-foot button:hover,.nav-foot button.on{color:var(--text);background:var(--bg-hover)}",
    "#dy-rf-panel .p-body{flex:1;min-width:0;overflow:auto;background:var(--bg);padding:20px 24px 28px}",
    "#dy-rf-panel .p-body::-webkit-scrollbar{width:7px}",
    "#dy-rf-panel .p-body::-webkit-scrollbar-thumb{background:var(--line-strong);border-radius:4px}",
    "#dy-rf-panel .tab-page{display:none}",
    "#dy-rf-panel .tab-page.on{display:block}",
    "#dy-rf-panel .page-head{display:flex;align-items:baseline;gap:10px;margin-bottom:24px}",
    "#dy-rf-panel .page-head h1{margin:0;font-size:19px;font-weight:600;line-height:28px;letter-spacing:-.2px}",
    "#dy-rf-panel .page-head p{margin:0;font-size:11.5px;color:var(--text-3)}",
    "#dy-rf-panel .block{margin-bottom:24px}",
    "#dy-rf-panel .block:last-child{margin-bottom:0}",
    "#dy-rf-panel .block-head{display:flex;align-items:center;gap:10px;padding-bottom:8px;border-bottom:1px solid var(--line);margin-bottom:2px}",
    "#dy-rf-panel .block-head h2{margin:0;font-size:14px;font-weight:600;line-height:20px}",
    "#dy-rf-panel .block-head .sp{flex:1}",
    "#dy-rf-panel .block-note{margin-top:10px;font-size:11.5px;color:var(--text-3);line-height:1.7}",
    /* 语义徽标 */
    "#dy-rf-panel .chip-state{font-size:10.5px;line-height:18px;padding:0 7px;border-radius:3px;border:1px solid var(--line);color:var(--text-2);background:var(--bg-sub);white-space:nowrap}",
    "#dy-rf-panel .chip-state.accent{color:var(--accent-text);background:var(--accent-soft);border-color:var(--accent-line)}",
    "#dy-rf-panel .chip-state.blue{color:var(--fn);background:var(--fn-soft);border-color:transparent}",
    "#dy-rf-panel .chip-state.green{color:var(--green);background:var(--green-soft);border-color:transparent}",
    "#dy-rf-panel .chip-count{font:10.5px 'DIN Alternate',Consolas,monospace;color:var(--text-3);background:var(--bg-sub);border-radius:3px;padding:0 6px;line-height:18px}",
    /* 设置行：白阶 + 细线，无卡片 */
    "#dy-rf-panel .setting{display:grid;grid-template-columns:36px 1fr auto;gap:12px;align-items:start;padding:14px 0;border-bottom:1px solid var(--line)}",
    "#dy-rf-panel .setting:last-child{border-bottom:0}",
    "#dy-rf-panel .setting.stack{grid-template-columns:1fr auto;align-items:center}",
    "#dy-rf-panel .setting-ctl{padding-top:2px}",
    "#dy-rf-panel .setting-title{font-size:13px;font-weight:600;line-height:20px}",
    "#dy-rf-panel .setting-line{margin-top:3px;font-size:11.5px;color:var(--text-3);line-height:18px}",
    "#dy-rf-panel .setting-detail{margin-top:8px;padding:9px 11px;background:var(--bg-sub);border-left:2px solid var(--line-strong);border-radius:0 4px 4px 0;font-size:11.5px;color:var(--text-2);line-height:1.75}",
    "#dy-rf-panel .detail-toggle{margin-top:5px;border:0;background:transparent;color:var(--fn);font-size:11px;padding:0;cursor:pointer}",
    "#dy-rf-panel .detail-toggle:hover{text-decoration:underline}",
    "#dy-rf-panel .setting-status{font-size:11px;color:var(--text-3);white-space:nowrap;padding-top:3px;display:flex;align-items:center;gap:6px}",
    "#dy-rf-panel .pulse{display:inline-flex;gap:3px}",
    "#dy-rf-panel .pulse i{width:4px;height:4px;border-radius:50%;background:var(--text-3);animation:dyrfp 1.2s infinite}",
    "#dy-rf-panel .pulse i:nth-child(2){animation-delay:.2s}",
    "#dy-rf-panel .pulse i:nth-child(3){animation-delay:.4s}",
    "@keyframes dyrfp{0%,60%,100%{opacity:.28}30%{opacity:1}}",
    "@media (prefers-reduced-motion:reduce){#dy-rf-panel .pulse i{animation:none;opacity:.7}#dy-rf-panel *{transition:none !important}}",
    /* A2 拨动开关与分段控件：蓝色为功能主色，橙只给营销章节倒计时 */
    "#dy-rf-panel .sw{width:34px;height:19px;flex:none;border-radius:19px;border:1px solid var(--line-strong);background:var(--line-strong);position:relative;padding:0;transition:background .16s,border-color .16s}",
    "#dy-rf-panel .sw::after{content:'';position:absolute;left:2px;top:2px;width:13px;height:13px;border-radius:50%;background:#FFFFFF;box-shadow:0 1px 2px rgba(0,0,0,.18);transition:transform .16s}",
    "#dy-rf-panel .sw.on{background:var(--fn);border-color:var(--fn)}",
    "#dy-rf-panel .sw.on::after{transform:translateX(15px)}",
    "#dy-rf-panel .seg{display:inline-flex;background:var(--bg-sub);border:1px solid var(--line);border-radius:5px;padding:2px;gap:2px}",
    "#dy-rf-panel .seg button{border:0;background:transparent;color:var(--text-2);border-radius:3px;padding:5px 12px;font-size:11.5px;line-height:17px;white-space:nowrap}",
    "#dy-rf-panel .seg button:hover{color:var(--text)}",
    "#dy-rf-panel .seg button.on{background:var(--fn);color:var(--fn-text);font-weight:600}",
    "#dy-rf-panel .seg.accent button.on{background:var(--accent);color:#1D2129}",
    /* 按钮与输入 */
    "#dy-rf-panel .btn{border:1px solid var(--line-strong);background:var(--bg);color:var(--text-2);border-radius:5px;padding:7px 12px;font-size:11.5px;line-height:18px;white-space:nowrap}",
    "#dy-rf-panel .btn:hover{background:var(--bg-hover);color:var(--text)}",
    "#dy-rf-panel .btn.primary{background:var(--fn);border-color:var(--fn);color:var(--fn-text);font-weight:600}",
    "#dy-rf-panel .btn.primary:hover{background:var(--fn-hover);border-color:var(--fn-hover)}",
    "#dy-rf-panel .btn.danger{color:var(--red);border-color:transparent;background:transparent}",
    "#dy-rf-panel .btn.danger:hover{background:var(--red-soft)}",
    "#dy-rf-panel .btn.sm{padding:4px 9px;font-size:11px;line-height:17px}",
    "#dy-rf-panel .btn.on{background:var(--fn);border-color:var(--fn);color:var(--fn-text)}",
    "#dy-rf-panel .btn.off{background:var(--bg-sub);color:var(--text-3)}",
    "#dy-rf-panel .inp,#dy-rf-panel input[type=text],#dy-rf-panel textarea,#dy-rf-panel select{background:var(--bg-input);border:1px solid var(--line-strong);border-radius:5px;padding:7px 10px;font-size:12px;line-height:18px;outline:none;min-width:0}",
    "#dy-rf-panel input[type=text],#dy-rf-panel textarea,#dy-rf-panel select{width:100%;box-sizing:border-box}",
    "#dy-rf-panel .inp::placeholder{color:var(--text-3)}",
    "#dy-rf-panel .inp:focus,#dy-rf-panel input[type=text]:focus,#dy-rf-panel textarea:focus,#dy-rf-panel select:focus{border-color:var(--fn)}",
    "#dy-rf-panel textarea{min-height:78px;resize:vertical;font-family:ui-monospace,Consolas,monospace;font-size:12px}",
    "#dy-rf-panel code{font:11px 'DIN Alternate',ui-monospace,Consolas,monospace;background:var(--bg-sub);border:1px solid var(--line);border-radius:3px;padding:0 4px;color:var(--text-2)}",
    "#dy-rf-panel .link{border:0;background:transparent;color:var(--fn);font-size:11px;padding:0;cursor:pointer}",
    "#dy-rf-panel .link:hover{text-decoration:underline}",
    "#dy-rf-panel .hint{color:var(--text-3);font-size:11.5px;line-height:1.7;margin:4px 0 0}",
    "#dy-rf-panel details{margin-top:14px;color:var(--text-2);font-size:12px;line-height:1.7}",
    /* B1 提示框三态预览槽 */
    "#dy-rf-panel .preview-box{margin-top:14px;border:1px solid var(--line);border-radius:6px;background:var(--bg-sub);padding:10px 12px}",
    "#dy-rf-panel .preview-head{display:flex;align-items:center;gap:10px;margin-bottom:10px;font-size:11px;color:var(--text-3)}",
    "#dy-rf-panel .preview-tabs{display:inline-flex;gap:2px;margin-left:auto}",
    "#dy-rf-panel .preview-tabs button{border:0;background:transparent;color:var(--text-3);font-size:11px;padding:2px 7px;border-radius:3px}",
    "#dy-rf-panel .preview-tabs button.on{background:var(--bg);color:var(--text);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.06)}",
    "#dy-rf-panel .mini-toast{display:flex;align-items:center;gap:9px;background:rgba(28,30,37,.92);border:1px solid rgba(255,255,255,.12);border-left:3px solid #FF7D00;border-radius:6px;padding:7px 9px 7px 11px;color:#F2F3F5;min-height:52px;flex-wrap:wrap}",
    "#dy-rf-panel .mini-toast.manual{border-left-color:#165DFF}",
    "#dy-rf-panel .mini-toast.skipped{border-left-color:#38C793}",
    "#dy-rf-panel .mini-count{width:34px;height:34px;flex:none;border-radius:50%;border:1.5px solid #FF7D00;background:#FF7D00;color:#1D2129;display:flex;align-items:center;justify-content:center;font:600 12px 'DIN Alternate',Consolas,monospace;font-variant-numeric:tabular-nums}",
    "#dy-rf-panel .mini-body{flex:1;min-width:132px}",
    "#dy-rf-panel .mini-title{font-size:12px;font-weight:600;line-height:17px}",
    "#dy-rf-panel .mini-sub{font-size:10.5px;color:#A3AAB8;line-height:16px;margin-top:1px;font-variant-numeric:tabular-nums}",
    "#dy-rf-panel .mini-bar{margin-top:5px;height:2px;background:rgba(255,255,255,.14);border-radius:1px;overflow:hidden}",
    "#dy-rf-panel .mini-bar i{display:block;height:100%;background:#FF7D00;transition:width .35s linear}",
    "#dy-rf-panel .mini-acts{display:flex;gap:4px;flex:none}",
    "#dy-rf-panel .mini-btn{border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#F2F3F5;border-radius:4px;padding:5px 8px;font-size:10.5px;white-space:nowrap;cursor:pointer}",
    "#dy-rf-panel .mini-btn.primary{background:#FF7D00;border-color:#FF7D00;color:#1D2129;font-weight:600}",
    "#dy-rf-panel .mini-btn.ghost{font-size:14px;line-height:1;padding:4px 7px}",
    "#dy-rf-panel .preview-foot{margin-top:8px;display:flex;justify-content:flex-end}",
    /* 章节例外 chip */
    "#dy-rf-panel .chip-input{display:flex;gap:8px}",
    "#dy-rf-panel .chip-input .inp{flex:1}",
    "#dy-rf-panel .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}",
    "#dy-rf-panel .chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--bg-sub);border-radius:4px;padding:3px 5px 3px 8px;font-size:11px;line-height:18px}",
    "#dy-rf-panel .chip .ckind{font-size:10px;color:var(--text-3)}",
    "#dy-rf-panel .chip.id .ckind{color:var(--accent-text)}",
    "#dy-rf-panel .chip.author .ckind{color:var(--fn)}",
    "#dy-rf-panel .chip button{border:0;background:transparent;color:var(--text-3);font-size:14px;line-height:1;padding:0 2px;border-radius:3px;cursor:pointer}",
    "#dy-rf-panel .chip button:hover{color:var(--red);background:var(--red-soft)}",
    /* 差异预览（A2：蓝色为应用主色，橙色留给营销章节） */
    "#dy-rf-panel .diff{border:1px solid var(--fn-line,var(--fn-soft));background:var(--fn-soft);border-radius:6px;padding:12px 14px;margin-bottom:16px}",
    "#dy-rf-panel .diff-top{display:flex;align-items:center;gap:10px}",
    "#dy-rf-panel .diff-top b{font-size:13px;font-weight:600;color:var(--fn)}",
    "#dy-rf-panel .diff-meta{margin-left:auto;font-size:11px;color:var(--text-3)}",
    "#dy-rf-panel .diff-rows{margin:10px 0 12px;border-top:1px solid var(--line)}",
    "#dy-rf-panel .diff-row{display:flex;align-items:baseline;gap:10px;padding:6px 0;border-bottom:1px solid var(--line);font-size:11.5px;color:var(--text-2)}",
    "#dy-rf-panel .diff-tag{width:38px;flex:none;text-align:center;font-size:10px;font-weight:600;line-height:17px;border-radius:3px}",
    "#dy-rf-panel .diff-tag.add{color:var(--green);background:var(--green-soft)}",
    "#dy-rf-panel .diff-tag.mod{color:var(--fn);background:var(--bg)}",
    "#dy-rf-panel .diff-tag.del{color:var(--red);background:var(--red-soft)}",
    "#dy-rf-panel .diff-acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    "#dy-rf-panel .diff-note{font-size:11px;color:var(--text-3);margin-left:4px}",
    /* 过滤工具条与规则表 */
    "#dy-rf-panel .filter-head{display:flex;align-items:center;gap:12px;margin-bottom:16px}",
    "#dy-rf-panel .filter-head h2{margin:0;font-size:14px;font-weight:600;line-height:20px}",
    "#dy-rf-panel .filter-head .sp{flex:1}",
    "#dy-rf-panel .toolbar{display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap}",
    "#dy-rf-panel .toolbar .sp{flex:1}",
    "#dy-rf-panel .search{position:relative;width:224px}",
    "#dy-rf-panel .search .inp{width:100%;padding-left:28px;padding-right:26px}",
    "#dy-rf-panel .search svg{position:absolute;left:9px;top:9px;width:13px;height:13px;stroke:var(--text-3);fill:none;stroke-width:1.8}",
    "#dy-rf-panel .search .clear{position:absolute;right:6px;top:6px;border:0;background:transparent;color:var(--text-3);font-size:14px;line-height:16px;padding:0 3px;display:none;cursor:pointer}",
    "#dy-rf-panel .search.has .clear{display:block}",
    "#dy-rf-panel table,#dy-rf-panel .rule-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px}",
    "#dy-rf-panel th,#dy-rf-panel .rule-table th{text-align:left;font-size:10.5px;font-weight:500;color:var(--text-3);background:var(--bg-sub);padding:7px 8px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);white-space:nowrap}",
    "#dy-rf-panel td,#dy-rf-panel .rule-table td{padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:middle;overflow:hidden;word-break:break-all}",
    "#dy-rf-panel tbody tr:hover{background:var(--bg-hover)}",
    "#dy-rf-panel tbody tr.off{opacity:.5}",
    "#dy-rf-panel .rule-name{font-weight:600;font-size:12.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#dy-rf-panel .rule-meta{font-size:10.5px;color:var(--text-3);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    "#dy-rf-panel .rule-code{font:11px ui-monospace,Consolas,monospace;color:var(--text-2);background:var(--bg-sub);border:1px solid var(--line);border-radius:3px;padding:1px 6px;display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle}",
    "#dy-rf-panel .hit-badge{display:inline-block;min-width:30px;text-align:center;font:600 11px 'DIN Alternate',Consolas,monospace;font-variant-numeric:tabular-nums;color:var(--fn);background:var(--fn-soft);border:1px solid transparent;border-radius:3px;padding:0 5px;line-height:19px}",
    "#dy-rf-panel .scope-tag{font:10.5px 'DIN Alternate',Consolas,monospace;color:var(--text-3);background:var(--bg-sub);border-radius:3px;padding:1px 5px}",
    "#dy-rf-panel .row-acts{display:flex;gap:2px;justify-content:flex-end;white-space:nowrap}",
    "#dy-rf-panel .row-acts button{border:0;background:transparent;color:var(--fn);font-size:11px;padding:4px 5px;border-radius:3px;cursor:pointer}",
    "#dy-rf-panel .row-acts button:hover{background:var(--fn-soft)}",
    "#dy-rf-panel .row-acts button.del{color:var(--text-3)}",
    "#dy-rf-panel .row-acts button.del:hover{color:var(--red);background:var(--red-soft)}",
    "#dy-rf-panel .empty{padding:34px 16px;text-align:center;color:var(--text-3)}",
    "#dy-rf-panel .empty svg{width:26px;height:26px;stroke:var(--text-3);fill:none;stroke-width:1.4;margin-bottom:6px}",
    "#dy-rf-panel .empty b{display:block;font-size:12.5px;font-weight:600;color:var(--text-2);margin-bottom:4px}",
    "#dy-rf-panel .table-foot{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:11px;color:var(--text-3)}",
    /* 规则编辑抽屉（沿用 showForm / saveForm 的既有字段 id） */
    "#dy-rf-form{display:none;position:absolute;right:0;top:0;bottom:0;width:368px;max-width:92%;z-index:9;background:var(--bg);border-left:1px solid var(--line);box-shadow:-12px 0 36px rgba(0,0,0,.16);padding:16px;overflow:auto}",
    "#dy-rf-panel .drawer-head{display:flex;align-items:center;padding:0 0 12px;border-bottom:1px solid var(--line);margin-bottom:16px}",
    "#dy-rf-panel .drawer-head b{font-size:14px;font-weight:600}",
    "#dy-rf-panel .drawer-head .sp{flex:1}",
    "#dy-rf-panel .field{margin-bottom:14px}",
    "#dy-rf-panel .field label{display:block;font-size:11.5px;color:var(--text-2);margin-bottom:6px}",
    "#dy-rf-panel .field input,#dy-rf-panel .field select,#dy-rf-panel .field textarea{width:100%;box-sizing:border-box}",
    "#dy-rf-panel .field-row{display:flex;gap:8px}",
    "#dy-rf-panel .field-row .field{flex:1}",
    "#dy-rf-panel .scope-grid{display:flex;flex-wrap:wrap;gap:5px}",
    "#dy-rf-panel .scope-grid button{border:1px solid var(--line);background:var(--bg-sub);border-radius:4px;padding:3px 7px;font:10.5px 'DIN Alternate',Consolas,monospace;color:var(--text-2);cursor:pointer}",
    "#dy-rf-panel .scope-grid button.on{border-color:var(--fn);background:var(--fn-soft);color:var(--fn);font-weight:600}",
    "#dy-rf-panel .drawer-foot{display:flex;gap:8px;justify-content:flex-end;padding-top:12px;border-top:1px solid var(--line)}",
    /* 兼容旧表单类 */
    "#dy-rf-panel .row{margin-bottom:12px;display:flex;align-items:flex-start;gap:10px}",
    "#dy-rf-panel label.lb{width:110px;flex:none;padding-top:6px;color:var(--text-2)}",
    "#dy-rf-panel .scopes{display:flex;flex-wrap:wrap;gap:6px}",
    "#dy-rf-panel .scopes button{border:1px solid var(--line);background:var(--bg-sub);color:var(--text-2);padding:3px 9px;border-radius:4px;cursor:pointer;font-size:12px;font-family:inherit}",
    "#dy-rf-panel .scopes button.on{background:var(--fn);border-color:var(--fn);color:var(--fn-text)}",
    "#dy-rf-panel .tgl{border:1px solid var(--line-strong);background:var(--bg-sub);color:var(--text-2);padding:4px 12px;border-radius:4px;cursor:pointer;font-size:12px;font-family:inherit}",
    "#dy-rf-panel .tgl.on{background:var(--fn);border-color:var(--fn);color:var(--fn-text)}",
    /* 统计与复盘 */
    "#dy-rf-panel .stat-strip{display:grid;grid-template-columns:repeat(3,1fr) auto;gap:16px;align-items:center;border:1px solid var(--line);border-radius:6px;padding:14px 16px;margin-bottom:24px}",
    "#dy-rf-panel .stat-k{font-size:10.5px;color:var(--text-3)}",
    "#dy-rf-panel .stat-v{font:600 22px 'DIN Alternate','Bahnschrift',Consolas,monospace;font-variant-numeric:tabular-nums;line-height:30px;color:var(--text)}",
    "#dy-rf-panel .stat-v small{font:11.5px 'PingFang SC','Microsoft YaHei',system-ui,sans-serif;font-weight:400;color:var(--text-3);margin-left:4px}",
    "#dy-rf-panel .stat-v.accent{color:var(--accent-text)}",
    "#dy-rf-panel .bars{display:flex;flex-direction:column;gap:10px}",
    "#dy-rf-panel .bar-row{display:grid;grid-template-columns:196px 1fr 48px;gap:10px;align-items:center;font-size:12px;cursor:pointer}",
    "#dy-rf-panel .bar-row:hover .bar-name{color:var(--accent-text)}",
    "#dy-rf-panel .bar-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-2)}",
    "#dy-rf-panel .bar-track{height:6px;border-radius:3px;background:var(--bg-sub);overflow:hidden}",
    "#dy-rf-panel .bar-track i{display:block;height:100%;background:var(--accent);border-radius:3px}",
    "#dy-rf-panel .bar-val{text-align:right;font:11.5px 'DIN Alternate',Consolas,monospace;color:var(--text-3)}",
    "#dy-rf-panel .log-list{display:flex;flex-direction:column}",
    "#dy-rf-panel .log-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);font-size:12px}",
    "#dy-rf-panel .log-row:last-child{border-bottom:0}",
    "#dy-rf-panel .log-time{width:52px;flex:none;font:11px 'DIN Alternate',Consolas,monospace;color:var(--text-3)}",
    "#dy-rf-panel .log-main{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-2)}",
    "#dy-rf-panel .log-main b{color:var(--text);font-weight:600}",
    "#dy-rf-panel .log-tc{font:11px 'DIN Alternate',Consolas,monospace;color:var(--accent-text);background:var(--accent-soft);border-radius:3px;padding:1px 6px;white-space:nowrap}",
    "#dy-rf-panel .log-tag{font-size:10.5px;color:var(--text-3);border:1px solid var(--line);border-radius:3px;padding:0 6px;line-height:18px;white-space:nowrap}",
    /* 帮助页 */
    "#dy-rf-panel .help-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}",
    "#dy-rf-panel .help-card{border:1px solid var(--line);border-radius:6px;padding:14px 16px}",
    "#dy-rf-panel .help-card h3{margin:0 0 8px;font-size:13px;font-weight:600}",
    "#dy-rf-panel .help-card p{margin:0 0 8px;font-size:11.5px;color:var(--text-3);line-height:1.75}",
    "#dy-rf-panel .help-card p b,#dy-rf-panel .help-card strong{color:var(--text-2);font-weight:600}",
    "#dy-rf-panel .help-card code{font:11px ui-monospace,Consolas,monospace;background:var(--bg-sub);border:1px solid var(--line);border-radius:3px;padding:0 4px;color:var(--accent-text)}",
    "#dy-rf-panel .help-card ul{margin:0;padding-left:16px;color:var(--text-3);font-size:11.5px;line-height:1.85}",
    /* 底栏 52px */
    "#dy-rf-panel .p-foot{height:52px;flex:none;display:flex;align-items:center;gap:10px;padding:0 24px;border-top:1px solid var(--line);background:var(--bg-nav);font-size:11px;color:var(--text-3)}",
    "#dy-rf-panel .p-foot .saved{display:flex;align-items:center;gap:6px;color:var(--text-2)}",
    "#dy-rf-panel .p-foot .saved i{width:5px;height:5px;border-radius:50%;background:var(--green)}",
    "#dy-rf-panel .p-foot .sp{flex:1}",
    "#dy-rf-panel kbd{font:10.5px 'DIN Alternate',Consolas,monospace;background:var(--bg);border:1px solid var(--line);border-radius:3px;padding:0 4px;color:var(--text-2)}",
    "@media (max-width:900px){#dy-rf-panel .p-nav{width:140px}#dy-rf-panel .telemetry{grid-template-columns:repeat(2,1fr)}#dy-rf-panel .help-grid{grid-template-columns:1fr}#dy-rf-panel .stat-strip{grid-template-columns:repeat(3,1fr)}}",
    TOAST_CSS
  ].join("\n");

  /* ---------------- Toast ---------------- */

  var toastTimer = null;
  function showToast(msg) {
    ensureToastStyle();
    var t = el("dy-rf-toast");
    if (!t) {
      t = doc.createElement("div");
      t.id = "dy-rf-toast";
      (doc.body || doc.documentElement).appendChild(t);
    }
    t.textContent = msg;
    if (el("dy-rf-panel")) {
      t.className = "show in-panel";
      // 重新挂到 body 末尾，保证层级在 #dy-rf-mask 遮罩之上
      var body = doc.body || doc.documentElement;
      if (body && body.appendChild) body.appendChild(t);
    } else {
      t.className = "show";
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ""; }, 2400);
  }

  /* ---------------- window 捕获阶段委托 ---------------- */

  var delegateInstalled = false;
  function ensureDelegates() {
    if (delegateInstalled) return;
    delegateInstalled = true;
    win.addEventListener("click", onCaptureClick, true);
    win.addEventListener("change", onCaptureChange, true);
    win.addEventListener("input", onCaptureInput, true);
    win.addEventListener("keydown", onCaptureKey, true);
  }

  function panelOf(e) {
    var mask = el("dy-rf-mask");
    if (!mask || !e || !e.target || !e.target.closest) return null;
    return e.target.closest("#dy-rf-mask") === mask ? mask : null;
  }

  function onCaptureClick(e) {
    var mask = panelOf(e);
    if (!mask) return;
    var t = e.target;
    var tag = (t.tagName || "").toUpperCase();

    // 输入框主动聚焦：页面若在 document 捕获阶段截断事件，target 收不到 click，
    // 这里手动 focus 保证仍可输入。
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      try { t.focus(); } catch (err) {}
    }

    // 原生 checkbox 在捕获阶段无法可靠控制（pre-click toggle + 取消回滚），
    // 面板内已全部改用 data-on 按钮开关；此处仅保留对外部 checkbox 的被动读取。

    // details/summary 兜底
    var summary = tag === "SUMMARY" ? t : (t.closest ? t.closest("summary") : null);
    if (summary) {
      e.preventDefault();
      var details = summary.closest ? summary.closest("details") : null;
      if (details) details.open = !details.open;
      e.__dyHandled = true;
      return;
    }

    // select：尝试主动展开（Edge/Chrome 支持 showPicker），不 preventDefault 以免阻止原生下拉
    if (tag === "SELECT") {
      try { if (typeof t.showPicker === "function") t.showPicker(); } catch (err) {}
    }

    var actEl = t.closest ? t.closest("[data-act]") : null;
    if (actEl) {
      e.__dyHandled = true;
      e.preventDefault();
      handleAct(actEl.getAttribute("data-act"), actEl, e);
      return;
    }

    if (t === mask) {
      e.__dyHandled = true;
      closePanel();
      showToast("已关闭设置");
    }
  }

  function onCaptureChange(e) {
    if (!panelOf(e) || e.__dyHandled) return;
    e.__dyHandled = true;
    handleChange(e.target, e);
  }

  function onCaptureInput(e) {
    if (!panelOf(e) || e.__dyHandled) return;
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === "dy-rf-rule-search") {
      e.__dyHandled = true;
      ruleSearchQuery = String(t.value || "");
      var wrap = el("dy-rf-search-wrap");
      if (wrap) wrap.className = "search" + (ruleSearchQuery ? " has" : "");
      renderRuleList();
    }
  }

  function onCaptureKey(e) {
    if (!el("dy-rf-mask")) return;
    var t = e.target || {};
    if (e.key === "Enter" && t.id === "dy-rf-ignore-input") {
      e.__dyHandled = true;
      e.preventDefault();
      addChapterIgnoreFromInput();
      return;
    }
    if (e.key === "Escape") {
      e.__dyHandled = true;
      var form = el("dy-rf-form");
      if (form && form.style.display === "block") { hideForm(); return; }
      closePanel();
      showToast("已关闭设置");
    }
  }

  function handleChange(t, e) {
    if (!t) return;
    var id = t.id;
    if (id === "dy-rf-file") {
      importRules(e);
      return;
    }
    if (t.getAttribute && t.getAttribute("data-act") === "toggle") {
      onRuleAction(t);
    }
  }

  function addChapterIgnoreFromInput() {
    var box = el("dy-rf-ignore-input");
    var raw = box ? String(box.value || "") : "";
    var parts = raw.split(/[\n,，;；\s]+/), ids = [], authors = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      if (/^\d{8,}$/.test(p)) ids.push(p);
      else authors.push(p);
    }
    if (!ids.length && !authors.length) return;
    var cur = chapterIgnoredLists();
    svLimited(KEY.chapterIgnoreIds, cur.ids.concat(ids), 100);
    svLimited(KEY.chapterIgnoreAuthors, cur.authors.concat(authors), 50);
    if (box) box.value = "";
    if (el("dy-rf-mask")) renderQualityTab();
    showToast("章节例外已添加（" + ids.length + " 个视频 / " + authors.length + " 位作者）");
  }
  function removeChapterIgnore(kind, val) {
    var lists = chapterIgnoredLists();
    if (kind === "author") {
      svLimited(KEY.chapterIgnoreAuthors, lists.authors.filter(function (x) { return x !== val; }), 50);
    } else {
      svLimited(KEY.chapterIgnoreIds, lists.ids.filter(function (x) { return x !== val; }), 100);
    }
    if (el("dy-rf-mask")) renderQualityTab();
    showToast("已移除章节例外：" + val);
  }

  function handleAct(act, node, e) {
    var val = node ? node.getAttribute("data-val") : null;
    switch (act) {
      case "close":
        closePanel();
        showToast("已关闭设置");
        break;
      case "save":
        savePanel();
        closePanel();
        break;
      case "tab:play":
      case "tab:filter":
      case "tab:stats":
      case "tab:help":
        switchTab(act.slice(4));
        break;
      case "toggle-detail":
        (function () {
          var target = el(node.getAttribute("data-target"));
          var btn = node;
          if (!target) return;
          target.hidden = !target.hidden;
          btn.textContent = target.hidden ? "展开说明" : "收起说明";
        })();
        break;
      case "preview-ct":
        previewToastMode = val === "manual" || val === "skipped" ? val : "countdown";
        renderQualityTab();
        break;
      case "ignore-add":
        addChapterIgnoreFromInput();
        break;
      case "ignore-del":
        removeChapterIgnore(node.getAttribute("data-kind"), val);
        break;
      case "rule-search-clear":
        ruleSearchQuery = "";
        if (el("dy-rf-rule-search")) el("dy-rf-rule-search").value = "";
        if (el("dy-rf-search-wrap")) el("dy-rf-search-wrap").className = "search";
        renderRuleList();
        break;
      case "rule-state":
        ruleStateFilter = val === "on" || val === "off" ? val : "all";
        renderFilterTab();
        break;
      case "bar-to-rule":
        ruleSearchQuery = val || "";
        ruleStateFilter = "all";
        switchTab("filter");
        renderFilterTab();
        if (el("dy-rf-rule-search")) el("dy-rf-rule-search").value = ruleSearchQuery;
        if (el("dy-rf-search-wrap")) el("dy-rf-search-wrap").className = "search" + (ruleSearchQuery ? " has" : "");
        break;
      case "rail-skip":
        (function () {
          var v = activeVideoEl();
          if (!v) { showToast("当前没有可跳过的视频"); return; }
          var rec = isChapterSkipEnabled() ? chapterResolveRecord(v) : null;
          if (!rec || !rec.ranges || !rec.ranges.length) { showToast("当前视频没有营销章节"); return; }
          var r = rec.ranges[0];
          var dur = chapterNum(v.duration);
          var maxSec = dur !== null && dur > 0 ? Math.max(0, dur - 0.01) : Infinity;
          var endMs = r.end !== null ? r.end : (dur !== null && dur > 0 ? dur * 1000 - CHAPTER_TAIL_SHRINK_MS : null);
          if (endMs === null) return;
          var target = Math.min(endMs / 1000 + 0.08, maxSec);
          var curNow = chapterNum(v.currentTime) || 0;
          if (target <= curNow + 0.005) { showToast("已跳过该营销章节"); return; }
          if (chapterPromptShown) chapterPromptShown.delete(v);
          chapterDoSkip(v, rec.id + ":" + r.index, curNow, target, true, { start: r.start, end: endMs, label: r.label, id: rec.id, tier: r.tier, reason: r.reason });
          renderRail();
        })();
        break;
      case "stats-reset":
        statsMemory = { total: 0, byRule: {} };
        statsDirty = false;
        if (statsFlushTimer) { clearTimeout(statsFlushTimer); statsFlushTimer = null; }
        statsStoreClear();
        sv(KEY.chapterStats, undefined);
        recentRuleHits = [];
        clearSnapshots();
        if (el("dy-rf-mask")) { renderStatsTab(); renderQualityTab(); }
        showToast("屏蔽统计与章节记录已清零");
        break;
      case "chapter-delay":
        sv(KEY.chapterCountdown, Number(val) || 0);
        renderQualityTab();
        showToast(chapterSkipDelay() ? "营销章节：进入后 " + chapterSkipDelay() + " 秒倒计时自动跳过" : "营销章节：只提示，不自动跳过");
        break;
      case "save-chapter-ignore":
        (function () {
          var box = el("dy-rf-chapter-ignore");
          var raw = box ? String(box.value || "") : "";
          var parts = raw.split(/[\n,，;；\s]+/), ids = [], authors = [];
          for (var i = 0; i < parts.length; i++) {
            var p = parts[i].trim();
            if (!p) continue;
            if (/^\d{8,}$/.test(p)) ids.push(p);
            else authors.push(p);
          }
          svLimited(KEY.chapterIgnoreIds, ids, 100);
          svLimited(KEY.chapterIgnoreAuthors, authors, 50);
          renderQualityTab();
          showToast("章节跳过例外已保存（" + ids.length + " 个视频 / " + authors.length + " 位作者）");
        })();
        break;
      case "toggle-rule-sync":
        (function () {
          var next = gv(KEY.ruleSyncEnable, true) !== true;
          sv(KEY.ruleSyncEnable, next);
          log("规则自动同步已" + (next ? "开启" : "关闭"));
          showToast("规则自动同步已" + (next ? "开启" : "关闭"));
          renderFilterTab();
          if (next) setTimeout(function () { syncRulesNow(false); }, 800);
        })();
        break;
      case "check-rule-update":
        showToast("正在检查远程规则…");
        Promise.resolve(syncRulesNow(true)).then(function () {
          if (el("dy-rf-mask")) renderFilterTab();
        });
        break;
      case "check-script-update":
        checkScriptUpdate();
        break;
      case "open-script-update":
        (function () {
          var u = node.getAttribute("data-url") || SCRIPT_RELEASE_URL;
          try {
            if (typeof GM_openInTab === "function") GM_openInTab(u, { active: true });
            else win.open(u, "_blank");
          } catch (e) { try { win.open(u, "_blank"); } catch (e2) {} }
        })();
        break;
      case "apply-pending-rules":
        if (applyPendingRules()) {
          draftRules = null;
          renderFilterTab();
          renderStatsTab();
          showToast("已应用远程规则更新");
        } else showToast("没有待应用的规则更新");
        break;
      case "ignore-pending-rules":
        ignorePendingRules();
        renderFilterTab();
        renderStatsTab();
        showToast("已忽略本次远程规则更新");
        break;
      case "toggle-quality-auto":
        sv(KEY.qualityAuto, !isQualityAutoEnabled());
        resetAutoQualityState();
        if (isQualityAutoEnabled()) autoQualityTick();
        renderQualityTab();
        showToast(isQualityAutoEnabled() ? "自动最高画质：已开启" : "自动最高画质：不执行（已关闭）");
        break;
      case "toggle-skip-chapter":
        sv(KEY.chapterSkip, !isChapterSkipEnabled());
        renderQualityTab();
        showToast(isChapterSkipEnabled() ? "自动跳过营销章节：已开启" : "自动跳过营销章节：已关闭");
        if (isChapterSkipEnabled()) {
          chapterManualKeys = {}; // 重新开启开关时恢复自动跳过
          sv(KEY.chapterManual, []);
          try { chapterTick(); } catch (e) {}
        }
        break;
      case "f-enable":
        draftFilterEnable = !draftFilterEnable;
        sv(KEY.filterEnable, draftFilterEnable);
        renderFilterTab();
        showToast("视频过滤器已" + (draftFilterEnable ? "启用" : "禁用"));
        break;
      case "f-dry-run":
        sv(KEY.dryRun, !isDryRun());
        dryRunMarkCards();
        if (isDryRun()) dryMarkTimer = setInterval(dryRunMarkCards, 1000);
        renderFilterTab();
        if (el("dy-rf-mask")) renderStatsTab();
        showToast(isDryRun() ? "试运行已开启：命中只打角标，不移除视频" : "试运行已关闭：恢复正常过滤");
        break;
      case "allow-add":
        (function () {
          var kind = node ? node.getAttribute("data-kind") : "uuid";
          if (addAllowEntry(kind, val)) {
            if (el("dy-rf-mask")) renderStatsTab();
            showToast("已放行" + (kind === "author" ? "作者" : "视频") + "，刷新页面后生效");
          } else showToast("该条目已在放行列表中");
        })();
        break;
      case "allow-del":
        removeAllowEntry(Number(val));
        if (el("dy-rf-mask")) renderStatsTab();
        showToast("已移除放行例外");
        break;
      case "allow-clear":
        saveAllowList([]);
        if (el("dy-rf-mask")) renderStatsTab();
        showToast("放行例外已清空");
        break;
      case "snap-clear":
        clearSnapshots();
        if (el("dy-rf-mask")) renderStatsTab();
        showToast("命中快照已清零");
        break;
      case "add":
        showForm(null);
        showToast("已打开新增规则表单");
        break;
      case "import":
        var f = el("dy-rf-file");
        if (f) f.click();
        break;
      case "export":
        exportRules();
        break;
      case "clear-all":
        if (!win.confirm("确定清空全部过滤规则？")) break;
        draftRules = [];
        saveRules([]);
        renderRuleList();
        hideForm();
        showToast("已清空全部规则");
        break;
      case "form-cancel":
        hideForm();
        showToast("已取消编辑");
        break;
      case "form-ok":
        saveForm();
        break;
      case "flag":
        var onFlag = toggleButton(node);
        var key = node.getAttribute("data-key");
        if (!node.classList || !node.classList.contains("sw")) {
          if (key === "enable") node.textContent = onFlag ? "已启用" : "已禁用";
          else node.textContent = onFlag ? "函数模式：开" : "函数模式：关";
        }
        showToast((key === "enable" ? "规则启用" : "函数模式") + "：" + (onFlag ? "开" : "关"));
        break;
      case "scope":
        var onScope = toggleButton(node);
        showToast("作用域 " + val + "：" + (onScope ? "选中" : "取消选中"));
        break;
      case "edit":
      case "del":
      case "toggle":
        onRuleAction(node);
        break;
      default:
        break;
    }
    if (el("dy-rf-mask")) { try { renderRail(); } catch (err) {} }
  }

  /* ---------------- 面板骨架 ---------------- */

  /* --- 过滤后补页 / 预取（v2.0）：按游标翻页补齐 + 按 cursor 归一化缓存 --- */

  var MIN_REMAIN = 4;            // 过滤后剩余少于该数量时主动向后补页
  var MAX_REFILL_ASYNC = 3;      // fetch 路径单次最多补页数
  var MAX_REFILL_SYNC = 2;       // XHR 路径单次最多补页数（同步 XHR，避免卡顿）
  var MAX_PREFETCH_PAGES = 3;    // 预取时最多连续翻页数
  var NEXT_CACHE_MAX = 8;        // 预取缓存条数上限
  var NEXT_CACHE_TTL = 30000;    // 预取缓存有效期 ms
  var nextCache = {};            // key -> { text, removed, total, hits, ts }
  var nextInflight = {};         // key -> true（防重入）
  /** 规则变更后清空补页缓存与在途标记，避免 30 秒内命中旧规则结果串台 */
  function clearNextCache() {
    nextCache = {};
    nextInflight = {};
  }

  var VOLATILE_PARAMS = {
    a_bogus: 1, msToken: 1, "X-Bogus": 1, "x-bogus": 1, x_bogus: 1,
    _signature: 1, signature: 1, "x-secsdk-csrf-token": 1
  };

  /** 稳定 URL 键：去掉签名/游标等每次变化的参数，避免缓存因 a_bogus 变化而永不命中 */
  function stableUrlKey(urlString) {
    try {
      var u = new URL(urlString, win.location.href);
      var parts = [];
      u.searchParams.forEach(function (v, k) {
        if (VOLATILE_PARAMS[k] || k === "max_cursor" || k === "cursor" || k === "offset") return;
        parts.push(k + "=" + v);
      });
      parts.sort();
      return u.pathname + "?" + parts.join("&");
    } catch (e) { return String(urlString || ""); }
  }

  /** 缓存键：scope + 请求游标 + 稳定 URL 参数 */
  function cacheKeyFor(meta, cursor, req) {
    var c = (cursor === undefined || cursor === null || cursor === "") ? "0" : String(cursor);
    return (meta ? meta.scope : "?") + "|" + c + "|" + stableUrlKey(req && req.url);
  }

  function cacheTake(key) {
    if (!Object.prototype.hasOwnProperty.call(nextCache, key)) return null;
    var e = nextCache[key];
    delete nextCache[key];
    if (!e || Date.now() - e.ts > NEXT_CACHE_TTL) return null;
    return e;
  }

  function cachePut(key, entry) {
    entry.ts = Date.now();
    nextCache[key] = entry;
    var keys = Object.keys(nextCache);
    if (keys.length > NEXT_CACHE_MAX) {
      keys.sort(function (a, b) { return nextCache[a].ts - nextCache[b].ts; });
      for (var i = 0; i < keys.length - NEXT_CACHE_MAX; i++) delete nextCache[keys[i]];
    }
  }

  /** 从 URL query 或 body（表单/JSON）里取当前请求的游标值 */
  function reqCursor(url, body) {
    try {
      var u = new URL(url, win.location.href);
      var v = u.searchParams.get("max_cursor");
      if (v === null) v = u.searchParams.get("cursor");
      if (v === null) v = u.searchParams.get("offset");
      if (v !== null) return String(v);
    } catch (e) {}
    if (body !== null && body !== undefined) {
      var s = String(body);
      var m = s.match(/(?:^|[&?])(?:max_cursor|cursor|offset)=(-?\d+)/) ||
              s.match(/"(?:max_cursor|cursor|offset)"\s*:\s*"?(-?\d+)/);
      if (m) return m[1];
    }
    return "0";
  }

  /** 从响应对象里读游标与 has_more */
  function extractCursorInfo(data) {
    if (!isObj(data)) return { hasMore: false, cursor: null };
    var hasMore, cursor;
    var inner = isObj(data.data) && !Array.isArray(data.data) ? data.data : null;
    if (data.has_more !== undefined) hasMore = data.has_more;
    else if (inner && inner.has_more !== undefined) hasMore = inner.has_more;
    if (data.max_cursor !== undefined) cursor = data.max_cursor;
    else if (data.cursor !== undefined) cursor = data.cursor;
    else if (data.offset !== undefined) cursor = data.offset;
    else if (inner) {
      if (inner.max_cursor !== undefined) cursor = inner.max_cursor;
      else if (inner.cursor !== undefined) cursor = inner.cursor;
      else if (inner.offset !== undefined) cursor = inner.offset;
    }
    var hm = hasMore === 1 || hasMore === true || hasMore === "1";
    if (cursor === undefined || cursor === null || cursor === "") cursor = null;
    return { hasMore: hm, cursor: cursor };
  }

  /** 把补页响应的游标字段写回当前响应对象 */
  function applyCursor(dst, src) {
    if (!isObj(dst) || !isObj(src)) return;
    var keys = ["has_more", "max_cursor", "cursor", "min_cursor", "offset"];
    for (var i = 0; i < keys.length; i++) {
      if (src[keys[i]] !== undefined) dst[keys[i]] = src[keys[i]];
    }
    if (isObj(dst.data) && !Array.isArray(dst.data) && isObj(src.data) && !Array.isArray(src.data)) {
      applyCursor(dst.data, src.data);
    }
  }

  /** 把 URL 里的游标参数改成新值（保留 a_bogus 等签名参数不动） */
  function withCursor(urlString, cursor) {
    if (cursor === null || cursor === undefined) return null;
    try {
      var u = new URL(urlString, win.location.href);
      var key = "max_cursor";
      if (u.searchParams.has("max_cursor")) key = "max_cursor";
      else if (u.searchParams.has("cursor")) key = "cursor";
      else if (u.searchParams.has("offset")) key = "offset";
      u.searchParams.set(key, String(cursor));
      return u.href;
    } catch (e) { return null; }
  }

  /** 在请求 body（表单或 JSON）里替换游标值；找不到游标返回 null */
  function replaceCursorInBody(bodyStr, cursor) {
    if (bodyStr === null || bodyStr === undefined) return null;
    var s = String(bodyStr);
    var pats = [
      [/(^|[&?])(max_cursor|cursor)=(-?\d+)/g, "$1$2=" + cursor],
      [/(^|[&?])(offset)=(\d+)/g, "$1$2=" + cursor],
      [/("(?:max_cursor|cursor)"\s*:\s*"?)(-?\d+)/g, "$1" + cursor],
      [/("offset"\s*:\s*"?)(-?\d+)/g, "$1" + cursor]
    ];
    for (var i = 0; i < pats.length; i++) {
      var re = pats[i][0];
      re.lastIndex = 0;
      if (re.test(s)) {
        re.lastIndex = 0;
        return s.replace(re, pats[i][1]);
      }
    }
    return null;
  }

  /** 由当前响应构造"下一页请求"（沿用原方法/头/体，只改游标） */
  function buildNextRequest(req, data) {
    if (!req || !req.url) return null;
    var c = extractCursorInfo(data);
    if (!c.hasMore || c.cursor === null) return null;
    var nextUrl = withCursor(req.url, c.cursor);
    if (!nextUrl) return null;
    var method = req.method || "GET";
    var next = { url: nextUrl, method: method, headers: {}, body: null, cursor: String(c.cursor) };
    if (isObj(req.headers)) {
      for (var k in req.headers) {
        if (Object.prototype.hasOwnProperty.call(req.headers, k)) next.headers[k] = req.headers[k];
      }
    }
    if (method !== "GET" && method !== "HEAD") {
      var nb = replaceCursorInBody(req.body, c.cursor);
      if (nb === null) return null; // body 里没有游标 → 无法翻页
      next.body = nb;
    }
    return next;
  }

  function headersToObject(h, out) {
    out = out || {};
    if (!h) return out;
    try {
      if (typeof win.Headers === "function" && h instanceof win.Headers) {
        h.forEach(function (v, k) { out[k] = v; });
        return out;
      }
      if (typeof Headers === "function" && h instanceof Headers) {
        h.forEach(function (v, k) { out[k] = v; });
        return out;
      }
      if (Array.isArray(h)) {
        h.forEach(function (p) { if (p && p.length === 2) out[p[0]] = p[1]; });
        return out;
      }
      if (isObj(h)) {
        for (var k in h) if (Object.prototype.hasOwnProperty.call(h, k)) out[k] = String(h[k]);
      }
    } catch (e) {}
    return out;
  }

  /** 记录一次 fetch 请求的 URL / 方法 / 头 / body / 游标 */
  function captureFetchRequest(input, init) {
    var req = { url: "", method: "GET", headers: {}, body: null, cursor: "0" };
    if (typeof input === "string") req.url = input;
    else if (input && typeof input.url === "string") {
      req.url = input.url;
      if (input.method) req.method = String(input.method).toUpperCase();
      headersToObject(input.headers, req.headers);
    }
    if (init) {
      if (init.method) req.method = String(init.method).toUpperCase();
      headersToObject(init.headers, req.headers);
      if (typeof init.body === "string") req.body = init.body;
      else if (init.body !== undefined && init.body !== null) {
        try { req.body = String(init.body); } catch (e) {}
      }
    }
    req.cursor = reqCursor(req.url, req.body);
    return req;
  }

  var STRIP_HEADERS = {
    "content-length": 1, "content-encoding": 1, "transfer-encoding": 1,
    "cookie": 1, "host": 1, "connection": 1, "origin": 1, "referer": 1,
    "user-agent": 1, "accept-encoding": 1
  };
  /** 复制的请求头里去掉浏览器禁止/由浏览器自动管理的头 */
  function sanitizeHeaders(headers) {
    var out = {};
    if (!isObj(headers)) return out;
    for (var k in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, k)) continue;
      var lk = String(k).toLowerCase();
      if (STRIP_HEADERS[lk] || lk.indexOf("sec-") === 0 || lk.indexOf("proxy-") === 0) continue;
      out[k] = headers[k];
    }
    return out;
  }

  /** 用原始 fetch 构造新的 Response（让 clone()/arrayBuffer() 等任何读取方式都拿到过滤后的内容） */
  function buildResponse(orig, text) {
    try {
      var R = win.Response || (typeof Response !== "undefined" ? Response : null);
      var H = win.Headers || (typeof Headers !== "undefined" ? Headers : null);
      if (R && H && orig.status >= 200 && orig.status <= 599) {
        var h = new H();
        try {
          orig.headers.forEach(function (v, k) {
            var lk = String(k).toLowerCase();
            if (lk === "content-length" || lk === "content-encoding" || lk === "transfer-encoding") return;
            h.set(k, v);
          });
        } catch (e) {}
        var r = new R(text, { status: orig.status, statusText: orig.statusText || "", headers: h });
        try { Object.defineProperty(r, "url", { value: orig.url || "" }); } catch (e) {}
        try { Object.defineProperty(r, "redirected", { value: !!orig.redirected }); } catch (e) {}
        return r;
      }
    } catch (e) {}
    // 兜底：原 body 已被消费时，覆盖实例方法
    try {
      orig.text = function () { return Promise.resolve(text); };
      orig.json = function () { return Promise.resolve(toJSON(text)); };
    } catch (e) {}
    return orig;
  }

  function mayPrefetch(meta, filteredText, removed) {
    try {
      if (!meta || !REFILL_SCOPES[meta.scope]) return false;
      var data = toJSON(filteredText);
      if (!extractCursorInfo(data).hasMore) return false;
      var list = getListRef(meta, data);
      var len = list ? list.length : 0;
      return removed > 0 && (len < MIN_REMAIN + 2 || removed >= 3);
    } catch (e) { return false; }
  }

  /** 预取/补页：用原始 fetch 取一页文本，失败返回 null */
  function fetchPageText(req) {
    var f = rawFetchRef;
    if (typeof f !== "function") return Promise.resolve(null);
    try {
      var init = { method: req.method || "GET", credentials: "include", headers: sanitizeHeaders(req.headers) };
      if (init.method !== "GET" && init.method !== "HEAD" && req.body !== null && req.body !== undefined) init.body = req.body;
      return f.call(win, req.url, init).then(function (r) {
        if (!r || r.ok === false) return null;
        return r.text();
      }).catch(function (e) { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  /** XHR 路径的同步补页请求（同步 XHR，绕过自身 hook） */
  function syncPageText(req) {
    if (!rawXhrOpen || !rawXhrSend) return null;
    try {
      var X = win.XMLHttpRequest;
      if (typeof X !== "function") return null;
      var x = new X();
      rawXhrOpen.call(x, req.method || "GET", req.url, false);
      var headers = sanitizeHeaders(req.headers);
      for (var k in headers) {
        if (!Object.prototype.hasOwnProperty.call(headers, k)) continue;
        try { rawXhrSetHeader.call(x, k, headers[k]); } catch (e) {}
      }
      var body = (req.method !== "GET" && req.method !== "HEAD" && req.body !== null && req.body !== undefined) ? req.body : null;
      rawXhrSend.call(x, body);
      if (x.status >= 200 && x.status < 300 && typeof x.responseText === "string") return x.responseText;
    } catch (e) { warn("同步补页请求失败", e); }
    return null;
  }

  /** fetch 路径：过滤后剩余不足 MIN_REMAIN 时，向后翻页补齐并合并进当前响应 */
  async function refillAsync(meta, res, req, rules) {
    if (!meta || !REFILL_SCOPES[meta.scope]) return res;
    var data = toJSON(res.text);
    var list = getListRef(meta, data);
    if (!list || list.length >= MIN_REMAIN) return res;
    var changed = false;
    var curReq = req;
    for (var step = 0; step < MAX_REFILL_ASYNC; step++) {
      if (list.length >= MIN_REMAIN) break;
      var nextReq = buildNextRequest(curReq, data);
      if (!nextReq) break;
      var text = await fetchPageText(nextReq);
      if (text === null) break;
      var pr = await processResponseAsync(meta, text, rules, { stats: false });
      if (!pr.total) break;
      var pageData = toJSON(pr.text);
      var pageList = getListRef(meta, pageData);
      if (!pageList) break;
      if (pr.hits && pr.hits.length) addStats(pr.hits);
      for (var i = 0; i < pageList.length; i++) list.push(pageList[i]);
      applyCursor(data, pageData);
      changed = true;
      curReq = nextReq;
      if (list.length >= MIN_REMAIN) break;
      if (!pageList.length && !extractCursorInfo(data).hasMore) break;
    }
    if (!changed) return res;
    return { text: JSON.stringify(data), removed: res.removed, total: res.total, hits: res.hits };
  }

  /** XHR 路径：同步补页（最多 MAX_REFILL_SYNC 页） */
  function refillSync(meta, res, req, rules) {
    if (!meta || !REFILL_SCOPES[meta.scope]) return res;
    var data = toJSON(res.text);
    var list = getListRef(meta, data);
    if (!list || list.length >= MIN_REMAIN) return res;
    var changed = false;
    var curReq = req;
    for (var step = 0; step < MAX_REFILL_SYNC; step++) {
      if (list.length >= MIN_REMAIN) break;
      var nextReq = buildNextRequest(curReq, data);
      if (!nextReq) break;
      var text = syncPageText(nextReq);
      if (text === null) break;
      var pr = processResponseSync(meta, text, rules, { stats: false });
      if (!pr.total) break;
      var pageData = toJSON(pr.text);
      var pageList = getListRef(meta, pageData);
      if (!pageList) break;
      if (pr.hits && pr.hits.length) addStats(pr.hits);
      for (var i = 0; i < pageList.length; i++) list.push(pageList[i]);
      applyCursor(data, pageData);
      changed = true;
      curReq = nextReq;
      if (list.length >= MIN_REMAIN) break;
      if (!pageList.length && !extractCursorInfo(data).hasMore) break;
    }
    if (!changed) return res;
    return { text: JSON.stringify(data), removed: res.removed, total: res.total, hits: res.hits };
  }

  /** 预取：从 firstReq 开始请求并过滤，不足则继续翻页，返回最终合并后的过滤结果 */
  async function refillPagesAsync(meta, firstReq, rules) {
    var req = firstReq;
    var accData = null;
    var removedTotal = 0, totalTotal = 0, hitsAll = [];
    for (var step = 0; step < MAX_PREFETCH_PAGES; step++) {
      var text = await fetchPageText(req);
      if (text === null) break;
      var pr = await processResponseAsync(meta, text, rules, { stats: false });
      if (!pr.total) break;
      removedTotal += pr.removed;
      totalTotal += pr.total;
      if (pr.hits && pr.hits.length) hitsAll = hitsAll.concat(pr.hits);
      var pageData = toJSON(pr.text);
      var pageList = getListRef(meta, pageData);
      if (!pageList) break;
      if (!accData) {
        accData = pageData;
      } else {
        var accList = getListRef(meta, accData);
        if (!accList) break;
        for (var i = 0; i < pageList.length; i++) accList.push(pageList[i]);
        applyCursor(accData, pageData);
      }
      var curList = getListRef(meta, accData);
      if (curList && curList.length >= MIN_REMAIN) break;
      var nxt = buildNextRequest(req, accData);
      if (!nxt || String(nxt.cursor) === String(req.cursor)) break;
      req = nxt;
    }
    if (!accData || totalTotal === 0) return null;
    return { text: JSON.stringify(accData), removed: removedTotal, total: totalTotal, hits: hitsAll };
  }

  /** 异步预取下一页并放入缓存；页面真正翻页时按 cursor 直接命中 */
  function schedulePrefetch(meta, filteredText, req, rules) {
    try {
      if (!meta || !REFILL_SCOPES[meta.scope]) return;
      if (typeof rawFetchRef !== "function") return;
      var data = toJSON(filteredText);
      var nextReq = buildNextRequest(req, data);
      if (!nextReq) return;
      var key = cacheKeyFor(meta, nextReq.cursor, nextReq);
      if (Object.prototype.hasOwnProperty.call(nextCache, key) || nextInflight[key]) return;
      nextInflight[key] = true;
      refillPagesAsync(meta, nextReq, rules).then(function (entry) {
        delete nextInflight[key];
        if (!entry || !(entry.total > 0)) return;
        // 过滤后整页为空的预取结果不缓存，否则页面命中缓存会拿到空列表直接断档
        try {
          var entryList = getListRef(meta, toJSON(entry.text));
          if (!entryList || !entryList.length) return;
        } catch (e) {}
        cachePut(key, entry);
      }).catch(function () { delete nextInflight[key]; });
    } catch (e) {}
  }

  /* --- 全批过滤兜底（v2.3.10，v2.4.1 移除自动合成切换）：
   * 推荐页 tab/feed 没有游标且签名 URL 不能重放补页；一次返回的一批（约 6 条）若全部命中规则，
   * 过滤成空数组会让客户端认为已到底，表现为「切换下一个视频没反应 / 像没准备好」。
   * 这里在整批被过滤空时暂留 1 条可播放普通视频作「桥」，保证 feed 列表非空；
   * 不再派发任何合成滚轮/按键（真机证实会误触发「跳回上一个」或「无故连跳好几条」），
   * 由用户手动切下一条时客户端自己发起新签名的下一页请求。 */
  // 只有竖向连续播放的 feed 才需要防断档；用户主页/合集/搜索/相关推荐等列表过滤空是正常结果，不兜底
  var BRIDGE_SCOPES = { "xhr-tab": 1, "xhr-follow": 1, "xhr-familiar": 1, "xhr-channel": 1 };
  // 只有竖向 feed 才做补页/预取：用户主页/合集/搜索/相关推荐等是网格或列表页，补页和同步 XHR 会拖慢页面
  var REFILL_SCOPES = BRIDGE_SCOPES;

  function pickBridgeItem(meta, origData) {
    var origList = getListRef(meta, origData);
    if (!origList || !origList.length) return null;
    var playableFallback = null, anyFallback = null;
    for (var i = 0; i < origList.length; i++) {
      var item = origList[i];
      var a = extractAweme(meta, item);
      if (!isObj(a)) continue;
      var rawId = a.aweme_id !== undefined && a.aweme_id !== null ? a.aweme_id : a.awemeId;
      if (rawId === undefined || rawId === null || rawId === "") continue;
      var id = String(rawId);
      var info = parseAwemeInfo(a);
      var v = a.video;
      var isLive = info.isLive === true || String(a.aweme_type || a.awemeType || "") === "101";
      var playable = !isLive && isObj(v) && !!(v.play_addr || v.play_addr_h264 || v.playAddr);
      if (playable && info.isAds !== true && info.isProduct !== true) return { item: item, id: id };
      if (playable && !playableFallback) playableFallback = { item: item, id: id };
      if (!anyFallback) anyFallback = { item: item, id: id };
    }
    return playableFallback || anyFallback;
  }

  /** 过滤后列表为空时从原始响应里暂留 1 条桥接视频；没有可留的返回原结果 */
  function ensureNonEmptyBridge(meta, res, rawText) {
    try {
      if (!meta || !BRIDGE_SCOPES[meta.scope]) return res;
      if (!res || !(res.removed > 0)) return res;
      var data = toJSON(res.text);
      var list = getListRef(meta, data);
      if (!list || list.length > 0) return res;
      if (!rawText) return res;
      var pick = pickBridgeItem(meta, toJSON(rawText));
      if (!pick) return res;
      list.push(pick.item);
      log("过滤器 " + meta.scope + "：本批全部命中过滤，暂留 1 条兜底（" + pick.id + "）防止推荐流断档，请手动切下一条");
      return { text: JSON.stringify(data), removed: res.removed, total: res.total, hits: res.hits, bridge: true };
    } catch (e) {
      warn("过滤兜底保留失败", e);
      return res;
    }
  }


  function safeRender(boxId, fn) {
    var box = null;
    try {
      fn();
    } catch (e) {
      warn("面板渲染失败 " + boxId, e);
      box = el(boxId);
      if (box) box.innerHTML = '<p class="hint" style="color:#f53f3f">渲染出错：' + esc(String((e && e.message) || e)) + "（请把这条信息反馈给开发者）</p>";
      return;
    }
    // v1.0.14+1.0.16：渲染后校验容器确实有内容；空则再试一次（防 SPA 竞态清空）
    box = el(boxId);
    if (box && !box.innerHTML.length) {
      warn(boxId + " 渲染后为空——重试一次");
      try { fn(); } catch (e2) {}
      if (box && !box.innerHTML.length) {
        box.innerHTML = '<p class="hint" style="color:#f53f3f">[' + boxId + '] 渲染两次后仍为空。版本 ' + SCRIPT_VERSION + '。请截图 F12 控制台含「抖音优化」的日志反馈。</p>';
        log(boxId + " 两次渲染后仍为空");
      }
    }
  }
  function mk(tag, cls, text, attrs) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
    return n;
  }
  function chapterSavedText(ms) {
    var n = Math.max(0, Number(ms) || 0);
    if (!n) return "0 秒";
    if (n >= 60000) return Math.floor(n / 60000) + " 分 " + Math.round(n % 60000 / 1000) + " 秒";
    return Math.round(n / 1000) + " 秒";
  }
  function buildPanel() {
    if (el("dy-rf-mask")) return;
    ensureDelegates();
    if (!el("dy-rf-panel-style")) {
      var style = doc.createElement("style");
      style.id = "dy-rf-panel-style";
      style.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }

    var mask = mk("div");
    mask.id = "dy-rf-mask";
    var panelEl = mk("div", "", null, { id: "dy-rf-panel", "data-theme": uiTheme() });

    // 顶栏：品牌 + 版本 + 运行中 + 浅/深切换 + 关闭
    var head = mk("header", "p-head");
    var brand = mk("div", "brand");
    brand.appendChild(mk("span", "brand-mark"));
    brand.appendChild(mk("span", "brand-title", "抖音优化"));
    brand.appendChild(mk("span", "ver num", "v" + SCRIPT_VERSION));
    head.appendChild(brand);
    head.appendChild(mk("span", "head-sp"));
    var live = mk("span", "live");
    live.appendChild(mk("i"));
    live.appendChild(doc.createTextNode("运行中"));
    head.appendChild(live);
    head.appendChild(mk("button", "icon-btn", "×", { "data-act": "close", title: "关闭（Esc）", "aria-label": "关闭设置" }));
    panelEl.appendChild(head);

    // 常驻当前视频状态轨（可核对的时间标尺 + 4 等分遥测）
    var rail = mk("section", "rail", null, { "aria-label": "当前视频状态轨" });
    var railHead = mk("div", "rail-head");
    railHead.appendChild(mk("span", "rail-eyebrow", "当前视频"));
    railHead.appendChild(mk("span", "rail-title", "", { id: "dy-rf-rail-title" }));
    railHead.appendChild(mk("span", "rail-author", "", { id: "dy-rf-rail-author" }));
    rail.appendChild(railHead);
    var ruler = mk("div", "ruler");
    ruler.appendChild(mk("div", "ruler-track", null, { id: "dy-rf-ruler-track" }));
    ruler.appendChild(mk("div", "ruler-ticks", null, { id: "dy-rf-ruler-ticks" }));
    ruler.appendChild(mk("div", "ruler-labels", null, { id: "dy-rf-ruler-labels" }));
    ruler.appendChild(mk("div", "rail-tip", "", { id: "dy-rf-rail-tip" }));
    rail.appendChild(ruler);
    var telemetry = mk("div", "telemetry");
    [["画质", "dy-rf-tel-quality"], ["章节策略", "dy-rf-tel-chapter"], ["已屏蔽", "dy-rf-tel-blocked"], ["省下时长", "dy-rf-tel-saved"]].forEach(function (t) {
      var cell = mk("div", "tel");
      cell.appendChild(mk("span", "tel-k", t[0]));
      cell.appendChild(mk("span", "tel-v num", "", { id: t[1] }));
      telemetry.appendChild(cell);
    });
    rail.appendChild(telemetry);
    panelEl.appendChild(rail);

    // 主体：左导航 + 内容
    var main = mk("div", "p-main");
    var nav = mk("nav", "p-nav", null, { "aria-label": "设置导航" });
    var navDefs = [
      ["tab:play", "播放体验", "M4 7h16M4 12h16M4 17h10", "on"],
      ["tab:filter", "视频过滤", "M4 5h16l-6 7v6l-4 2v-8z", ""],
      ["tab:stats", "记录复盘", "M4 20v-8m6 8V4m6 16v-6m4 6H2", ""]
    ];
    navDefs.forEach(function (d) {
      var item = mk("button", "nav-item" + (d[3] ? " on" : ""), null, { "data-act": d[0] });
      // 拆分拼接，避免静态扫描把 SVG 命名空间误判为 GM_xmlhttpRequest 请求域名
      var svgNs = "http" + "://www.w3.org/2000/svg";
      var svg = doc.createElementNS(svgNs, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      var path = doc.createElementNS(svgNs, "path");
      path.setAttribute("d", d[2]);
      svg.appendChild(path);
      item.appendChild(svg);
      item.appendChild(doc.createTextNode(d[1]));
      if (d[0] === "tab:filter") item.appendChild(mk("span", "nav-badge", "", { id: "dy-rf-nav-rule-count" }));
      nav.appendChild(item);
    });
    nav.appendChild(mk("div", "nav-sp"));
    var legend = mk("div", "nav-legend");
    legend.appendChild(mk("i"));
    legend.appendChild(doc.createTextNode("橙色 = 营销章节"));
    nav.appendChild(legend);
    var navFoot = mk("div", "nav-foot");
    navFoot.appendChild(mk("button", "", "规则写法 / 兼容说明", { "data-act": "tab:help" }));
    nav.appendChild(navFoot);
    main.appendChild(nav);

    var body = mk("div", "p-body");
    body.appendChild(mk("div", "tab-page on", "", { id: "dy-rf-tab-quality" }));
    body.appendChild(mk("div", "tab-page", "", { id: "dy-rf-tab-filter" }));
    body.appendChild(mk("div", "tab-page", "", { id: "dy-rf-tab-stats" }));
    body.appendChild(mk("div", "tab-page", "", { id: "dy-rf-tab-help" }));
    main.appendChild(body);
    panelEl.appendChild(main);

    panelEl.appendChild(mk("div", "", "", { id: "dy-rf-form" }));

    var foot = mk("footer", "p-foot");
    var saved = mk("span", "saved");
    saved.appendChild(mk("i"));
    saved.appendChild(doc.createTextNode("设置已自动保存"));
    foot.appendChild(saved);
    foot.appendChild(mk("kbd", "", "Esc"));
    foot.appendChild(doc.createTextNode("关闭"));
    foot.appendChild(mk("kbd", "", "J"));
    foot.appendChild(doc.createTextNode("清屏"));
    foot.appendChild(mk("span", "sp"));
    foot.appendChild(mk("button", "btn primary", "完成", { "data-act": "save" }));
    panelEl.appendChild(foot);

    mask.appendChild(panelEl);
    log("面板已用 createElement 逐元素创建（CSP 兜底）");
    (doc.body || doc.documentElement).appendChild(mask);

    // 预建 toast 节点，保证首次操作也有可见反馈
    if (!el("dy-rf-toast")) {
      var toastNode = mk("div");
      toastNode.id = "dy-rf-toast";
      (doc.body || doc.documentElement).appendChild(toastNode);
    }

    safeRender("dy-rf-tab-quality", renderQualityTab);
    safeRender("dy-rf-tab-filter", renderFilterTab);
    safeRender("dy-rf-tab-stats", renderStatsTab);
    safeRender("dy-rf-tab-help", renderHelpTab);
    renderRail();
  }

  /** 画质状态文案（状态轨与「播放体验」页共用，避免一个显示 1080P 一个还在等待） */
  function qualityStatusHtml() {
    if (!isQualityAutoEnabled()) return '<span class="setting-status">不执行</span>';
    var aDef = autoQualityState.selected !== null ? getQualityDefinition(autoQualityState.selected) : null;
    if (aDef) {
      return '<span class="setting-status">' + esc(aDef.gearName) +
        (autoQualityState.fallback ? ' <span style="color:var(--accent-text)">（卡顿降级）</span>' : '') +
        (autoQualityState.userOverride ? ' <span>（本视频手动）</span>' : '') + '</span>';
    }
    if (autoQualityState.unavailable) return '<span class="setting-status">未检测到画质菜单（保持播放器默认）</span>';
    if (autoQualityNoVideo()) return '<span class="setting-status">暂未检测到视频（打开正片后自动生效）</span>';
    if (autoQualityIsPreview()) return '<span class="setting-status">当前为网格预览视频，不参与自动画质</span>';
    return '<span class="setting-status"><span class="pulse"><i></i><i></i><i></i></span>等待画质菜单…</span>';
  }
  function qualityLineText() {
    if (!isQualityAutoEnabled()) return "默认不执行，画质完全交给播放器自己决定。";
    var aDef = autoQualityState.selected !== null ? getQualityDefinition(autoQualityState.selected) : null;
    if (aDef) return "已切到最高可用档" + (autoQualityState.fallback ? "（高画质卡顿已降档）" : "");
    if (autoQualityState.unavailable) return "8 秒内未检测到画质菜单，本视频保持播放器默认。";
    if (autoQualityNoVideo()) return "暂未检测到视频，打开正片后最多等 8 秒读取画质菜单。";
    if (autoQualityIsPreview()) return "当前只是主页悬停预览视频（blob），不参与自动切画质。";
    return "等待读取播放器画质菜单（最多 8 秒，超时后保持默认）。";
  }
  function updateQualityStatusUI() {
    try {
      var s = el("dy-rf-quality-status");
      if (s) s.innerHTML = qualityStatusHtml();
      var l = el("dy-rf-quality-line");
      if (l) l.textContent = qualityLineText();
    } catch (e) {}
  }

  /** 常驻状态轨：同构细轨橙段 + 命中刻度 + 两端时间码 + 4 等分等宽遥测 */
  function renderRail() {
    var track = el("dy-rf-ruler-track");
    if (!track) return;
    var v = activeVideoEl();
    var durSec = v ? chapterNum(v.duration) : null;
    var totalMs = durSec !== null && durSec > 0 ? durSec * 1000 : 0;
    var rec = isChapterSkipEnabled() && v ? chapterResolveRecord(v) : null;
    if (rec && chapterIsIgnored(rec)) rec = null;
    var segs = rec && totalMs > 0 ? chapterComputeSegments(rec, totalMs) : [];

    // 当前视频标题与作者（只从当前播放视频所在容器读取，避免串台）
    var titleText = "当前视频", authorText = "";
    try {
      if (v && v.closest) {
        var host = v.closest('[data-e2e="feed-active-video"]') || v.closest("[data-e2e-video-id]") || v.parentElement;
        if (host) {
          var d = host.querySelector('[data-e2e="video-desc"],[data-e2e="desc"],.video-info-desc');
          if (d && d.textContent.trim()) titleText = d.textContent.trim().slice(0, 60);
          var a = host.querySelector('[data-e2e="author-name"],[data-e2e="user-name"],.author-name');
          if (a && a.textContent.trim()) authorText = "@" + a.textContent.trim().slice(0, 24);
        }
      }
    } catch (e) {}
    el("dy-rf-rail-title").textContent = titleText;
    el("dy-rf-rail-author").textContent = authorText;
    if (el("dy-rf-nav-rule-count")) {
      var ruleCount = (draftRules || getRules()).length;
      el("dy-rf-nav-rule-count").textContent = String(ruleCount);
    }

    // 细轨：播放头 + 营销章节橙段 + 命中刻度
    track.textContent = "";
    var curSec = v ? chapterNum(v.currentTime) : null;
    var played = totalMs > 0 && curSec !== null ? Math.max(0, Math.min(100, curSec / durSec * 100)) : 0;
    var playedEl = mk("div", "played");
    playedEl.style.width = played.toFixed(2) + "%";
    track.appendChild(playedEl);
    var seg = segs.length ? segs[0] : null;
    var segStart = seg ? seg.start : 0;
    var segEnd = seg ? (seg.openEnded ? Math.max(seg.start, seg.end - CHAPTER_TAIL_SHRINK_MS) : seg.end) : 0;
    if (seg) {
      var adEl = mk("div", "ad", "", { "data-act": "rail-skip", title: "营销章节 " + chapterFmtSec(segStart) + "-" + chapterFmtSec(segEnd) + (seg.label ? "：" + seg.label : "") + " · 点击跳过" });
      adEl.style.left = seg.left.toFixed(2) + "%";
      adEl.style.width = seg.width.toFixed(2) + "%";
      var tip = el("dy-rf-rail-tip");
      adEl.addEventListener("mouseenter", function () {
        if (!tip) return;
        tip.innerHTML = "<b>营销章节</b> " + esc(chapterFmtSec(segStart) + "-" + chapterFmtSec(segEnd)) + " · 点击跳过";
        tip.style.left = Math.min(78, Math.max(0, seg.left)) + "%";
        tip.className = "rail-tip show";
      }, false);
      adEl.addEventListener("mouseleave", function () { if (tip) tip.className = "rail-tip"; }, false);
      track.appendChild(adEl);
    }
    var hits = recentRuleHits.slice(0, 8);
    for (var hi = 0; hi < hits.length; hi++) {
      var hitEl = mk("div", "hit", "", { title: "命中：" + (hits[hi].rule || "") + " · " + (hits[hi].scope || "") });
      hitEl.style.left = ((hi + 1) / (hits.length + 1) * 100).toFixed(2) + "%";
      track.appendChild(hitEl);
    }

    // 8 条刻度（每 30 秒 / 每 12.5%）
    var ticks = el("dy-rf-ruler-ticks");
    ticks.textContent = "";
    for (var ti = 0; ti <= 8; ti++) {
      var tk = mk("i", ti % 2 === 0 ? "major" : "");
      tk.style.left = (ti * 12.5) + "%";
      ticks.appendChild(tk);
    }
    // 两端时间码 + 章节标签
    var labels = el("dy-rf-ruler-labels");
    labels.textContent = "";
    labels.appendChild(mk("span", "s0", "00:00"));
    if (seg) {
      var adLabel = mk("span", "ad-l", "营销 " + chapterFmtSec(segStart) + "-" + chapterFmtSec(segEnd));
      adLabel.style.left = seg.left.toFixed(2) + "%";
      labels.appendChild(adLabel);
    }
    labels.appendChild(mk("span", "sE", totalMs > 0 ? chapterFmtSec(totalMs) : "00:00"));

    // 4 等分遥测：画质 / 章节策略 / 已屏蔽 / 省下时长
    var qv = el("dy-rf-tel-quality");
    if (!isQualityAutoEnabled()) {
      qv.className = "tel-v num";
      qv.textContent = "不执行";
    } else if (autoQualityState.selected !== null) {
      var def = getQualityDefinition(autoQualityState.selected);
      qv.className = "tel-v num";
      qv.textContent = def ? def.gearName : "已切换";
    } else if (autoQualityState.unavailable) {
      qv.className = "tel-v num";
      qv.textContent = "未检测到菜单";
    } else if (autoQualityNoVideo()) {
      qv.className = "tel-v num";
      qv.textContent = "暂未检测到视频";
    } else if (autoQualityIsPreview()) {
      qv.className = "tel-v num";
      qv.textContent = "预览不参与";
    } else {
      qv.innerHTML = '<span class="pulse"><i></i><i></i><i></i></span> 等待画质菜单…';
      qv.className = "tel-v";
    }
    var cv = el("dy-rf-tel-chapter");
    cv.className = "tel-v num accent";
    cv.textContent = !isChapterSkipEnabled() ? "已关闭" : (chapterSkipDelay() ? chapterSkipDelay() + "s 倒计时" : "仅提示");
    el("dy-rf-tel-blocked").textContent = getStats().total + " 条";
    try {
      var cs = gv(KEY.chapterStats, { savedMs: 0 });
      el("dy-rf-tel-saved").textContent = chapterSavedText(cs && cs.savedMs);
    } catch (e) { el("dy-rf-tel-saved").textContent = "0 秒"; }
    updateQualityStatusUI();
  }

  function closePanel() {
    if (panelKeepAlive) { clearInterval(panelKeepAlive); panelKeepAlive = null; }
    if (railTimer) { clearInterval(railTimer); railTimer = null; }
    // 注意：qualityTimer 是 init 级常驻定时器（降级兜底/自动画质），关闭面板不能停掉
    var m = el("dy-rf-mask");
    if (m && m.parentNode) m.parentNode.removeChild(m);
  }
  var panelKeepAlive = null;
  var railTimer = null;
  var qualityTimer = null;
  function openPanel(tabName) {
    buildPanel();
    // v1.0.18：只接受合法页签名（菜单回调可能把 event 当 tabName 传入）
    if (tabName === "quality") tabName = "play";
    if (tabName === "play" || tabName === "filter" || tabName === "stats" || tabName === "help") switchTab(tabName);
    if (railTimer) clearInterval(railTimer);
    railTimer = setInterval(function () { if (el("dy-rf-mask")) renderRail(); }, 1000);
    // v1.0.16：面板 keep-alive——SPA 竞态可能清空面板内容，定时检测并重渲染
    if (panelKeepAlive) clearInterval(panelKeepAlive);
    var checkCount = 0;
    panelKeepAlive = setInterval(function () {
      var mask = el("dy-rf-mask");
      if (!mask) { clearInterval(panelKeepAlive); panelKeepAlive = null; return; }
      checkCount++;
      if (checkCount > 200) { clearInterval(panelKeepAlive); panelKeepAlive = null; return; }
      var q = el("dy-rf-tab-quality");
      var f = el("dy-rf-tab-filter");
      var s = el("dy-rf-tab-stats");
      var h = el("dy-rf-tab-help");
      if (q && !q.innerHTML.length) { log("keep-alive: quality 页签被清空，重渲染"); safeRender("dy-rf-tab-quality", renderQualityTab); }
      if (f && !f.innerHTML.length) { log("keep-alive: filter 页签被清空，重渲染"); safeRender("dy-rf-tab-filter", renderFilterTab); }
      if (s && !s.innerHTML.length) { log("keep-alive: stats 页签被清空，重渲染"); safeRender("dy-rf-tab-stats", renderStatsTab); }
      if (h && !h.innerHTML.length) { log("keep-alive: help 页签被清空，重渲染"); safeRender("dy-rf-tab-help", renderHelpTab); }
    }, 500);
  }

  function switchTab(name) {
    if (name === "quality") name = "play";
    if (name !== "play" && name !== "filter" && name !== "stats" && name !== "help") return;
    var navBtns = doc.querySelectorAll('#dy-rf-panel .nav-item');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].className = navBtns[i].getAttribute("data-act") === "tab:" + name ? "nav-item on" : "nav-item";
    }
    var footBtn = doc.querySelector('#dy-rf-panel .nav-foot button');
    if (footBtn) footBtn.className = name === "help" ? "on" : "";
    var pages = doc.querySelectorAll("#dy-rf-panel .tab-page");
    for (var j = 0; j < pages.length; j++) pages[j].className = "tab-page";
    var ids = { play: "dy-rf-tab-quality", filter: "dy-rf-tab-filter", stats: "dy-rf-tab-stats", help: "dy-rf-tab-help" };
    var cur = el(ids[name]);
    if (cur) cur.className = "tab-page on";
    if (name === "stats") safeRender("dy-rf-tab-stats", renderStatsTab);
    if (name === "filter") { var navCount = el("dy-rf-nav-rule-count"); if (navCount) navCount.textContent = String((draftRules || getRules()).length); }
    hideForm();
    renderRail();
  }

  /* --- 画质 Tab --- */

  var previewToastMode = "countdown";
  function previewMiniToastHtml(mode) {
    var delay = chapterSkipDelay() || 3;
    var left = mode === "countdown" ? delay : 3;
    var pct = mode === "countdown" ? 100 : 0;
    var title = mode === "skipped" ? "已跳过营销章节" : "检测到营销章节";
    var sub = mode === "skipped" ? "撤销后仅提示 · 00:35-00:59"
      : mode === "manual" ? "仅提示不自动跳 · 00:35-00:59"
      : left + "s 后自动跳过 · 00:35-00:59";
    return '<div class="mini-toast ' + mode + '">' +
      '<div class="mini-count num">' + left + 's</div>' +
      '<div class="mini-body"><div class="mini-title">' + title + '</div><div class="mini-sub">' + sub + '</div>' +
      '<div class="mini-bar"><i style="width:' + pct + '%"></i></div></div>' +
      '<div class="mini-acts"><button type="button" class="mini-btn primary">' + (mode === "skipped" ? "撤销" : "立即跳过") + '</button>' +
      '<button type="button" class="mini-btn">不跳过视频</button>' +
      '<button type="button" class="mini-btn ghost">×</button></div></div>';
  }

  function renderQualityTab() {
    var enabled = isQualityAutoEnabled();
    var status = '<div id="dy-rf-quality-status">' + qualityStatusHtml() + '</div>';
    var chapOn = isChapterSkipEnabled();
    var delay = chapterSkipDelay();
    var countdownBtns = [["2", "2 秒"], ["3", "3 秒"], ["5", "5 秒"], ["0", "仅提示"]].map(function (o) {
      return '<button class="' + (Number(o[0]) === delay ? "on" : "") + '" data-act="chapter-delay" data-val="' + o[0] + '">' + o[1] + "</button>";
    }).join("");
    var ig = chapterIgnoredLists();
    var igChips = ig.ids.map(function (v) {
      return '<span class="chip id"><span class="ckind">视频</span>' + esc(v) +
        '<button type="button" data-act="ignore-del" data-kind="id" data-val="' + esc(v) + '" title="移除">×</button></span>';
    }).concat(ig.authors.map(function (v) {
      return '<span class="chip author"><span class="ckind">作者</span>' + esc(v) +
        '<button type="button" data-act="ignore-del" data-kind="author" data-val="' + esc(v) + '" title="移除">×</button></span>';
    })).join("");
    var previewTabs = [["countdown", "倒计时"], ["manual", "仅提示"], ["skipped", "已跳过"]].map(function (m) {
      return '<button class="' + (previewToastMode === m[0] ? "on" : "") + '" data-act="preview-ct" data-val="' + m[0] + '">' + m[1] + '</button>';
    }).join("");
    var qualityLine = qualityLineText();
    var chapterLine = !chapOn ? "已关闭：不提示也不跳过营销章节。"
      : delay ? delay + " 秒内无操作才自动跳过，期间可立即跳过或不跳此视频。"
      : "仅提示不自动跳过，由你手动决定是否跳过。";

    var qBox = el("dy-rf-tab-quality");
    if (!qBox) return;
    qBox.innerHTML =
      '<div class="page-head"><h1>播放体验</h1><p>画质与营销章节如何生效</p></div>' +

      '<section class="block">' +
        '<div class="block-head"><h2>自动最高画质</h2><span class="sp"></span><span class="chip-state">' + (enabled ? "已开启" : "不执行") + '</span></div>' +
        '<div class="setting">' +
          '<div class="setting-ctl"><button type="button" class="sw ' + (enabled ? "on" : "") + '" data-act="toggle-quality-auto" aria-label="自动最高画质"></button></div>' +
          '<div><div class="setting-title">让当前视频切到最高可用档</div><div class="setting-line">' + esc(qualityLine) + '</div>' +
            '<div class="setting-detail" id="dy-rf-quality-detail" hidden>每个视频只决定一次：稳定播放 2 秒且你 1.5 秒未操作时，读取播放器画质菜单并点选最高可用档；高画质 7 秒无进展自动降回 1080P；你手动点过画质后本视频不再自动切换。不写 sessionStorage.MANUAL_SWITCH，也不记忆手动画质选择。</div>' +
            '<button type="button" class="detail-toggle" data-act="toggle-detail" data-target="dy-rf-quality-detail">展开说明</button></div>' +
          status +
        '</div>' +
      '</section>' +

      '<section class="block">' +
        '<div class="block-head"><h2>营销章节</h2><span class="sp"></span><span class="chip-state accent">' + (!chapOn ? "已关闭" : delay ? "已开启 · " + delay + "s 倒计时" : "已开启 · 仅提示") + '</span></div>' +
        '<div class="setting">' +
          '<div class="setting-ctl"><button type="button" class="sw ' + (chapOn ? "on" : "") + '" data-act="toggle-skip-chapter" aria-label="营销章节提示与跳过"></button></div>' +
          '<div><div class="setting-title">识别并提示视频内的营销章节</div><div class="setting-line">进度条以橙色标出，进入前先在视频右下角提示，不打断正在看的内容。</div></div>' +
          '<div class="setting-status">' + (chapOn ? "生效中" : "已停用") + '</div>' +
        '</div>' +
        '<div class="setting stack">' +
          '<div><div class="setting-title">进入章节后的等待时间</div><div class="setting-line">' + esc(chapterLine) + '</div></div>' +
          '<div class="seg accent">' + countdownBtns + '</div>' +
        '</div>' +
        '<div class="preview-box">' +
          '<div class="preview-head"><span>视频右下角提示框 · 三种状态</span><div class="preview-tabs">' + previewTabs + '</div></div>' +
          previewMiniToastHtml(previewToastMode) +
          '<div class="preview-foot"><span class="hint">左橙竖条 + 34px 橙圆倒计时 + 贴底细进度条；点击状态轨或视频进度条橙段可直接跳过。</span></div>' +
        '</div>' +
      '</section>' +

      '<section class="block">' +
        '<div class="block-head"><h2>章节例外</h2><span class="sp"></span><span class="chip-count">' + (ig.ids.length + ig.authors.length) + ' 项</span></div>' +
        '<div class="chip-input"><input class="inp" id="dy-rf-ignore-input" placeholder="输入视频 ID（纯数字）或作者昵称，回车添加"><button type="button" class="btn" data-act="ignore-add">添加例外</button></div>' +
        '<div class="chips">' + (igChips || '<span class="hint">暂无例外，列出的视频或作者不提示也不跳过。</span>') + '</div>' +
        '<div class="block-note">「不跳过视频」会把当前视频加入这里；撤销过跳过的「视频:章节」单独持久记录，不占这里的位置。</div>' +
      '</section>';
  }

  function savePanel() {
    saveFilterFromUI();
    showToast("设置已保存");
  }

  /* --- 过滤规则 Tab --- */

  var draftRules = null;
  var draftFilterEnable = null;
  var editingUuid = null;
  var ruleSearchQuery = "";
  var ruleStateFilter = "all";

  function renderPendingHtml() {
    try {
      var pending = gv(KEY.pendingRules, null);
      if (!Array.isArray(pending) || !pending.length) return "";
      var d = diffRules(getRules(), pending);
      var names = function (arr) { return arr.slice(0, 6).map(esc).join("、") + (arr.length > 6 ? " 等 " + arr.length + " 条" : ""); };
      var row = function (tag, cls, label, arr) {
        return arr.length ? '<div class="diff-row"><span class="diff-tag ' + cls + '">' + label + '</span><span>' + names(arr) + '</span></div>' : "";
      };
      return '<div class="diff" id="dy-rf-pending">' +
        '<div class="diff-top"><b>远程规则有更新</b><span class="chip-state blue">待确认</span>' +
        '<span class="diff-meta num">本地 ' + getRules().length + ' 条 → 远程 ' + pending.length + ' 条</span></div>' +
        '<div class="diff-rows">' + row("add", "add", "新增", d.added) + row("mod", "mod", "修改", d.changed) + row("del", "del", "删除", d.removed) + '</div>' +
        '<div class="diff-acts"><button type="button" class="btn primary sm" data-act="apply-pending-rules">应用更新</button>' +
        '<button type="button" class="btn sm" data-act="ignore-pending-rules">忽略本次</button>' +
        '<span class="diff-note">不自动覆盖本地修改，每 30 分钟最多检查一次</span></div></div>';
    } catch (e) { return ""; }
  }

  function renderFilterTab() {
    if (draftRules === null) draftRules = getRules().slice();
    if (draftFilterEnable === null) draftFilterEnable = gv(KEY.filterEnable, true) !== false;
    var stateBtns = [["all", "全部"], ["on", "已启用"], ["off", "已停用"]].map(function (o) {
      return '<button class="' + (ruleStateFilter === o[0] ? "on" : "") + '" data-act="rule-state" data-val="' + o[0] + '">' + o[1] + '</button>';
    }).join("");
    el("dy-rf-tab-filter").innerHTML =
      '<div class="page-head"><h1>视频过滤</h1><p>按规则移除不想看的视频，误杀可随时停用</p></div>' +
      '<div class="filter-head"><h2>规则列表</h2>' +
        '<span class="chip-state ' + (draftFilterEnable ? "green" : "") + '">' + (draftFilterEnable ? "已启用" : "已停用") + '</span>' +
        '<span class="sp"></span>' +
        '<button type="button" class="sw ' + (draftFilterEnable ? "on" : "") + '" data-act="f-enable" aria-label="启用视频过滤器"></button>' +
      '</div>' +
      (function () {
        var dry = isDryRun();
        return '<section class="block"><div class="block-head"><h2>试运行</h2><span class="sp"></span>' +
          '<span class="chip-state ' + (dry ? "accent" : "") + '">' + (dry ? "只标记，不移除" : "已关闭") + '</span></div>' +
          '<div class="setting"><div class="setting-ctl"><button type="button" class="sw ' + (dry ? "on" : "") + '" data-act="f-dry-run" aria-label="试运行模式"></button></div>' +
          '<div><div class="setting-title">命中视频只打角标提示</div><div class="setting-line">不移除视频、不写屏蔽统计；卡片左上角显示命中的规则名，可在「记录与复盘」一键放行误杀的作者或视频。</div></div></div></section>';
      })() +
      '<div class="toolbar">' +
        '<button type="button" class="btn primary" data-act="add">+ 新增规则</button>' +
        '<div class="search ' + (ruleSearchQuery ? "has" : "") + '" id="dy-rf-search-wrap">' +
          '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>' +
          '<input class="inp" id="dy-rf-rule-search" placeholder="搜索规则名、属性或规则值" value="' + esc(ruleSearchQuery) + '">' +
          '<button type="button" class="clear" data-act="rule-search-clear" title="清空搜索">×</button>' +
        '</div>' +
        '<div class="seg">' + stateBtns + '</div>' +
        '<span class="sp"></span>' +
        '<button type="button" class="btn sm" data-act="import">导入</button>' +
        '<button type="button" class="btn sm" data-act="export">导出</button>' +
        '<button type="button" class="btn sm danger" data-act="clear-all">清空</button>' +
        '<input type="file" id="dy-rf-file" accept=".json,application/json" style="display:none">' +
      '</div>' +
      '<table class="rule-table"><thead><tr>' +
        '<th style="width:42px">启用</th><th style="width:186px">规则名</th><th>条件摘要</th>' +
        '<th style="width:58px;text-align:right">命中</th><th style="width:92px">作用域</th><th style="width:78px;text-align:right">操作</th>' +
      '</tr></thead><tbody id="dy-rf-list"></tbody></table>' +
      '<div class="table-foot"><span id="dy-rf-rule-count-text"></span><span>·</span><span>兼容原脚本导出的 <code>dy-video-filter-rule.json</code></span></div>' +
      (function () {
        var syncOn = gv(KEY.ruleSyncEnable, true) !== false;
        return '<section class="block" style="margin-top:18px"><div class="block-head"><h2>规则更新</h2><span class="sp"></span>' +
          '<span class="chip-state ' + (syncOn ? "green" : "") + '">' + (syncOn ? "自动同步已开启" : "自动同步已关闭") + '</span></div>' +
          '<div class="setting">' +
            '<div class="setting-ctl"><button type="button" class="sw ' + (syncOn ? "on" : "") + '" data-act="toggle-rule-sync" aria-label="规则自动同步"></button></div>' +
            '<div><div class="setting-title">自动检查远程规则更新</div><div class="setting-line">每 30 分钟最多检查一次；发现变化时先展示差异，由你确认后再应用，不覆盖本地修改。</div></div>' +
            '<button type="button" class="btn sm" data-act="check-rule-update">检查更新</button>' +
          '</div>' + renderPendingHtml() + '</section>';
      })();
    renderRuleList();
    hideForm();
  }

  function ruleScopeText(scopes) {
    var arr = Array.isArray(scopes) ? scopes : ["all"];
    if (!arr.length) return "all";
    return esc(arr[0]) + (arr.length > 1 ? " +" + (arr.length - 1) : "");
  }
  function ruleHitCount(r) {
    try {
      var s = getStats();
      var n = Number(s.byRule[r.uuid] || s.byRule[r.name] || 0);
      return n > 0 ? n : 0;
    } catch (e) { return 0; }
  }

  function renderRuleList() {
    var tbody = el("dy-rf-list");
    if (!tbody) return;
    if (!draftRules || !draftRules.length) {
      tbody.innerHTML = '<tr><td colspan="6"><div class="empty"><svg viewBox="0 0 24 24"><path d="M4 6h16M7 12h10M10 18h4"/></svg><b>还没有规则</b>点击「+ 新增规则」或导入原版规则 JSON</div></td></tr>';
      if (el("dy-rf-rule-count-text")) el("dy-rf-rule-count-text").textContent = "显示 0 / 0 条";
      return;
    }
    var q = ruleSearchQuery.trim().toLowerCase();
    var shown = 0, html = "";
    draftRules.forEach(function (r, idx) {
      var d = r.data || {};
      var names = Array.isArray(d.ruleName) ? d.ruleName.join(",") : (d.ruleName || "");
      var scopes = Array.isArray(d.scope) ? d.scope : (d.scope ? [d.scope] : ["all"]);
      var val = String(d.ruleValue === undefined ? "" : d.ruleValue);
      var hay = ((r.name || "") + " " + names + " " + val + " " + scopes.join(" ")).toLowerCase();
      if (q && hay.indexOf(q) === -1) return;
      var on = r.enable !== false;
      if (ruleStateFilter === "on" && !on) return;
      if (ruleStateFilter === "off" && on) return;
      shown++;
      var valShort = val.length > 48 ? val.slice(0, 48) + "…" : val;
      html += '<tr class="' + (on ? "" : "off") + '">' +
        '<td><button type="button" class="sw ' + (on ? "on" : "") + '" data-act="toggle" data-i="' + idx + '" aria-label="启用规则"></button></td>' +
        '<td><div class="rule-name" title="' + esc(r.name || "未命名") + '">' + esc(r.name || "未命名") + '</div>' +
          '<div class="rule-meta">' + esc(names || "-") + (d.isFunctionHandler ? ' · <span style="color:var(--fn)">函数</span>' : "") + '</div></td>' +
        '<td><span class="rule-code" title="' + esc(val) + '">' + esc(valShort || "-") + '</span></td>' +
        '<td style="text-align:right"><span class="hit-badge">' + ruleHitCount(r) + '</span></td>' +
        '<td><span class="scope-tag">' + ruleScopeText(scopes) + '</span></td>' +
        '<td><div class="row-acts"><button type="button" data-act="edit" data-i="' + idx + '">编辑</button>' +
        '<button type="button" class="del" data-act="del" data-i="' + idx + '">删</button></div></td>' +
        "</tr>";
    });
    tbody.innerHTML = html || '<tr><td colspan="6"><div class="empty"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg><b>没有匹配的规则</b>换个关键词，或切换启用状态试试</div></td></tr>';
    if (el("dy-rf-rule-count-text")) el("dy-rf-rule-count-text").textContent = "显示 " + shown + " / " + draftRules.length + " 条";
    if (el("dy-rf-nav-rule-count")) el("dy-rf-nav-rule-count").textContent = String(draftRules.length);
  }

  function onRuleAction(node) {
    var idx = Number(node.getAttribute("data-i"));
    var act = node.getAttribute("data-act");
    if (act === "toggle") {
      draftRules[idx].enable = draftRules[idx].enable === false;
      saveRules(draftRules);
      renderRuleList();
      showToast("规则「" + (draftRules[idx].name || "") + "」已" + (draftRules[idx].enable ? "启用" : "禁用"));
      return;
    }
    if (act === "del") {
      var name = draftRules[idx].name;
      draftRules.splice(idx, 1);
      saveRules(draftRules);
      renderRuleList();
      hideForm();
      showToast("已删除规则「" + name + "」");
      return;
    }
    if (act === "edit") showForm(idx);
  }

  function scopeCheckboxes(selected) {
    var list = Array.isArray(selected) ? selected : ["all"];
    return '<div class="scope-grid">' + SCOPE_KEYS.map(function (s) {
      var on = list.indexOf(s) !== -1;
      return '<button type="button" data-act="scope" data-val="' + s + '" data-on="' + (on ? "1" : "0") + '" class="' + (on ? "on" : "") + '">' + s + "</button>";
    }).join("") + "</div>";
  }

  function toggleButton(node) {
    var on = node.getAttribute("data-on") === "1";
    node.setAttribute("data-on", on ? "0" : "1");
    var base = String(node.className || "").replace(/\bon\b/g, "").replace(/\s+/g, " ").trim();
    node.className = on ? base : (base ? base + " on" : "on");
    return !on;
  }

  function collectFormFlags() {
    var out = { enable: true, isFunctionHandler: false, scopes: [] };
    var f = el("dy-rf-form");
    if (!f) return out;
    var en = f.querySelector('[data-key="enable"]');
    var fn = f.querySelector('[data-key="isfn"]');
    if (en) out.enable = en.getAttribute("data-on") === "1";
    if (fn) out.isFunctionHandler = fn.getAttribute("data-on") === "1";
    var sc = f.querySelectorAll('[data-act="scope"][data-on="1"]');
    for (var i = 0; i < sc.length; i++) out.scopes.push(sc[i].getAttribute("data-val"));
    if (!out.scopes.length) out.scopes = ["all"];
    return out;
  }

  function showForm(idx) {
    var form = el("dy-rf-form");
    var r = idx === null || idx === undefined
      ? { enable: true, uuid: uuid(), name: "", data: { ruleName: "desc", ruleValue: "", isFunctionHandler: false, remarks: "", scope: ["all"] }, dynamicData: [] }
      : draftRules[idx];
    editingUuid = idx === null || idx === undefined ? null : r.uuid;
    var d = r.data || {};
    var attrOptions = ATTRIBUTE_KEYS.map(function (a) {
      return '<option value="' + a + '"' + (a === d.ruleName ? " selected" : "") + ">" + a + "</option>";
    }).join("");

    form.innerHTML =
      '<div class="drawer-head"><b>' + (editingUuid === null ? "新增规则" : "编辑规则") + '</b><span class="sp"></span>' +
        '<button type="button" class="icon-btn" data-act="form-cancel" title="关闭">×</button></div>' +
      '<div class="field"><label>规则名</label><input type="text" id="dy-rf-name" value="' + esc(r.name) + '" placeholder="例如：屏蔽电影解说"></div>' +
      '<div class="field"><label>启用</label><button type="button" class="sw ' + (r.enable !== false ? "on" : "") + '" data-act="flag" data-key="enable" data-on="' + (r.enable !== false ? "1" : "0") + '" aria-label="启用规则"></button></div>' +
      '<div class="field"><label>属性</label><input type="text" id="dy-rf-attr" list="dy-rf-attrs" value="' + esc(Array.isArray(d.ruleName) ? d.ruleName.join(",") : d.ruleName) + '" placeholder="可多个，逗号分隔"><datalist id="dy-rf-attrs">' + attrOptions + "</datalist></div>" +
      '<div class="field"><label>规则值</label><textarea id="dy-rf-value" placeholder="正则 / 比较式 / 函数体">' + esc(d.ruleValue) + "</textarea></div>" +
      '<div class="field"><label>自定义函数</label><button type="button" class="sw ' + (d.isFunctionHandler ? "on" : "") + '" data-act="flag" data-key="isfn" data-on="' + (d.isFunctionHandler ? "1" : "0") + '" aria-label="自定义函数"></button>' +
        '<span class="hint">开启后规则值作为函数体（return true 表示过滤）</span></div>' +
      '<div class="field"><label>生效范围</label>' + scopeCheckboxes(d.scope) + "</div>" +
      '<div class="field"><label>备注</label><input type="text" id="dy-rf-remarks" value="' + esc(d.remarks) + '"></div>' +
      '<div class="field"><label>附加条件（可选，JSON 数组，AND）</label><textarea id="dy-rf-dynamic" placeholder=\'[{"ruleName":"isAds","ruleValue":"true","isFunctionHandler":false,"remarks":""}]\'>' + esc(Array.isArray(r.dynamicData) && r.dynamicData.length ? JSON.stringify(r.dynamicData) : "") + "</textarea></div>" +
      '<div class="drawer-foot"><button type="button" class="btn sm" data-act="form-cancel">取消</button><button type="button" class="btn primary sm" data-act="form-ok">保存规则</button></div>';
    form.style.display = "block";
  }

  function saveForm() {
    var nameNode = el("dy-rf-name");
    if (!nameNode) return;
    var attrRaw = el("dy-rf-attr").value.trim();
    var names = attrRaw.indexOf(",") !== -1 ? attrRaw.split(",").map(function (x) { return x.trim(); }).filter(Boolean) : attrRaw;
    var flags = collectFormFlags();
    var scopes = flags.scopes;
    var dynamicText = el("dy-rf-dynamic").value.trim();
    var dynamic = [];
    if (dynamicText) {
      try {
        var parsed = JSON.parse(dynamicText);
        if (Array.isArray(parsed)) dynamic = parsed;
        else throw new Error("必须是数组");
      } catch (err) {
        showToast("附加条件 JSON 错误：" + err.message);
        return;
      }
    }
    var rule = {
      enable: flags.enable,
      uuid: editingUuid || uuid(),
      name: nameNode.value.trim() || "未命名规则",
      data: {
        scope: scopes,
        ruleName: names,
        ruleValue: el("dy-rf-value").value,
        isFunctionHandler: flags.isFunctionHandler,
        remarks: el("dy-rf-remarks").value
      },
      dynamicData: dynamic
    };
    if (editingUuid === null) draftRules.push(rule);
    else {
      for (var j = 0; j < draftRules.length; j++) {
        if (draftRules[j].uuid === editingUuid) { draftRules[j] = rule; break; }
      }
    }
    saveRules(draftRules);
    hideForm();
    renderRuleList();
    showToast("规则「" + rule.name + "」已保存");
  }

  function hideForm() {
    var f = el("dy-rf-form");
    if (f) { f.style.display = "none"; f.innerHTML = ""; }
    editingUuid = null;
  }

  function saveFilterFromUI() {
    if (draftFilterEnable !== null) sv(KEY.filterEnable, draftFilterEnable);
    if (draftRules !== null) saveRules(draftRules);
  }

  function exportRules() {
    var blob = new Blob([JSON.stringify(draftRules || getRules(), null, 2)], { type: "application/json" });
    var a = doc.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "抖音优化-视频过滤规则.json";
    (doc.body || doc.documentElement).appendChild(a);
    a.click();
    if (a.parentNode) a.parentNode.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    showToast("已导出 " + (draftRules || getRules()).length + " 条规则");
  }

  function importRules(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        var incoming = Array.isArray(parsed) ? parsed : [parsed];
        incoming = incoming.filter(isObj);
        if (!incoming.length) throw new Error("文件中没有规则");
        var append = win.confirm("点「确定」= 追加到现有规则；点「取消」= 替换全部规则");
        draftRules = append ? (draftRules || getRules()).concat(incoming) : incoming;
        draftRules.forEach(function (r) { if (!r.uuid) r.uuid = uuid(); });
        saveRules(draftRules);
        renderRuleList();
        showToast("已导入 " + incoming.length + " 条规则");
      } catch (err) {
        showToast("导入失败：" + err.message);
      }
      e.target.value = "";
    };
    reader.readAsText(file, "utf-8");
  }

  /* =======================================================================
   * 6. 启动
   * ===================================================================== */

  function init() {
    try {
      // 尽早注册 window 捕获阶段委托，抢在页面脚本之前（document-start）
      ensureDelegates();
      // v2.2.5：旧画质模式 / 解锁更高画质已移除，清理废弃的 GM 存储键
      try {
        if (typeof GM_deleteValue === "function") {
          for (var li = 0; li < LEGACY_KEYS.length; li++) GM_deleteValue(LEGACY_KEYS[li]);
        }
      } catch (e) {}
      initQuality();
      installStyleTweaks();
      installFsFill();
      installRestGuard();
      installFetchHook();
      installXHRHook();
      GM_registerMenuCommand("抖音优化：设置", function () { openPanel(); });
      // 动态菜单名：TamperMonkey 4.x 支持 registerMenu(动态注册)，每次切换后重注册刷新文本
      var menuToggleId = null;
      var menuToggleLabel = function () {
        return (filterEnabled() ? "✅ 视频过滤器：已启用（点击禁用）" : "⛔ 视频过滤器：已禁用（点击启用）");
      };
      var registerToggleMenu = function () {
        try {
          if (typeof GM_unregisterMenuCommand === "function" && menuToggleId !== null) {
            GM_unregisterMenuCommand(menuToggleId);
          }
        } catch (e) {}
        try {
          menuToggleId = GM_registerMenuCommand(menuToggleLabel(), function () {
            var next = !filterEnabled();
            svThen(KEY.filterEnable, next, function () {
              // 自动刷新页面使新状态对当前已加载的视频流立即生效（等存储落盘后再刷新，避免脚本猫丢写）
              setTimeout(function () {
                try { win.location.reload(); } catch (e) { warn("刷新失败", e); }
              }, 300);
            });
            showToast((next ? "视频过滤器已启用" : "视频过滤器已禁用") + "，1秒后自动刷新页面…");
            log("视频过滤器已" + (next ? "启用" : "禁用"));
            registerToggleMenu(); // 刷新菜单文本
            // 同步已打开的面板状态（draftFilterEnable 是面板缓存）
            if (el("dy-rf-mask")) {
              draftFilterEnable = next;
              renderFilterTab();
            }
          });
        } catch (e) {
          warn("菜单注册失败", e);
        }
      };
      registerToggleMenu();
      var menuStatsId = null;
      var registerStatsMenu = function () {
        try {
          if (typeof GM_unregisterMenuCommand === "function" && menuStatsId !== null) GM_unregisterMenuCommand(menuStatsId);
        } catch (e) {}
        try {
          menuStatsId = GM_registerMenuCommand(statsMenuLabel(), function () { openPanel("stats"); });
        } catch (e) {
          warn("统计菜单注册失败", e);
        }
      };
      // 统计菜单只在顶层窗口注册（iframe 注册会残留重复旧条目）；顶层每 3s 检查计数变化后刷新
      var isTopWindow = false;
      try { isTopWindow = win.self === win.top; } catch (e) { isTopWindow = true; }
      if (isTopWindow) {
        statsMenuRefresher = registerStatsMenu;
        registerStatsMenu();
        var lastStatsTotal = getStats().total;
        setInterval(function () {
          var t = getStats().total;
          if (t !== lastStatsTotal) { lastStatsTotal = t; registerStatsMenu(); }
        }, 3000);
      }
      // 规则自动同步/检查更新已移入设置面板「视频过滤 → 规则更新」；此处只保留顶层定时检查
      if (isTopWindow) scheduleRulesSync();
      log("已加载。画质=自动最高画质（" + (isQualityAutoEnabled() ? "开" : "不执行") + "），过滤规则=" + getRules().length + " 条，过滤器=" + (filterEnabled() ? "开" : "关"));
      // 每秒：自动最高画质（切最高可用档 + 高画质卡顿降级）
      if (qualityTimer) clearInterval(qualityTimer);
      qualityTimer = setInterval(function () { autoQualityTick(); }, 1000);
      // 每 500ms：自动跳过视频内营销章节（给新 video 绑定事件 + 检查当前播放位置；timeupdate 也实时触发）
      loadChapterManualKeys();
      setInterval(chapterTick, 500);
      chapterTick();
      // 每 1s：试运行模式给命中卡片打视觉角标（关闭时自动清样式与属性）
      dryRunMarkCards();
      if (isDryRun()) dryMarkTimer = setInterval(dryRunMarkCards, 1000);
    } catch (e) {
      warn("初始化失败", e);
    }
  }

  init();

  /* 本地自测钩子：浏览器中 globalThis.__DY_SELFTEST__ 不存在，无任何副作用 */
  if (typeof globalThis !== "undefined" && typeof globalThis.__DY_SELFTEST__ === "function") {
    globalThis.__DY_SELFTEST__({
      QUALITY_DEFINITIONS: QUALITY_DEFINITIONS,
      getQualityDefinition: getQualityDefinition,
      parseAwemeInfo: parseAwemeInfo,
      saveRules: saveRules,
      matchOne: matchOne,
      compareNumber: compareNumber,
      testMatch: testMatch,
      checkRulesSync: checkRulesSync,
      checkRulesAsync: checkRulesAsync,
      processResponseSync: processResponseSync,
      processResponseAsync: processResponseAsync,
      classify: classify,
      getListRef: getListRef,
      scopeMatches: scopeMatches,
      extractCursorInfo: extractCursorInfo,
      buildNextRequest: buildNextRequest,
      replaceCursorInBody: replaceCursorInBody,
      reqCursor: reqCursor,
      applyCursor: applyCursor,
      pickHighestGear: pickHighestGear,
      pickFallbackGear: pickFallbackGear,
      findGearLabel: findGearLabel,
      resetAutoQualityState: resetAutoQualityState,
      isQualityAutoEnabled: isQualityAutoEnabled,
      isAigcDeclarationText: isAigcDeclarationText,
      isRestReminderText: isRestReminderText,
      STYLE_TWEAKS_CSS: STYLE_TWEAKS_CSS,
      TOAST_CSS: TOAST_CSS,
      showToast: showToast,
      fsFillSync: fsFillSync,
      fsHideSync: fsHideSync,
      restGuardScan: restGuardScan,
      CHAPTER_TOAST_CSS: CHAPTER_TOAST_CSS,
      positionChapterToast: positionChapterToast,
      showChapterSkipToast: showChapterSkipToast,
      showChapterNotice: showChapterNotice,
      hashString: hashString,
      validateRemoteRules: validateRemoteRules,
      syncRulesNow: syncRulesNow,
      ensureNonEmptyBridge: ensureNonEmptyBridge,
      pickBridgeItem: pickBridgeItem,
      collectChaptersFromData: collectChaptersFromData,
      collectChaptersFromList: collectChaptersFromList,
      collectChaptersFromText: collectChaptersFromText,
      chapterExtractFromNode: chapterExtractFromNode,
      chapterTierOf: chapterTierOf,
      CHAPTER_RE_HARD_AD: CHAPTER_RE_HARD_AD,
      CHAPTER_RE_SOFT_AD: CHAPTER_RE_SOFT_AD,
      CHAPTER_MIN_MS: CHAPTER_MIN_MS,
      CHAPTER_TAIL_SHRINK_MS: CHAPTER_TAIL_SHRINK_MS,
      chapterCheckVideo: chapterCheckVideo,
      chapterUndoLastSkip: function () { if (chapterToastMode === "skipped" && chapterToastAction) chapterToastAction(); },
      chapterFinishCountdown: function () { if (chapterFinishCountdownAction) chapterFinishCountdownAction(); },
      chapterSkipDelay: chapterSkipDelay(),
      getChapterSkipDelay: chapterSkipDelay,
      diffRules: diffRules,
      applyPendingRules: applyPendingRules,
      ignorePendingRules: ignorePendingRules,
      chapterIsIgnored: chapterIsIgnored,
      chapterAddIgnoreId: chapterAddIgnoreId,
      chapterRecordSkip: chapterRecordSkip,
      chapterFmtSec: chapterFmtSec,
      loadChapterManualKeys: loadChapterManualKeys,
      getRecentRuleHits: function () { return recentRuleHits; },
      getChapterManualKeys: function () { return chapterManualKeys; },
      KEY: KEY,
      report: report,
      hideChapterToast: hideChapterToast,
      hasChapterToastAction: function () { return typeof chapterToastAction === "function"; },
      chapterConfirmToast: function () { if (chapterToastAction) chapterToastAction(); },
      chapterComputeSegments: chapterComputeSegments,
      chapterRenderProgressBar: chapterRenderProgressBar,
      chapterToastCoords: chapterToastCoords,
      chapterRecords: chapterRecords,
      isChapterSkipEnabled: isChapterSkipEnabled,
      RULES_SYNC_URLS: RULES_SYNC_URLS,
      cacheKeyFor: cacheKeyFor,
      cacheTake: cacheTake,
      cachePut: cachePut,
      stableUrlKey: stableUrlKey,
      detectAds: detectAds,
      detectAigc: detectAigc,
      detectProduct: detectProduct,
      guessGearTypeFromText: guessGearTypeFromText,
      ATTRIBUTE_KEYS: ATTRIBUTE_KEYS,
      isDryRun: isDryRun,
      DRY_HIT_CSS: DRY_HIT_CSS,
      dryRunMarkCards: dryRunMarkCards,
      getAllowList: getAllowList,
      saveAllowList: saveAllowList,
      addAllowEntry: addAllowEntry,
      removeAllowEntry: removeAllowEntry,
      isAllowed: isAllowed,
      getSnapshots: getSnapshots,
      noteFilterSnapshot: noteFilterSnapshot,
      flushSnapshots: flushSnapshots,
      clearSnapshots: clearSnapshots
    });
  }
})();