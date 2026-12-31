/* 本地自测：用 Node vm 载入油猴脚本，stub 浏览器/GM 环境，验证核心纯逻辑 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const scriptPath = path.join(__dirname, "..", "douyin-optimized-lite.user.js");
const code = fs.readFileSync(scriptPath, "utf8");

let API = null;
const store = {};

const domById = {};

const doc = {
  readyState: "complete",
  head: { appendChild() {} },
  documentElement: { appendChild() {} },
  body: { appendChild(c) { if (c && c.id) domById[c.id] = c; return c; }, removeChild() {}, children: [] },
  addEventListener() {},
  getElementById(id) { return domById[id] || null; },
  querySelectorAll() { return []; },
  createElement() {
    return {
      style: {},
      children: [],
      addEventListener() {},
      click() {},
      setAttribute(k, v) { this.attrs = this.attrs || {}; this.attrs[k] = v; },
      getAttribute(k) { return this.attrs ? this.attrs[k] : null; },
      hasAttribute(k) { return !!(this.attrs && Object.prototype.hasOwnProperty.call(this.attrs, k)); },
      appendChild(c) { this.children.push(c); return c; },
      removeChild() {}
    };
  }
};

const win = {
  document: doc,
  location: { href: "https://www.douyin.com/?recommend=1" },
  history: { pushState() {}, replaceState() {} },
  sessionStorage: Object.assign(
    Object.create({
      getItem(k) { return this._d[k] === undefined ? null : this._d[k]; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    }),
    { _d: {} }
  ),
  addEventListener() {},
  fetch() { return Promise.resolve({ text: () => Promise.resolve("{}"), json: () => Promise.resolve({}) }); },
  confirm() { return true; },
  alert() {}
};

function XHR() {}
XHR.prototype.open = function () {};
XHR.prototype.send = function () {};
Object.defineProperty(XHR.prototype, "responseText", { configurable: true, get() { return ""; } });
Object.defineProperty(XHR.prototype, "response", { configurable: true, get() { return ""; } });
win.XMLHttpRequest = XHR;

const sandbox = {
  console,
  URL,
  Blob: class {},
  FileReader: class {},
  Promise,
  Map,
  Set,
  JSON,
  Math,
  Date,
  RegExp,
  Number,
  String,
  Object,
  Array,
  Boolean,
  Function,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  window: win,
  unsafeWindow: win,
  GM_getValue(k, d) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d; },
  GM_setValue(k, v) { store[k] = v; },
  GM_deleteValue(k) { delete store[k]; },
  GM_registerMenuCommand() {},
  __DY_SELFTEST__(api) { API = api; }
};
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: scriptPath });

if (!API) throw new Error("自测钩子未被调用");

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? " -> " + JSON.stringify(extra) : "")); }
}
function section(t) { console.log("\n== " + t + " =="); }

/* ---------- 1. 画质档位 ---------- */
section("画质档位");
ok("共 8 档", API.QUALITY_DEFINITIONS.length === 8, API.QUALITY_DEFINITIONS.length);
ok("-2 => 超清 4K", API.getQualityDefinition(-2).gearName === "超清 4K");
ok("1 => 1080P / qualityType=1", API.getQualityDefinition(1).gearName === "高清 1080P" && API.getQualityDefinition(1).qualityType === 1);
ok("0 => 智能", API.getQualityDefinition(0).gearName === "智能");
ok("-999 => 无", API.getQualityDefinition(-999).gearName === "无");
ok("未知 => null", API.getQualityDefinition(999) === null);
ok("手动选择文本 4K", API.guessGearTypeFromText("超清 4K") === -2);
ok("手动选择文本 1080P", API.guessGearTypeFromText("高清 1080P") === 1);
ok("手动选择文本 自动", API.guessGearTypeFromText("自动") === 0);

/* ---------- 2. 字段解析 ---------- */
section("字段解析");
const aweme = {
  aweme_id: "7123456789",
  desc: "这是一条电影解说视频 #电影 #解说",
  create_time: 1767196800,
  aweme_type: 1,
  author: { nickname: "测试作者", uid: "u123", follow_status: 1, custom_verify: "剧情创作者", enterprise_verify_reason: "" },
  statistics: { collect_count: 10, comment_count: 20, digg_count: 300, share_count: 5 },
  video: {
    width: 1920, height: 1080, duration: 250000,
    bit_rate: [{ bit_rate: 5000, gear_name: "1080P", quality_type: 1, FPS: 30, format: "mp4", play_addr: { url_list: ["https://a.mp4", "https://b.mp4"], data_size: 999, width: 1920, height: 1080 } }],
    cover: { url_list: ["https://cover.jpg"] }
  },
  music: { album: "专辑", author: "音乐人", duration: 30, title: "原声", play_url: { url_list: ["https://m.mp3", "https://m2.mp3"] } },
  text_extra: [{ hashtag_name: "电影" }, { hashtag_name: "解说" }],
  video_tag: [{ tag_name: "影视", tag_id: 88 }],
  risk_infos: { content: "作者声明：虚构演绎" },
  is_ads: false,
  mix_info: { mix_name: "测试合集", desc: "合集描述" }
};
const info = API.parseAwemeInfo(aweme);
ok("awemeId", info.awemeId === "7123456789");
ok("nickname / uid", info.nickname === "测试作者" && info.uid === "u123");
ok("desc 原文", info.desc.indexOf("电影解说") !== -1);
ok("originDesc 去话题", info.originDesc.indexOf("#") === -1 && info.originDesc.indexOf("电影解说") !== -1, info.originDesc);
ok("createTime 秒转毫秒", info.createTime === 1767196800000, info.createTime);
ok("width/height/duration", info.width === 1920 && info.height === 1080 && info.duration === 250000);
ok("statistics", info.diggCount === 300 && info.collectCount === 10 && info.commentCount === 20 && info.shareCount === 5);
ok("textExtra", info.textExtra.length === 2 && info.textExtra[0] === "电影");
ok("videoTag / videoTagId", info.videoTag[0] === "影视" && info.videoTagId[0] === "88");
ok("music 字段", info.musicTitle === "原声" && info.musicUrl === "https://m.mp3" && info.musicBackUrlList.length === 1);
ok("riskInfoContent", info.riskInfoContent === "作者声明：虚构演绎");
ok("mixInfo / isMixInfo", info.mixInfoName === "测试合集" && info.isMixInfo === true);
ok("isFollow / isAds / isPicture", info.isFollow === true && info.isAds === false && info.isPicture === false);
ok("videoBitRateList", info.videoBitRateList.length === 1 && info.videoBitRateList[0].gearName === "1080P" && info.videoBitRateList[0].url === "https://a.mp4");
ok("isAds 由 is_ads 判定", API.parseAwemeInfo({ is_ads: true }).isAds === true);
ok("isAds 由 raw_ad_data 判定", API.parseAwemeInfo({ raw_ad_data: "xxx" }).isAds === true);
ok("isPicture 由 aweme_type=68 判定", API.parseAwemeInfo({ aweme_type: 68 }).isPicture === true);
ok("直播 cell_room", (() => { const d = API.parseAwemeInfo({ cell_room: { rawdata: JSON.stringify({ title: "直播间", user_count: 1234, owner: { web_rid: "999", nickname: "主播" } }) } }); return d.isLive && d.liveStreamRoomTitle === "直播间" && d.liveStreamRoomUserCount === 1234; })());
ok("属性名覆盖官方模板", ["awemeId","nickname","desc","duration","isAds","videoBitRateList","pictureList","mixInfoName","seriesName","isProduct"].every(k => API.ATTRIBUTE_KEYS.includes(k)));

/* ---------- 3. 匹配语义 ---------- */
section("匹配语义");
ok("正则 命中", API.testMatch("电影解说好看", "电影|解说") === true);
ok("正则 未命中", API.testMatch("美食教程", "电影|解说") === false);
ok("非法正则退化为包含", API.testMatch("a[b", "[") === true);
ok("> 180000", API.compareNumber(250000, ">180000") === true);
ok(">= 250000", API.compareNumber(250000, ">=250000") === true);
ok("< 180000 不命中", API.compareNumber(250000, "<180000") === false);
ok("<= 250000", API.compareNumber(250000, "<=250000") === true);
ok("= 300 命中 digg", API.compareNumber(300, "=300") === true);
ok("非法比较符返回 false", API.compareNumber(300, "300") === false);
ok("matchOne 字符串正则", API.matchOne(info.desc, { ruleName: "desc", ruleValue: "电影|解说" }, info) === true);
ok("matchOne 数值比较", API.matchOne(info.duration, { ruleName: "duration", ruleValue: ">180000" }, info) === true);
ok("matchOne 布尔", API.matchOne(info.isAds, { ruleName: "isAds", ruleValue: "false" }, info) === true);
ok("matchOne 数组标签", API.matchOne(info.textExtra, { ruleName: "textExtra", ruleValue: "解说" }, info) === true);
ok("matchOne null 值", API.matchOne(info.productId, { ruleName: "productId", ruleValue: "x" }, info) === false);
ok("matchOne 自定义函数", API.matchOne(info.desc, { ruleName: "desc", isFunctionHandler: true, ruleValue: "return /电影|解说/.test(data.transformAwemeInfo.desc);" }, info) === true);
ok("matchOne 自定义函数 false", API.matchOne(info.desc, { ruleName: "desc", isFunctionHandler: true, ruleValue: "return false;" }, info) === false);
ok("自定义函数可取原始 aweme", API.matchOne(info.desc, { ruleName: "desc", isFunctionHandler: true, ruleValue: "return data.awemeInfo.aweme_id === '7123456789';" }, info) === true);
ok("__rawAweme 不可枚举", Object.keys(info).indexOf("__rawAweme") === -1);

/* ---------- 4. 规则集 / 作用域 / AND 条件 ---------- */
section("规则集");
const rule1 = { enable: true, uuid: "r1", name: "屏蔽解说", data: { scope: ["all"], ruleName: "desc", ruleValue: "电影|解说", isFunctionHandler: false, remarks: "" }, dynamicData: [] };
const rule2 = { enable: true, uuid: "r2", name: "仅推荐页屏蔽广告", data: { scope: ["xhr-tab"], ruleName: "isAds", ruleValue: "true", isFunctionHandler: false, remarks: "" }, dynamicData: [] };
const rule3 = { enable: false, uuid: "r3", name: "已禁用", data: { scope: ["all"], ruleName: "desc", ruleValue: "测试", isFunctionHandler: false, remarks: "" }, dynamicData: [] };
const rule4 = { enable: true, uuid: "r4", name: "AND 条件", data: { scope: ["all"], ruleName: "desc", ruleValue: "电影", isFunctionHandler: false, remarks: "" }, dynamicData: [{ ruleName: "diggCount", ruleValue: ">100", isFunctionHandler: false, remarks: "" }] };
const rule5 = { enable: true, uuid: "r5", name: "AND 不成立", data: { scope: ["all"], ruleName: "desc", ruleValue: "电影", isFunctionHandler: false, remarks: "" }, dynamicData: [{ ruleName: "diggCount", ruleValue: "<100", isFunctionHandler: false, remarks: "" }] };
const allRules = [rule1, rule2, rule3, rule4, rule5];
ok("命中 rule1", API.checkRulesSync(allRules, info, "xhr-userHome").uuid === "r1");
ok("规则禁用不生效", API.checkRulesSync([rule3], info, "xhr-tab") === null);
ok("作用域 all 生效", API.scopeMatches(["all"], "xhr-search") === true);
ok("作用域不匹配", API.scopeMatches(["xhr-tab"], "xhr-userHome") === false);
ok("作用域匹配", API.scopeMatches(["xhr-tab"], "xhr-tab") === true);
ok("AND 条件均命中", API.checkRulesSync([rule4], info, "xhr-tab").uuid === "r4");
ok("AND 条件不成立则不过滤", API.checkRulesSync([rule5], info, "xhr-tab") === null);
ok("规则名支持数组", API.checkRulesSync([{ enable: true, uuid: "rx", data: { scope: ["all"], ruleName: ["nickname", "desc"], ruleValue: "电影", isFunctionHandler: false } }], info, "xhr-tab").uuid === "rx");
ok("无规则返回 null", API.checkRulesSync([], info, "xhr-tab") === null);

/* ---------- 5. 接口分类 ---------- */
section("接口分类");
[
  ["https://www.douyin.com/aweme/v1/web/tab/feed/?a=1", "xhr-tab", 1],
  ["https://www.douyin.com/aweme/v1/web/aweme/post/?a=1", "xhr-userHome", 1],
  ["https://www.douyin.com/aweme/v1/web/mix/aweme/", "xhr-mix", 1],
  ["https://www.douyin.com/aweme/v1/web/aweme/related/", "xhr-related", 1],
  ["https://www.douyin.com/aweme/v1/web/follow/feed/", "xhr-follow", 2],
  ["https://www.douyin.com/aweme/v1/web/familiar/feed/", "xhr-familiar", 2],
  ["https://www.douyin.com/aweme/v1/web/module/feed/", "xhr-module", 3],
  ["https://www.douyin.com/aweme/v2/web/module/feed/", "xhr-module", 1],
  ["https://www.douyin.com/aweme/v1/web/general/search/single/", "xhr-search", 4],
  ["https://www.douyin.com/aweme/v1/web/search/item/", "xhr-search", 4]
].forEach(([u, s, t]) => {
  const m = API.classify(u);
  ok(u.split("?")[0].split("/aweme/")[1], !!m && m.scope === s && m.type === t, m);
});
ok("无关接口忽略", API.classify("https://www.douyin.com/aweme/v1/web/aweme/detail/") === null);
ok("内容流白名单扩展（web/tab/feed、challenge/aweme、hot/search/video/list）",
  API.classify("https://www.douyin.com/aweme/v1/web/web/tab/feed/?count=10").scope === "xhr-tab" &&
  API.classify("https://www.douyin.com/aweme/v1/web/challenge/aweme/?ch_id=1").scope === "xhr-tab" &&
  API.classify("https://www.douyin.com/hot/search/video/list/?keyword=x").scope === "xhr-search");
ok("getListRef 主形状缺失时按常见键兜底", (function () {
  var arr = [{}];
  return API.getListRef({ scope: "xhr-tab", type: 1 }, { data: { aweme_list: arr } }) === arr &&
    API.getListRef({ scope: "xhr-module", type: 3 }, { aweme_list: arr }) === arr;
})());

/* ---------- 6. 响应改写 ---------- */
section("响应改写");
const goodAweme = { aweme_id: "good", desc: "美食教程", author: { nickname: "厨师" }, video: {}, statistics: {} };
const badAweme = { aweme_id: "bad", desc: "电影解说合集", author: { nickname: "影视君" }, video: {}, statistics: {} };

const t1 = JSON.stringify({ status_code: 0, aweme_list: [goodAweme, badAweme, goodAweme] });
const r1 = API.processResponseSync({ scope: "xhr-tab", type: 1 }, t1, [rule1]);
ok("type1 移除 1 项", r1.removed === 1 && JSON.parse(r1.text).aweme_list.length === 2, r1);
ok("type1 保留未命中项", JSON.parse(r1.text).aweme_list[0].aweme_id === "good");
ok("无命中不改写原文", API.processResponseSync({ scope: "xhr-tab", type: 1 }, JSON.stringify({ aweme_list: [goodAweme] }), [rule1]).text === JSON.stringify({ aweme_list: [goodAweme] }));

const t2 = JSON.stringify({ status_code: 0, data: [{ aweme: goodAweme }, { aweme: badAweme }] });
const r2 = API.processResponseSync({ scope: "xhr-follow", type: 2 }, t2, [rule1]);
ok("type2 data[].aweme", r2.removed === 1 && JSON.parse(r2.text).data.length === 1, r2);

const t3 = JSON.stringify({ cards: [{ aweme: JSON.stringify(goodAweme) }, { aweme: JSON.stringify(badAweme) }] });
const r3 = API.processResponseSync({ scope: "xhr-module", type: 3 }, t3, [rule1]);
ok("type3 cards[].aweme(JSON字符串)", r3.removed === 1 && JSON.parse(r3.text).cards.length === 1, r3);

const t4 = JSON.stringify({ data: [{ aweme_info: goodAweme }, { aweme_info: badAweme }, { aweme_mix_info: { mix_items: [goodAweme, badAweme] } }] });
const r4 = API.processResponseSync({ scope: "xhr-search", type: 4 }, t4, [rule1]);
const d4 = JSON.parse(r4.text);
ok("type4 aweme_info 过滤", r4.removed === 2 && d4.data.length === 2, r4);
ok("type4 mix_items 过滤后剩 1 项", d4.data[1].aweme_mix_info.mix_items.length === 1);

const t5 = JSON.stringify({ aweme_list: [badAweme, badAweme, goodAweme] });
const r5 = API.processResponseSync({ scope: "xhr-tab", type: 1 }, t5, [rule1]);
ok("连续命中连续 splice 不漏项", r5.removed === 2 && JSON.parse(r5.text).aweme_list.length === 1, r5);

/* ---------- 7. 异步规则 ---------- */
section("异步规则（fetch 路径）");
(async () => {
  const asyncRule = {
    enable: true, uuid: "ra", name: "await 函数",
    data: { scope: ["all"], ruleName: "desc", isFunctionHandler: true, ruleValue: "return await Promise.resolve(true);", remarks: "" },
    dynamicData: []
  };
  const hitA = await API.checkRulesAsync([asyncRule], info, "xhr-tab");
  ok("await 自定义函数在 fetch 路径生效", !!hitA && hitA.uuid === "ra", hitA);
  ok("await 自定义函数在 XHR 同步路径跳过", API.checkRulesSync([asyncRule], info, "xhr-tab") === null);

  const ar = await API.processResponseAsync({ scope: "xhr-tab", type: 1 }, t1, [asyncRule]);
  ok("异步响应改写移除全部", ar.removed === 3, ar);

  console.log("\n========================================");
  console.log("PASS: " + pass + "   FAIL: " + fail);
  console.log("========================================");
  if (fail > 0) process.exit(1);
})();

/* ---------- 8. v2 追加测试 ---------- */
(async () => {
    // v2.0 追加测试
  await runV2Tests();
  console.log("\n========================================");
  console.log("ALL DONE  PASS: " + pass + "   FAIL: " + fail);
  console.log("========================================");
  process.exit(fail > 0 ? 1 : 0);
})();

async function runV2Tests() {
  console.log("\n== v2.0 过滤增强 ==");

  // 自定义函数三种写法（含函数表达式 + transformAwemeInfo() 调用）
  const fnRuleExpr = { enable: true, uuid: "rfn1", name: "函数表达式", data: { scope: ["all"], ruleName: "custom", isFunctionHandler: true, ruleValue: 'function(data){ var a = data.transformAwemeInfo(); return a.nickname === "影视君"; }' }, dynamicData: [] };
  const fnRuleCall = { enable: true, uuid: "rfn2", name: "函数体", data: { scope: ["all"], ruleName: "custom", isFunctionHandler: true, ruleValue: 'var a = data.transformAwemeInfo(); return a.desc.indexOf("电影") !== -1;' }, dynamicData: [] };
  const infoBad = API.parseAwemeInfo({ aweme_id: "b", desc: "电影解说", author: { nickname: "影视君" }, video: {}, statistics: {} });
  const infoGood = API.parseAwemeInfo({ aweme_id: "g", desc: "美食教程", author: { nickname: "厨师" }, video: {}, statistics: {} });
  ok("函数表达式 + transformAwemeInfo() 调用", API.checkRulesSync([fnRuleExpr], infoBad, "xhr-tab").uuid === "rfn1");
  ok("函数表达式不命中", API.checkRulesSync([fnRuleExpr], infoGood, "xhr-tab") === null);
  ok("ruleName=custom 函数体规则生效", API.checkRulesSync([fnRuleCall], infoBad, "xhr-tab").uuid === "rfn2");
  ok("函数规则在异步路径也生效", (await API.checkRulesAsync([fnRuleExpr], infoBad, "xhr-tab")).uuid === "rfn1");
  const rfn = API.processResponseSync({ scope: "xhr-tab", type: 1 }, JSON.stringify({ aweme_list: [{ aweme_id: "b", desc: "电影解说", author: { nickname: "影视君" } }, { aweme_id: "g", desc: "美食", author: { nickname: "厨师" } }] }), [fnRuleExpr]);
  ok("函数规则驱动响应过滤", rfn.removed === 1 && JSON.parse(rfn.text).aweme_list[0].aweme_id === "g", rfn);

  // 字段判定增强（P0-1 / P0-2 实测样本）
  ok("isProduct: anchor_info.type=2 是 POI 门店锚点，不误杀", API.parseAwemeInfo({ anchor_info: { type: 2, title: "西湖", extra: JSON.stringify({ poi_id: "6601" }) } }).isProduct === false);
  ok("isProduct: anchor_info.type=3 商品卡命中", API.parseAwemeInfo({ anchor_info: { type: 3, title: "同款好物" } }).isProduct === true);
  ok("isProduct: anchor_info.type=33 商品卡命中", API.parseAwemeInfo({ anchor_info: { type: 33 } }).isProduct === true);
  ok("isProduct: anchor_info.extra 含 product_id", API.parseAwemeInfo({ anchor_info: { type: 1, extra: JSON.stringify({ product_id: "123" }) } }).isProduct === true);
  ok("isProduct: commerce_info 白名单字段命中", API.parseAwemeInfo({ commerce_info: { is_ad: true } }).isProduct === true);
  ok("isProduct: commerce_info 全空壳不算(真实接口形态)", API.parseAwemeInfo({ commerce_info: { ad_auth_status: null, with_comment_filter_words: null, avoid_global_pendant: null, ad_auth_target_type: null } }).isProduct === false);
  ok("isProduct: commerce_info {is_ad:false,has_goods:0,show_type:1} 不误杀", API.parseAwemeInfo({ commerce_info: { is_ad: false, has_goods: 0, head_image_list: null, show_type: 1 } }).isProduct === false);
  ok("isProduct: anchor 游戏锚点 type=13017 不误杀", API.parseAwemeInfo({ anchor_info: { type: 13017, title: "和平精英", title_tag: "游戏" } }).isProduct === false);
  ok("isProduct: promotions 数组", API.parseAwemeInfo({ promotions: [{ x: 1 }] }).isProduct === true);
  ok("isProduct: simple_promotions JSON 字符串", API.parseAwemeInfo({ simple_promotions: JSON.stringify([{ promotion_id: "77" }]) }).isProduct === true);
  ok("isProduct: is_star_atlas=1 星图商单", API.parseAwemeInfo({ is_star_atlas: 1 }).isProduct === true);
  ok("isProduct: anchors 数组含 ec_shop_id", API.parseAwemeInfo({ anchors: [{ type: 0, extra: { ec_shop_id: "9" } }] }).isProduct === true);
  ok("普通视频不是 isProduct", API.parseAwemeInfo({ desc: "美食", anchor_info: { type: 1, extra: "{}" } }).isProduct === false);
  ok("isAds: ad_info.ad_id", API.parseAwemeInfo({ ad_info: { ad_id: 1 } }).isAds === true);
  ok("isAds: brand_ad 对象", API.parseAwemeInfo({ web_raw_data: JSON.stringify({ brand_ad: { is_ad: true } }) }).isAds === true);
  ok("isAds: is_ad=1 数值命中", API.parseAwemeInfo({ is_ad: 1 }).isAds === true);
  ok("isAds: raw_ad_data='0' 不误杀", API.parseAwemeInfo({ raw_ad_data: "0" }).isAds === false);
  ok("isAds: raw_ad_data='{}' 不误杀", API.parseAwemeInfo({ raw_ad_data: "{}" }).isAds === false);
  ok("isAds: raw_ad_data 非空 JSON 命中", API.parseAwemeInfo({ raw_ad_data: '{"creative_id":5}' }).isAds === true);
  ok("isAds: ad_info.is_ad=true 命中", API.parseAwemeInfo({ ad_info: { is_ad: true } }).isAds === true);
  ok("isAigc: aigc_type>0", API.parseAwemeInfo({ aigc_type: 1 }).isAigc === true);
  ok("isAigc: is_aigc", API.parseAwemeInfo({ is_aigc: true }).isAigc === true);
  ok("isAigc 普通视频为 false", API.parseAwemeInfo({ desc: "x" }).isAigc === false);
  ok("isLive: aweme_type=101", API.parseAwemeInfo({ aweme_type: 101 }).isLive === true);

  // 接口分类扩展
  const ch = API.classify("https://www.douyin.com/aweme/v1/web/channel/feed/?a=1");
  ok("channel/feed 分类", !!ch && ch.scope === "xhr-channel" && ch.type === 1, ch);
  const st = API.classify("https://www.douyin.com/aweme/v1/web/general/search/stream/?a=1");
  ok("search/stream 分类", !!st && st.scope === "xhr-search" && st.type === 4, st);

  // 游标与补页请求构造
  ok("replaceCursorInBody 表单", API.replaceCursorInBody("max_cursor=0&count=10", 99) === "max_cursor=99&count=10");
  ok("replaceCursorInBody JSON", API.replaceCursorInBody('{"cursor":10,"count":20}', 30) === '{"cursor":30,"count":20}');
  ok("replaceCursorInBody 无游标", API.replaceCursorInBody("count=10", 30) === null);
  ok("reqCursor 从 URL", API.reqCursor("https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=123&a=1", null) === "123");
  ok("reqCursor 从 body", API.reqCursor("https://www.douyin.com/aweme/v1/web/tab/feed/", "max_cursor=88&count=10") === "88");
  const nextReq = API.buildNextRequest({ url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=0&a=1", method: "GET", headers: {} }, { has_more: 1, max_cursor: 50 });
  ok("buildNextRequest GET 游标", !!nextReq && nextReq.cursor === "50" && nextReq.url.indexOf("max_cursor=50") !== -1, nextReq);
  ok("buildNextRequest has_more=0 返回 null", API.buildNextRequest({ url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=0", method: "GET", headers: {} }, { has_more: 0, max_cursor: 50 }) === null);
  const nextPost = API.buildNextRequest({ url: "https://www.douyin.com/aweme/v1/web/tab/feed/?a=1", method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "max_cursor=0&count=10" }, { has_more: 1, max_cursor: 50 });
  ok("buildNextRequest POST 替换 body 游标", !!nextPost && nextPost.body === "max_cursor=50&count=10", nextPost);
  const acc = { has_more: 1, max_cursor: 10 };
  API.applyCursor(acc, { has_more: 0, max_cursor: 99 });
  ok("applyCursor 更新游标", acc.has_more === 0 && acc.max_cursor === 99);

  // 缓存键：对签名参数不敏感，对游标敏感
  const k1 = API.cacheKeyFor({ scope: "xhr-tab" }, 50, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=50&a_bogus=AAA&msToken=x" });
  const k2 = API.cacheKeyFor({ scope: "xhr-tab" }, 50, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=50&a_bogus=BBB&msToken=y" });
  ok("缓存键忽略 a_bogus/msToken", k1 === k2, { k1, k2 });
  const k3 = API.cacheKeyFor({ scope: "xhr-tab" }, 50, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=999&a=1" });
  const k4 = API.cacheKeyFor({ scope: "xhr-tab" }, 50, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=50&a=1" });
  ok("缓存键忽略 URL 里的游标值", k3 === k4, { k3, k4 });
  API.cachePut(k2, { text: "{}", removed: 1, total: 1, hits: [] });
  ok("cacheTake 命中并消费", API.cacheTake(k1) !== null && API.cacheTake(k1) === null);

  // async 函数表达式规则
  const asyncExpr = { enable: true, uuid: "ras", data: { scope: ["all"], ruleName: "custom", isFunctionHandler: true, ruleValue: 'async function(data){ return await Promise.resolve(data.transformAwemeInfo.nickname === "影视君"); }' }, dynamicData: [] };
  const hitAs = await API.checkRulesAsync([asyncExpr], infoBad, "xhr-tab");
  ok("async 函数表达式规则生效", !!hitAs && hitAs.uuid === "ras", hitAs);
  ok("async 函数表达式同步路径返回 null", API.checkRulesSync([asyncExpr], infoBad, "xhr-tab") === null);

  // 推荐页 tab/feed：响应无游标字段（用 refresh_index 翻页），buildNextRequest 返回 null，不发出无效补页请求
  ok("tab/feed 无游标响应不构造下一页请求", API.buildNextRequest({ url: "https://www.douyin.com/aweme/v1/web/tab/feed/?refresh_index=4&a_bogus=x&msToken=y", method: "GET", headers: {} }, { aweme_list: [{}], has_more: 1, status_code: 0 }) === null);
  const kr1 = API.cacheKeyFor({ scope: "xhr-tab" }, 0, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?refresh_index=1&a_bogus=AAA&msToken=x" });
  const kr2 = API.cacheKeyFor({ scope: "xhr-tab" }, 0, { url: "https://www.douyin.com/aweme/v1/web/tab/feed/?refresh_index=2&a_bogus=BBB&msToken=y" });
  ok("tab/feed 不同 refresh_index 缓存键不同", kr1 !== kr2);

  // 规则文件校验：JSON 可解析、uuid 唯一、正则全部可编译
  const rulesPath = path.join(__dirname, "..", "rules", "抖音优化-视频过滤规则.json");
  let rulesFile = null;
  try { rulesFile = JSON.parse(fs.readFileSync(rulesPath, "utf8")); } catch (e) {}
  ok("规则文件可解析", Array.isArray(rulesFile) && rulesFile.length > 0);
  const ruleUuids = new Set(); let ruleDup = false; const badRe = [];
  (rulesFile || []).forEach(function (r) {
    if (ruleUuids.has(r.uuid)) ruleDup = true; ruleUuids.add(r.uuid);
    const d = r.data || {}; const rv = String(d.ruleValue);
    if (d.isFunctionHandler || rv === "true" || rv === "false" || /^[<>=!]/.test(rv)) return;
    try { new RegExp(rv); } catch (e) { badRe.push(r.uuid); }
  });
  ok("规则 uuid 唯一", !ruleDup);
  ok("规则正则可编译", badRe.length === 0, badRe);

  // 规则自动同步
  ok("hashString 稳定且对变化敏感", API.hashString("abc") === API.hashString("abc") && API.hashString("abc") !== API.hashString("abd"));
  const goodRemote = JSON.stringify([{ enable: true, uuid: "r1", name: "t", data: { scope: ["all"], ruleName: ["desc"], ruleValue: "测试", isFunctionHandler: false }, dynamicData: [] }]);
  ok("validateRemoteRules 接受合法规则并补全 uuid/scope", (function () { const r = API.validateRemoteRules(JSON.stringify([{ enable: true, name: "t", data: { ruleName: "desc", ruleValue: "x" } }])); return !!r && r.length === 1 && !!r[0].uuid && Array.isArray(r[0].data.scope); })());
  ok("validateRemoteRules 拒绝非法 JSON", API.validateRemoteRules("{bad") === null);
  ok("validateRemoteRules 拒绝空数组", API.validateRemoteRules("[]") === null);
  ok("validateRemoteRules 拒绝无法编译的正则", API.validateRemoteRules(JSON.stringify([{ data: { ruleName: "desc", ruleValue: "(" } }])) === null);
  ok("validateRemoteRules 拒绝缺 ruleValue", API.validateRemoteRules(JSON.stringify([{ data: { ruleName: "desc" } }])) === null);
  store["dy-video-filter-rule"] = [{ enable: true, uuid: "old", data: { scope: ["all"], ruleName: "desc", ruleValue: "旧规则", isFunctionHandler: false }, dynamicData: [] }];
  const origFetch = win.fetch;
  let fetchCalls = 0;
  win.fetch = function () { fetchCalls++; return Promise.resolve({ ok: true, text: function () { return Promise.resolve(goodRemote); } }); };
  const synced = await API.syncRulesNow(false);
  ok("syncRulesNow 用远程规则替换本地", !!synced && Array.isArray(store["dy-video-filter-rule"]) && store["dy-video-filter-rule"].length === 1 && store["dy-video-filter-rule"][0].uuid === "r1", store["dy-video-filter-rule"]);
  ok("syncRulesNow 记录同步哈希与时间", !!store["dy-refactor-rules-sync-hash"] && !!store["dy-refactor-rules-sync-time"]);
  await API.syncRulesNow(false);
  ok("syncRulesNow 远程未变时本地保持远程版本", fetchCalls === 2 && store["dy-video-filter-rule"][0].uuid === "r1");
  store["dy-refactor-rules-auto-sync"] = false;
  const disabledRes = await API.syncRulesNow(false);
  ok("自动同步关闭时跳过请求", disabledRes === null && fetchCalls === 2);
  store["dy-refactor-rules-auto-sync"] = true;
  win.fetch = function () { fetchCalls++; return Promise.resolve({ ok: false }); };
  const failRes = await API.syncRulesNow(false);
  ok("远程拉取失败返回 null 且不破坏本地规则", failRes === null && store["dy-video-filter-rule"][0].uuid === "r1");
  win.fetch = origFetch;

  // 脚本猫兼容：优先 GM_xmlhttpRequest（不受页面 CSP 限制），失败回退页面 fetch
  const goodRemote2 = JSON.stringify([{ enable: true, uuid: "r2", data: { scope: ["all"], ruleName: ["desc"], ruleValue: "脚本猫", isFunctionHandler: false }, dynamicData: [] }]);
  let gmCalls = 0, gmMode = "ok", gmCompleted = 0;
  sandbox.GM_xmlhttpRequest = function (opt) {
    gmCalls++;
    setTimeout(function () {
      gmCompleted++;
      if (gmMode === "ok") opt.onload({ status: 200, responseText: goodRemote2 });
      else if (gmMode === "403") opt.onload({ status: 403, responseText: "" });
      else opt.onerror();
    }, 0);
  };
  let pageCalls = 0;
  win.fetch = function () { pageCalls++; return Promise.resolve({ ok: true, text: function () { return Promise.resolve(goodRemote2); } }); };
  store["dy-video-filter-rule"] = [{ enable: true, uuid: "old2", data: { scope: ["all"], ruleName: "desc", ruleValue: "旧规则", isFunctionHandler: false }, dynamicData: [] }];
  store["dy-refactor-rules-sync-time"] = 0;
  await API.syncRulesNow(false);
  ok("GM_xmlhttpRequest 优先用于规则同步（只暂存待确认，不静默覆盖）", gmCalls >= 1 && gmCompleted >= 1 && pageCalls === 0
    && store["dy-video-filter-rule"][0].uuid === "old2" && Array.isArray(store["dy-refactor-pending-rules"]) && store["dy-refactor-pending-rules"][0].uuid === "r2", { gmCalls, gmCompleted, pageCalls });
  const diffCheck = API.diffRules(store["dy-video-filter-rule"], store["dy-refactor-pending-rules"]);
  ok("diffRules 给出新增/删除规则", diffCheck.added.length === 1 && diffCheck.removed.length === 1, diffCheck);
  ok("确认后才应用待更新规则", API.applyPendingRules() && store["dy-video-filter-rule"][0].uuid === "r2" && !store["dy-refactor-pending-rules"]);
  gmMode = "error"; gmCalls = 0; pageCalls = 0;
  API.saveRules([{ enable: true, uuid: "old3", data: { scope: ["all"], ruleName: "desc", ruleValue: "旧规则", isFunctionHandler: false }, dynamicData: [] }]);
  await API.syncRulesNow(false);
  ok("GM_xmlhttpRequest 失败时回退页面 fetch", gmCalls >= 1 && pageCalls >= 1 && store["dy-video-filter-rule"][0].uuid === "old3" && store["dy-refactor-pending-rules"][0].uuid === "r2", { gmCalls, pageCalls });
  API.applyPendingRules();
  gmMode = "403"; gmCalls = 0; pageCalls = 0;
  API.saveRules([{ enable: true, uuid: "old4", data: { scope: ["all"], ruleName: "desc", ruleValue: "旧规则", isFunctionHandler: false }, dynamicData: [] }]);
  await API.syncRulesNow(false);
  ok("GM_xmlhttpRequest 非 2xx 时回退页面 fetch", pageCalls >= 1 && store["dy-refactor-pending-rules"][0].uuid === "r2", { gmCalls, pageCalls });
  API.ignorePendingRules();
  ok("忽略远程更新后待确认被清除且本地不变", !store["dy-refactor-pending-rules"] && store["dy-video-filter-rule"][0].uuid === "old4");
  delete sandbox.GM_xmlhttpRequest;
  win.fetch = origFetch;

  // v2.3.10 整批过滤兜底（推荐页 6/6 全命中时不能返回空列表，否则切换下一条卡住）
  console.log("\n== v2.3.10 推荐页整批过滤兜底 ==");
  const tabMeta = { scope: "xhr-tab", type: 1 };
  const mkAweme = (id, desc, live) => ({ aweme_id: id, desc: desc, aweme_type: live ? 101 : 0, video: live ? {} : { duration: 30000, play_addr: { url: "https://v/" + id } } });
  const ruleAll = [{ enable: true, uuid: "r-all", data: { scope: ["all"], ruleName: "desc", ruleValue: "广告", isFunctionHandler: false }, dynamicData: [] }];
  const rawAll = JSON.stringify({ aweme_list: [mkAweme("live1", "广告", true), mkAweme("vid1", "广告", false)], has_more: 1, status_code: 0 });
  const prAll = API.processResponseSync(tabMeta, rawAll, ruleAll, { stats: false });
  ok("整批命中后过滤结果为空数组", JSON.parse(prAll.text).aweme_list.length === 0 && prAll.removed === 2);
  const bridged = API.ensureNonEmptyBridge(tabMeta, prAll, rawAll);
  const bridgedList = JSON.parse(bridged.text).aweme_list;
  ok("整批过滤空时暂留 1 条普通视频兜底", !!bridged.bridge && bridgedList.length === 1 && bridgedList[0].aweme_id === "vid1");
  ok("兜底只保留 1 条且不发起任何合成滚轮/按键", !API.bridgeVideoIds && !API.bridgeTick);
  const rawMixed = JSON.stringify({ aweme_list: [mkAweme("a1", "广告", false), mkAweme("a2", "美食教程", false)], has_more: 1, status_code: 0 });
  const prMixed = API.processResponseSync(tabMeta, rawMixed, ruleAll, { stats: false });
  const keepMixed = API.ensureNonEmptyBridge(tabMeta, prMixed, rawMixed);
  ok("还有剩余视频时不启用兜底", !keepMixed.bridge && keepMixed.text === prMixed.text);
  const rawEmpty = JSON.stringify({ aweme_list: [], has_more: 0, status_code: 0 });
  ok("ensureNonEmptyBridge 对 removed=0 不处理", API.ensureNonEmptyBridge(tabMeta, { text: rawEmpty, removed: 0, total: 0, hits: [] }, rawEmpty).text === rawEmpty);
  const userHomeMeta = { scope: "xhr-userHome", type: 1 };
  const userHomeBridge = API.ensureNonEmptyBridge(userHomeMeta, prAll, rawAll);
  ok("用户主页/合集/搜索等非竖向 feed 不启用兜底", !userHomeBridge.bridge && userHomeBridge.text === prAll.text);
  const userHomeAll = API.processResponseSync(userHomeMeta, rawAll, ruleAll, { stats: false });
  const rawPart = JSON.stringify({ aweme_list: [mkAweme("b1", "广告", false), mkAweme("b2", "美食教程", false)], has_more: 1, status_code: 0 });
  const userHomePart = API.processResponseSync(userHomeMeta, rawPart, ruleAll, { stats: false });
  ok("所有用户主页列表彻底不过滤（整页全命中/部分命中都不改响应）", userHomeAll.removed === 0 && userHomeAll.text === rawAll && userHomePart.removed === 0 && userHomePart.text === rawPart);
  ok("原始空列表找不到兜底时返回原结果", (function () { const r = API.ensureNonEmptyBridge(tabMeta, { text: rawEmpty, removed: 1, total: 1, hits: [] }, JSON.stringify({ aweme_list: [], has_more: 1 })); return !r.bridge && r.text === rawEmpty; })());

  // v2.4.0 自动跳过视频内营销章节
  console.log("\n== v2.4.0 自动跳过营销章节 ==");
  const makeChapterVideo = (id) => ({
    readyState: 4, paused: false, currentTime: 0, duration: 60,
    closest: function (sel) {
      return sel === "[data-e2e-vid]" ? { getAttribute: function (n) { return n === "data-e2e-vid" ? id : null; } } : null;
    }
  });
  const chapVideo = {
    aweme_id: "9001", duration: 60000,
    chapter_list: [{ desc: "开场", timestamp: 0 }, { desc: "正片", timestamp: 5000 }, { desc: "广告", timestamp: 20000 }, { desc: "正片2", timestamp: 35000 }],
    chapter_data: JSON.stringify({ ad_chapter_index_list: [2] }),
    video: { play_addr: { url_list: ["https://v26-web.douyinvod.com/video/abc"] } }
  };
  API.collectChaptersFromData({ aweme_list: [chapVideo] });
  const rec9001 = API.chapterRecords["9001"];
  ok("采集 chapter_list + ad_chapter_index_list", !!rec9001 && rec9001.ranges.length === 1 && rec9001.ranges[0].start === 20000 && rec9001.ranges[0].end === 35000);
  const fv1 = makeChapterVideo("9001"); fv1.currentTime = 20.5;
  API.chapterCheckVideo(fv1);
  ok("进入营销章节先提示倒计时不立即跳", fv1.currentTime === 20.5 && API.hasChapterToastAction());
  API.chapterFinishCountdown();
  ok("倒计时结束自动跳到下一章节起始 + 0.08s", Math.abs(fv1.currentTime - 35.08) < 0.001, fv1.currentTime);
  const fv2 = makeChapterVideo("9001"); fv2.currentTime = 10;
  API.chapterCheckVideo(fv2);
  ok("非营销章节不跳转", fv2.currentTime === 10);
  API.collectChaptersFromData({ aweme_list: [{ aweme_id: "9002", duration: 60000, chapter_list: [{ timestamp: 0 }, { desc: "广告时间", timestamp: 20000 }], chapter_data: { ad_chapter_index_list: [1] } }] });
  ok("chapter_data 对象形式也支持且末章 end=null", !!API.chapterRecords["9002"] && API.chapterRecords["9002"].ranges[0].end === null);
  const fv3 = makeChapterVideo("9002"); fv3.currentTime = 25;
  API.chapterCheckVideo(fv3);
  API.chapterFinishCountdown();
  ok("末章营销章节倒计时后收缩 1.2s 跳到结尾前（防跳多）", Math.abs(fv3.currentTime - 58.88) < 0.01, fv3.currentTime);
  store["dy-refactor-chapter-skip"] = false;
  API.collectChaptersFromData({ aweme_list: [{ aweme_id: "9003", chapter_list: [{ timestamp: 0 }], chapter_data: { ad_chapter_index_list: [0] } }] });
  ok("关闭开关后不采集章节", !API.chapterRecords["9003"] && API.isChapterSkipEnabled() === false);
  delete store["dy-refactor-chapter-skip"];
  ok("无营销章节标记时 ranges 为空不记录", (function () { API.collectChaptersFromData({ aweme_list: [{ aweme_id: "9004", chapter_list: [{ timestamp: 0 }], chapter_data: { ad_chapter_index_list: [] } }] }); return !API.chapterRecords["9004"]; })());
  const fvNotInRange = makeChapterVideo("9001"); fvNotInRange.currentTime = 35.5;
  API.chapterCheckVideo(fvNotInRange);
  ok("章节结束后不再重复跳转", fvNotInRange.currentTime === 35.5);
  const fvNoId = { readyState: 4, paused: false, currentTime: 20.5, duration: 60, currentSrc: "https://v26-web.douyinvod.com/video/other-video-file.mp4" };
  API.chapterCheckVideo(fvNoId);
  ok("时长相近但没有明确 id 且播放地址不匹配时不误跳", fvNoId.currentTime === 20.5, fvNoId.currentTime);
  const fvWrongId = makeChapterVideo("9999"); fvWrongId.currentTime = 20.5; fvWrongId.currentSrc = "https://v26-web.douyinvod.com/video/abc";
  API.chapterCheckVideo(fvWrongId);
  ok("明确 aweme_id 与记录不符时绝不借用其它视频记录", fvWrongId.currentTime === 20.5, fvWrongId.currentTime);
  const fvUndo = makeChapterVideo("9001"); fvUndo.currentTime = 20.5;
  API.chapterCheckVideo(fvUndo);
  ok("进入营销章节先倒计时提示，不立即跳", fvUndo.currentTime === 20.5 && API.hasChapterToastAction() && API.chapterSkipDelay === 3, fvUndo.currentTime);
  API.chapterFinishCountdown();
  ok("倒计时结束无操作才自动跳过到章节结尾", Math.abs(fvUndo.currentTime - 35.08) < 0.001, fvUndo.currentTime);
  API.chapterUndoLastSkip();
  ok("撤销跳过回到跳过前位置", Math.abs(fvUndo.currentTime - 20.5) < 0.01, fvUndo.currentTime);
  API.chapterCheckVideo(fvUndo);
  ok("撤销后只提示+跳过按钮，不再倒计时自动跳", Math.abs(fvUndo.currentTime - 20.5) < 0.01 && API.hasChapterToastAction(), fvUndo.currentTime);
  API.chapterConfirmToast();
  ok("手动点「跳过」后才跳到章节结尾", Math.abs(fvUndo.currentTime - 35.08) < 0.001, fvUndo.currentTime);
  fvUndo.currentTime = 20.5;
  API.chapterCheckVideo(fvUndo);
  ok("再次进入该章节仍只提示不自动跳", Math.abs(fvUndo.currentTime - 20.5) < 0.01 && API.hasChapterToastAction(), fvUndo.currentTime);
  const segs9001 = API.chapterComputeSegments(API.chapterRecords["9001"], 60000);
  ok("进度条广告段百分比正确（20-35s / 60s）", segs9001.length === 1 && Math.abs(segs9001[0].left - 33.333) < 0.01 && Math.abs(segs9001[0].width - 25) < 0.01, segs9001);
  const segs9002 = API.chapterComputeSegments(API.chapterRecords["9002"], 60000);
  ok("末章广告段延伸到进度条结尾", segs9002.length === 1 && Math.abs(segs9002[0].left - 33.333) < 0.01 && Math.abs(segs9002[0].width - 66.667) < 0.01, segs9002);
  const rectNormal = { left: 200, top: 100, right: 1000, bottom: 700, width: 800, height: 600 };
  const posNormal = API.chapterToastCoords(rectNormal, 220, 40);
  ok("窗口模式提示框在视频右下角且避开底部控制条", posNormal.left === 768 && posNormal.top === 588, posNormal);
  const rectFull = { left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080 };
  const posFull = API.chapterToastCoords(rectFull, 220, 40);
  ok("全屏提示框在视频右下角且限定在视频内", posFull.left === 1688 && posFull.top === 968, posFull);
  const posSmall = API.chapterToastCoords({ left: 0, top: 0, right: 180, bottom: 120, width: 180, height: 120 }, 220, 40);
  ok("小视频区域时提示框仍钳制在视频区域内", posSmall.left === 12 && posSmall.top >= 12 && posSmall.top + 40 <= 108, posSmall);
  // 过滤路径：只遍历列表里的 aweme 提取章节（不做整棵 JSON 树扫描）
  const listPayload = { aweme_list: [{ aweme_id: "9005", duration: 30000, desc: "正常视频", chapter_list: [{ timestamp: 0 }, { timestamp: 12000 }], chapter_data: JSON.stringify({ ad_chapter_index_list: [1] }) }] };
  API.collectChaptersFromList(tabMeta, listPayload);
  ok("collectChaptersFromList 直接按列表提取营销章节", !!API.chapterRecords["9005"] && API.chapterRecords["9005"].ranges[0].start === 12000);
  const resWithChap = API.processResponseSync(tabMeta, JSON.stringify(listPayload), [], { stats: false });
  ok("processResponseSync 列表路径保留章节采集且不改无命中响应", resWithChap.removed === 0 && !!API.chapterRecords["9005"]);

  // v2.7.0：撤销持久化 / 倒计时可调 / 统计 / 命中复盘 / 例外名单
  console.log("\n== v2.7.0 撤销持久化、倒计时配置、统计与例外 ==");
  ok("撤销列表持久化到 GM 且重新加载后仍为手动模式", Array.isArray(store["dy-refactor-chapter-manual"])
    && store["dy-refactor-chapter-manual"].indexOf("9001:2") !== -1
    && (API.loadChapterManualKeys(), !!API.getChapterManualKeys()["9001:2"]));
  store["dy-refactor-chapter-countdown"] = 0;
  const fvPromptOnly = makeChapterVideo("9002"); fvPromptOnly.currentTime = 25;
  API.chapterCheckVideo(fvPromptOnly);
  ok("倒计时设为 0 时只提示不自动跳", API.getChapterSkipDelay() === 0 && fvPromptOnly.currentTime === 25 && API.hasChapterToastAction());
  store["dy-refactor-chapter-countdown"] = 5;
  ok("倒计时可调为 5 秒", API.getChapterSkipDelay() === 5);
  delete store["dy-refactor-chapter-countdown"];
  API.chapterRecordSkip({ id: "9001", start: 20000, end: 35000, label: "商品推荐" }, "倒计时");
  const cs = store["dy-refactor-chapter-stats"];
  ok("章节跳过统计累计段数、节省时长与最近明细", cs && cs.total >= 1 && cs.savedMs >= 15000 && cs.recent[0].label === "商品推荐", cs);
  ok("时间格式化 mm:ss", API.chapterFmtSec(20000) === "00:20" && API.chapterFmtSec(92000) === "01:32");
  API.saveRules(ruleAll);
  API.report(tabMeta, { removed: 1, total: 2, hits: ["r-all"] });
  ok("规则命中复盘记录规则名与作用域", API.getRecentRuleHits().length >= 1 && API.getRecentRuleHits()[0].scope === "xhr-tab" && API.getRecentRuleHits()[0].rule === "desc", API.getRecentRuleHits()[0]);
  API.chapterAddIgnoreId("9001");
  ok("章节跳过例外：按视频 ID 命中", API.chapterIsIgnored(API.chapterRecords["9001"]) === true);
  API.hideChapterToast();
  const fvIgnored = makeChapterVideo("9001"); fvIgnored.currentTime = 20.5;
  API.chapterCheckVideo(fvIgnored);
  ok("例外视频不提示也不跳过", fvIgnored.currentTime === 20.5 && !API.hasChapterToastAction());
  delete store["dy-refactor-chapter-ignore-ids"];

  // v2.8.0：P0 分层置信 + 区间硬化（依据 apk-analysis/ad-detection-research.md 2.3 / 5 P0）
  console.log("\n== v2.8.0 分层置信与区间硬化 ==");
  function mkChapNode(id, extra) {
    return Object.assign({
      aweme_id: id, duration: 60000,
      chapter_list: [
        { desc: "开场", timestamp: 0 },
        { desc: "正片", timestamp: 5000 },
        { desc: "推广段", timestamp: 20000 },
        { desc: "收尾", timestamp: 35000 }
      ],
      chapter_data: { ad_chapter_index_list: [2] }
    }, extra || {});
  }
  ok("P0 词表：硬广/软广正则可命中典型话术", API.CHAPTER_RE_HARD_AD.test("限时抢购 小黄车同款") && API.CHAPTER_RE_SOFT_AD.test("关注我 下期再见"));
  const tMarked = API.chapterTierOf(mkChapNode("9801"), { desc: "推广段" }, "推广段");
  ok("仅平台标记 → Tier B（仅平台标记，缺少强佐证）", tMarked.tier === "B" && /仅平台标记/.test(tMarked.reason), tMarked);
  const tAds = API.chapterTierOf(mkChapNode("9802", { is_ads: true }), {}, "推广段");
  ok("detectAds/parseAwemeInfo.isAds 命中 → Tier A", tAds.tier === "A" && tAds.reason === "平台广告标记", tAds);
  const tBrand = API.chapterTierOf(mkChapNode("9803", { web_raw_data: JSON.stringify({ brand_ad: { is_ad: true } }) }), {}, "推广段");
  ok("web_raw_data.brand_ad.is_ad 品牌广告 → Tier A", tBrand.tier === "A" && tBrand.reason === "平台广告标记", tBrand);
  const tHard = API.chapterTierOf(mkChapNode("9804"), {}, "品牌赞助限时优惠");
  ok("章节 desc/label 命中硬广词 → Tier A", tHard.tier === "A" && /硬广词命中/.test(tHard.reason), tHard);
  const tHardDesc = API.chapterTierOf(mkChapNode("9805", { desc: "点击下方链接下单" }), {}, "推广段");
  ok("视频 desc 命中硬广词 → Tier A", tHardDesc.tier === "A" && /硬广词命中/.test(tHardDesc.reason), tHardDesc);
  const tCart = API.chapterTierOf(mkChapNode("9806", { product_info: { product_id: "p1", title: "好物" } }), {}, "推广段");
  ok("挂车字段非空且非收尾话术 → Tier A", tCart.tier === "A" && /挂车商品/.test(tCart.reason), tCart);
  const tEmptyCart = API.chapterTierOf(mkChapNode("9807", { commerce_info: { promotion_info: null, cart_info: null } }), {}, "推广段");
  ok("空壳 commerce_info 不误判为挂车 → Tier B", tEmptyCart.tier === "B" && !tEmptyCart.hasCart, tEmptyCart);
  const tSoft = API.chapterTierOf(mkChapNode("9808"), {}, "关注我，下期预告");
  ok("软广/自我推广词命中 → Tier B", tSoft.tier === "B" && /软广\/自我推广/.test(tSoft.reason), tSoft);
  const tCartSoft = API.chapterTierOf(mkChapNode("9809", { product_info: { product_id: "p2" } }), {}, "记得关注，下期再见");
  ok("挂车但命中收尾话术 → 降级 Tier B", tCartSoft.tier === "B", tCartSoft);
  ok("图集 aweme_type=68 → Tier C", API.chapterTierOf(mkChapNode("9810", { aweme_type: 68 }), {}, "广告").tier === "C");
  ok("直播卡片 aweme_type=101 → Tier C", API.chapterTierOf(mkChapNode("9811", { aweme_type: 101 }), {}, "广告").tier === "C");
  API.collectChaptersFromData({ aweme_list: [
    mkChapNode("9812"),
    mkChapNode("9813", { aweme_type: 68 }),
    mkChapNode("9814", { aweme_type: 101 })
  ] });
  ok("采集落 tier/reason；图集/直播卡片不记录", API.chapterRecords["9812"] && API.chapterRecords["9812"].ranges[0].tier === "B"
    && API.chapterRecords["9812"].ranges[0].reason && !API.chapterRecords["9813"] && !API.chapterRecords["9814"], API.chapterRecords["9812"]);
  ok("已采集的 Tier A 区间带证据 reason", API.chapterRecords["9001"].ranges[0].tier === "A" && /硬广词命中/.test(API.chapterRecords["9001"].ranges[0].reason));
  API.collectChaptersFromData({ aweme_list: [{
    aweme_id: "9815", duration: 60000,
    chapter_list: [{ timestamp: 0 }, { timestamp: 20000 }, { timestamp: 22000 }, { timestamp: 35000 }],
    chapter_data: { ad_chapter_index_list: [1] }
  }] });
  ok("时长 <3s 的标记章节视为噪声不记录", !API.chapterRecords["9815"]);
  API.collectChaptersFromData({ aweme_list: [{
    aweme_id: "9816", duration: 21000,
    chapter_list: [{ timestamp: 0 }, { timestamp: 20000 }],
    chapter_data: { ad_chapter_index_list: [1] }
  }] });
  ok("末章不足 3s 同样视为噪声不记录", !API.chapterRecords["9816"]);
  API.hideChapterToast();
  const fvTierB = makeChapterVideo("9812"); fvTierB.currentTime = 20.5;
  API.chapterCheckVideo(fvTierB);
  API.chapterFinishCountdown();
  ok("Tier B 只提示、不倒计时不自动跳", fvTierB.currentTime === 20.5 && API.hasChapterToastAction());
  API.chapterConfirmToast();
  ok("Tier B 手动点「跳过」后才跳转", Math.abs(fvTierB.currentTime - 35.08) < 0.001, fvTierB.currentTime);
  API.chapterRecords["9817"] = { id: "9817", duration: 60000, ranges: [{ index: 0, start: 59000, end: null, label: "极短末章", tier: "A", reason: "硬广词命中：广告" }], sources: {}, author: "", sig: "9817-tail" };
  const fvTail = makeChapterVideo("9817"); fvTail.currentTime = 59.1;
  API.hideChapterToast();
  API.chapterCheckVideo(fvTail);
  API.chapterFinishCountdown();
  ok("末章收缩后不回退、不小于 start", fvTail.currentTime === 59.1, fvTail.currentTime);
  delete API.chapterRecords["9817"];
  const segsB = API.chapterComputeSegments(API.chapterRecords["9812"], 60000);
  ok("chapterComputeSegments 带 tier/reason/openEnded", segsB.length === 1 && segsB[0].tier === "B" && segsB[0].reason && segsB[0].openEnded === false, segsB);
  function fakeBarFor(id) {
    const prog = { style: {}, children: [], querySelector() { return null; }, appendChild(c) { this.children.push(c); } };
    const player = { querySelector(sel) { return sel.indexOf("xgplayer-progress") !== -1 ? prog : null; } };
    const v = { duration: 60, currentTime: 0, closest(sel) { return sel === "[data-e2e-vid]" ? { getAttribute() { return id; } } : player; } };
    return { prog, v };
  }
  const barB = fakeBarFor("9812"); API.chapterRenderProgressBar(barB.v);
  const segB = barB.prog.children[0] && barB.prog.children[0].children[0];
  ok("进度条 Tier B 浅色描边且 title 标注「软广/待确认」", !!segB && /rgba\(255,125,0,\.22\)/.test(segB.style.cssText)
    && segB.attrs && segB.attrs.title.indexOf("软广/待确认") !== -1, { segB, progChildren: barB.prog.children.length });
  const barA = fakeBarFor("9002"); API.chapterRenderProgressBar(barA.v);
  const segA = barA.prog.children[0] && barA.prog.children[0].children[0];
  ok("进度条 Tier A 保持实色橙段且无「软广/待确认」", !!segA && /background:#ff7d00/.test(segA.style.cssText)
    && segA.attrs && segA.attrs.title.indexOf("软广/待确认") === -1, { segA, progChildren: barA.prog.children.length });

  // 旧画质模式已移除（v2.2.5）
  ok("旧画质 API 已移除（applyQuality/nextFallbackGear/isAutoQualityMode）", typeof API.applyQuality === "undefined" && typeof API.nextFallbackGear === "undefined" && typeof API.isAutoQualityMode === "undefined");
  ok("guessGearTypeFromText 仍可用于自动画质菜单识别", API.guessGearTypeFromText("高清 1080P") === 1 && API.guessGearTypeFromText("超清 4K") === -2);
  ok("isQualityAutoEnabled: 未设置时默认关闭", API.isQualityAutoEnabled() === false);
  store["dy-refactor-quality-auto"] = true;
  ok("isQualityAutoEnabled: 设为 true 时执行", API.isQualityAutoEnabled() === true);
  delete store["dy-refactor-quality-auto"];
  ok("isQualityAutoEnabled: 删除后恢复默认关闭", API.isQualityAutoEnabled() === false);

  // 自动最高画质（v2.2.0）
  console.log("\n== v2.2.0 自动最高画质 ==");
  ok("pickHighestGear: 普通视频最高 1080P", API.pickHighestGear(["高清 1080P", "高清 720P", "标清 540P", "智能"]) === 1);
  ok("pickHighestGear: 有 4K 流 → 超清 4K", API.pickHighestGear(["超清 4K", "超清 2K", "高清 1080P", "高清 720P", "标清 540P", "智能"]) === -2);
  ok("pickHighestGear: 有 2K 流 → 超清 2K", API.pickHighestGear(["超清 2K", "高清 1080P", "高清 720P", "智能"]) === -1);
  ok("pickHighestGear: 只有智能 → null", API.pickHighestGear(["智能"]) === null);
  ok("pickHighestGear: 跳过登录专享档位", API.pickHighestGear(["超清 4K登录即享", "高清 1080P", "智能"]) === 1);
  ok("pickHighestGear: 极速不算高画质", API.pickHighestGear(["极速", "智能"]) === null);
  ok("pickFallbackGear: 4K 卡住 → 1080P", API.pickFallbackGear(["超清 4K", "超清 2K", "高清 1080P", "高清 720P", "标清 540P", "智能"], -2) === 1);
  ok("pickFallbackGear: 没有 1080P → 低一档 720P", API.pickFallbackGear(["超清 4K", "高清 720P", "标清 540P", "智能"], -2) === 2);
  ok("pickFallbackGear: 2K 卡住 → 1080P", API.pickFallbackGear(["超清 2K", "高清 1080P", "智能"], -1) === 1);
  ok("pickFallbackGear: 只有智能 → null", API.pickFallbackGear(["智能"], -2) === null);
  ok("findGearLabel: 按档位找菜单标签", API.findGearLabel(["超清 4K", "高清 1080P", "智能"], 1) === "高清 1080P");
  ok("findGearLabel: 跳过登录专享项", API.findGearLabel(["超清 4K登录即享", "智能"], -2) === null);

  // v2.2.7 AIGC / 直播兜底
  console.log("\n== v2.2.7 AIGC 声明 & 直播兜底 ==");
  const aigcFail = { aweme_id: "7720575493942021402", aweme_type: 0, desc: "如果你不小心考上了剑桥大学 #剑桥大学", author: { nickname: "x" }, video: { width: 1080, height: 1920 }, statistics: {}, risk_infos: { content: "", type: 0 }, video_control: { download_info: { fail_info: { code: 200142, msg: "作品含AI生成内容暂不可下载", reason: "aigc_forbidden" }, level: 1 } } };
  ok("isAigc: fail_info.reason=aigc_forbidden", API.parseAwemeInfo(aigcFail).isAigc === true);
  ok("isAigc: fail_info.msg 含「AI生成」", API.parseAwemeInfo({ aweme_id: "2", video_control: { download_info: { fail_info: { msg: "作品含AI生成内容暂不可下载" } } } }).isAigc === true);
  ok("isAigc: risk_infos.content「作者声明：内容由 AI 生成」", API.parseAwemeInfo({ aweme_id: "3", risk_infos: { content: "作者声明：内容由 AI 生成" } }).isAigc === true);
  ok("isAigc: 其他作者声明不误杀（个人观点/引人不适/来源于其他用户）", API.parseAwemeInfo({ aweme_id: "4", risk_infos: { content: "作者声明：个人观点，仅供参考" } }).isAigc === false && API.parseAwemeInfo({ aweme_id: "5", risk_infos: { content: "作者声明：可能引人不适，请谨慎观看" } }).isAigc === false && API.parseAwemeInfo({ aweme_id: "6", risk_infos: { content: "作者声明：内容来源于其他用户" } }).isAigc === false);
  ok("isAigc: 普通视频 + 空 fail_info 仍为 false", API.parseAwemeInfo({ aweme_id: "7", desc: "美食", video_control: { download_info: {} } }).isAigc === false);
  ok("riskInfoContent 作为规则字段可匹配", API.parseAwemeInfo({ aweme_id: "8", risk_infos: { content: "作者声明：内容由 AI 生成" } }).riskInfoContent === "作者声明：内容由 AI 生成");
  const aigcTextRule = { enable: true, uuid: "rule-aigc-text-227", data: { scope: ["all"], ruleName: ["desc", "textExtra", "videoTag", "mixInfoName", "seriesName", "riskInfoContent"], ruleValue: "作者声明[：:][ ]*内容由[ ]*AI[ ]*生成|内容由[ ]*AI[ ]*生成|AI[ ]*生成|AI[ ]*创作|AI[ ]*制作|AIGC|疑似AI|人工智能生成|AI[ ]*配音|AI[ ]*绘画|AI[ ]*换脸|数字人|虚拟主播|AI[ ]*教程", isFunctionHandler: false }, dynamicData: [] };
  ok("关键词规则命中 riskInfoContent", !!API.checkRulesSync([aigcTextRule], API.parseAwemeInfo({ aweme_id: "9", risk_infos: { content: "作者声明：内容由 AI 生成" } }), "xhr-tab"));
  ok("关键词规则命中带空格的「AI 创作」话题", !!API.checkRulesSync([aigcTextRule], API.parseAwemeInfo({ aweme_id: "10", desc: "短剧 #AI 创作浪潮计划", text_extra: [{ hashtag_name: "AI 创作浪潮计划" }] }), "xhr-tab"));
  ok("isLive: cell_room 为 JSON 字符串", API.parseAwemeInfo({ aweme_id: "L2", cell_room: JSON.stringify({ rawdata: JSON.stringify({ title: "直播间", owner: { nickname: "主播" }, user_count: 10 }) }) }).isLive === true);
  ok("isLive: aweme_type 为字符串 101", API.parseAwemeInfo({ aweme_id: "L3", aweme_type: "101" }).isLive === true);
  const liveRule = { enable: true, uuid: "rule-live-test", data: { scope: ["all"], ruleName: "isLive", ruleValue: "true", isFunctionHandler: false }, dynamicData: [] };
  const liveRawFeed = JSON.stringify({ aweme_list: [{ aweme_id: "L4", aweme_type: 101, cell_room: { rawdata: JSON.stringify({ id: 1, title: "直播", owner: { web_rid: "999", nickname: "主播" }, user_count: 123 }) } }, { aweme_id: "V1", aweme_type: 0, desc: "普通视频", author: { nickname: "n" }, video: {}, statistics: {} }], has_more: 1 });
  const liveRes = API.processResponseSync({ scope: "xhr-tab", type: 1 }, liveRawFeed, [liveRule]);
  ok("真实 feed 形态：直播条目被 rule-live 移除，普通视频保留", liveRes.removed === 1 && JSON.parse(liveRes.text).aweme_list.length === 1 && JSON.parse(liveRes.text).aweme_list[0].aweme_id === "V1", liveRes.hits);
  const moduleFeed = JSON.stringify({ cards: [{ aweme: { aweme_id: "M1", desc: "普通" }, cell_room: { rawdata: JSON.stringify({ title: "直播" }) } }, { aweme: { aweme_id: "M2", desc: "普通2" } }] });
  const modRes = API.processResponseSync({ scope: "xhr-module", type: 3 }, moduleFeed, [liveRule]);
  ok("module/feed（type 3）item.cell_room 合并后也能识别直播", modRes.removed === 1 && JSON.parse(modRes.text).cards.length === 1);
  ok("isAigcDeclarationText 判定", API.isAigcDeclarationText("作者声明：内容由 AI 生成") === true && API.isAigcDeclarationText("作品含AI生成内容暂不可下载") === true && API.isAigcDeclarationText("作者声明：个人观点，仅供参考") === false);

  // ---- v2.2.9：休息提醒文案判定 ----
  const R = API.isRestReminderText;
  ok("isRestReminderText：强文案（休息提醒）任意 DOM 都算", R("休息提醒", false) === true && R("休息提醒：您已连续观看 60 分钟", false) === true);
  ok("isRestReminderText：已连续观看 N 分钟算强文案", R("您已连续观看 45 分钟啦", false) === true && R("已连续浏览2小时", false) === true);
  ok("isRestReminderText：弱文案只在弹层里算", R("累了就休息一下吧", false) === false && R("累了就休息一下吧", true) === true && R("注意休息，保护眼睛", true) === true);
  ok("isRestReminderText：普通视频文案/声明不误伤", R("作者声明：内容由 AI 生成", true) === false && R("今天去公园玩了", true) === false && R("", true) === false && R(null, true) === false);
  ok("isRestReminderText：超长文本（整页容器）不算", R("休息提醒" + "x".repeat(700), true) === false);
  ok("restGuardScan 在无 body 环境下安全返回", (() => { try { API.restGuardScan(); return true; } catch (e) { return false; } })());

  // ---- v2.3.0：全屏 + 清屏样式 ----
  const CSS = String(API.STYLE_TWEAKS_CSS || "");
  ok("清屏样式：同时覆盖播放器全屏类与原生 :fullscreen 两种场景", CSS.includes(".basePlayerContainer.xgplayer-is-fullscreen.immersive-player-switch-on .xgplayer-controls") && CSS.includes(":fullscreen .basePlayerContainer.immersive-player-switch-on .xgplayer-controls"));
  ok("清屏样式：全屏清屏时隐藏底部控制条与视频信息层", /immersive-player-switch-on \.xgplayer-controls,[^{]*\{display:none !important;\}/.test(CSS) && CSS.includes(".player-position-box-bottom"));
  ok("清屏样式：视频容器铺满窗口、video contain 适配屏幕", CSS.includes(".xg-video-container{width:100vw !important;height:100vh !important;") && CSS.includes(".xg-video-container video{width:100% !important;height:100% !important;") && CSS.includes("object-fit:contain !important"));
  ok("清屏样式：不隐藏弹幕层 .danmu", !/\.danmu[^-a-zA-Z]/.test(CSS));
  ok("清屏样式：隐藏与播放器同级的浮层（返回按钮/搜索胶囊），播放器本身除外", CSS.includes(":has(> .basePlayerContainer.immersive-player-switch-on.xgplayer-is-fullscreen) > :not(.basePlayerContainer)") && CSS.includes(":fullscreen :has(> .basePlayerContainer.immersive-player-switch-on) > :not(.basePlayerContainer){display:none !important;}"));
  ok("清屏样式：沿祖先链隐藏不含播放器的兄弟分支（搜索弹层关闭按钮/合集面板等，按子元素排除 .dySwiperSlide，不放行含 <video> 的分支）", CSS.includes(":fullscreen :has(.basePlayerContainer.immersive-player-switch-on) > *:not(.dySwiperSlide):not(:has(.basePlayerContainer)):not(.basePlayerContainer){display:none !important;}") && !CSS.includes(":not(:has(video))") && !CSS.includes(":not(:has(> .dySwiperSlide))"));
  // ---- v2.3.3：先清屏再全屏时祖先容器仍窄，需一并撑满视口 ----
  ok("清屏样式：提供 .dy-fs-fill 撑满规则（先清屏再全屏右侧黑边，按需生效）", CSS.includes(".dy-fs-fill{width:100vw !important;max-width:100vw !important;}"));
  ok("清屏样式：导出 fsFillSync 且无全屏时不打标（安全返回）", typeof API.fsFillSync === "function" && (function () { API.fsFillSync(); return true; })());
  ok("清屏样式：提供 .dy-fs-hide 隐藏规则（JS 精确隐藏兄弟分支）", CSS.includes(".dy-fs-hide{display:none !important;}"));
  ok("清屏样式：导出 fsHideSync 且无全屏时不清标（安全返回）", typeof API.fsHideSync === "function" && (function () { API.fsHideSync(); return true; })());
  // ---- v2.3.4：隐藏规则不能动竖排轮播轨道的 slide，否则 translateY 错位黑屏 ----
  ok("清屏样式：隐藏规则按子元素排除轮播 slide（.dySwiperSlide 不被隐藏）", CSS.includes("> *:not(.dySwiperSlide):not(:has(.basePlayerContainer)):not(.basePlayerContainer)"));
  ok("清屏样式：fsFillSync 只给窄于视口的祖先打 .dy-fs-fill", code.includes('if (node.getBoundingClientRect().width < win.innerWidth - 2) node.classList.add("dy-fs-fill");'));

  // ---- v2.3.7：toast 样式独立注入，不依赖设置面板（否则首页 feed 会被撑出约 20px 可滚动高度，滚轮一滚内容上移、弹幕被头部遮挡） ----
  ok("v2.3.7：toast 样式独立导出且为 fixed 定位（不占文档流高度）", typeof API.TOAST_CSS === "string" && API.TOAST_CSS.includes("#dy-rf-toast{position:fixed;") && API.TOAST_CSS.includes("#dy-rf-toast.show{opacity:1}"));
  ok("v2.3.7：showToast 先注入独立样式 #dy-rf-toast-style 再创建 toast", typeof API.showToast === "function" && code.includes('if (el("dy-rf-toast-style")) return;') && code.includes('s.id = "dy-rf-toast-style";') && /function showToast\(msg\) \{\s*ensureToastStyle\(\);\s*var t = el\("dy-rf-toast"\);/.test(code));
  ok("v2.3.7：面板 CSS 数组复用 TOAST_CSS（不再各写一份）", /\n    TOAST_CSS\r?\n  \]\.join\("\\n"\);/.test(code));

  // ---- v2.3.8：自动画质切换/降级不再弹页面提示（原 toast 弹在顶部搜索框位置） ----
  ok("v2.3.8：自动画质切换/降级不再弹 toast（日志与面板状态保留）", !code.includes('showToast("已自动切换到') && !code.includes('showToast("高画质加载超时') && code.includes('自动画质：当前视频最高可用 " + (def ? def.gearName : best) + "，已切换"') && code.includes('自动画质：高画质加载卡住 " + Math.round(stalledMs / 1000)'));

  // ---- v2.11.2：AI 声明字段与文本扩展 / P1-4 aigc_info 空壳 ----
  section("v2.11.2 AI 声明与空壳判定");
  ok("isAigc: risk_infos 为数组含作者声明", API.parseAwemeInfo({ risk_infos: [{ type: 44, content: "作者声明：内容由 AI 生成" }] }).isAigc === true);
  ok("isAigc: declaration_info 含声明文本且 riskInfoContent 带出", (function () {
    var d = API.parseAwemeInfo({ declaration_info: { text: "作者声明：内容由 AI 生成" } });
    return d.isAigc === true && d.riskInfoContent === "作者声明：内容由 AI 生成";
  })());
  ok("isAigc: ai_generation_info / aweme_label 含声明文本", API.parseAwemeInfo({ ai_generation_info: { content: "内容由AI生成" } }).isAigc === true && API.parseAwemeInfo({ aweme_label: { text: "疑似使用了 AI 生成技术" } }).isAigc === true);
  ok("isAigc: author_artificial_label / aigc_clip / video.aigc_clip / is_aigc='1'", API.parseAwemeInfo({ author_artificial_label: true }).isAigc === true && API.parseAwemeInfo({ aigc_clip: true }).isAigc === true && API.parseAwemeInfo({ video: { aigc_clip: true } }).isAigc === true && API.parseAwemeInfo({ is_aigc: "1" }).isAigc === true);
  ok("isAigcDeclarationText: 平台「内容为AI技术制作」「疑似使用了AI生成技术」", API.isAigcDeclarationText("作者提示：内容为AI技术制作，虚构内容请谨慎甄别") === true && API.isAigcDeclarationText("疑似使用了AI生成技术，请谨慎甄别") === true && API.isAigcDeclarationText("作者声明：个人观点，仅供参考") === false);
  ok("P1-4: aigc_info:{type:0} 空壳不误杀，{type:1} / {is_aigc:1} 命中", API.parseAwemeInfo({ aigc_info: { type: 0 } }).isAigc === false && API.parseAwemeInfo({ aigc_info: { type: 1 } }).isAigc === true && API.parseAwemeInfo({ aigc_info: { is_aigc: 1 } }).isAigc === true);
  ok("规则文件 rule-aigc-text 命中新增声明文案", (function () {
    var rule = rulesFile.find(function (r) { return r.uuid === "rule-aigc-text"; });
    return !!rule && !!API.checkRulesSync([rule], API.parseAwemeInfo({ risk_infos: { content: "作者提示：内容为AI技术制作" } }), "xhr-tab");
  })());

  // ---- v2.11.2：直播字段补齐 / P0-5 空壳与非法 JSON 严格化 ----
  section("v2.11.2 直播卡片判定");
  ok("P0-5: cell_room 非法 JSON 字符串不误判直播", API.parseAwemeInfo({ cell_room: "not-json" }).isLive === false);
  ok("P0-5: cell_room:'{}' / live_info:{} / cell_room_info:{} 空壳不误判", API.parseAwemeInfo({ cell_room: "{}" }).isLive === false && API.parseAwemeInfo({ live_info: {} }).isLive === false && API.parseAwemeInfo({ cell_room_info: {} }).isLive === false);
  ok("isLive: cellRoom 驼峰对象 / cell_room JSON 字符串含 rawdata", API.parseAwemeInfo({ cellRoom: { rawdata: JSON.stringify({ title: "直播间" }) } }).isLive === true && API.parseAwemeInfo({ cell_room: JSON.stringify({ rawdata: JSON.stringify({ title: "直播间" }) }) }).isLive === true);
  ok("isLive: is_live=1 / rid+live_status / room_id / author.room_id+live_status=1", API.parseAwemeInfo({ is_live: 1 }).isLive === true && API.parseAwemeInfo({ rid: "r1", live_status: 2 }).isLive === true && API.parseAwemeInfo({ room_id: "999" }).isLive === true && API.parseAwemeInfo({ author: { room_id: "888", live_status: 1 } }).isLive === true && API.parseAwemeInfo({ author: { live_status: 1 } }).isLive === false);
  ok("isLive: live_room / webcast_room / room_info / live_sort_info / author.room_data 命中", API.parseAwemeInfo({ live_room: { id: 1 } }).isLive === true && API.parseAwemeInfo({ webcast_room: { id: 1 } }).isLive === true && API.parseAwemeInfo({ room_info: { id: 1 } }).isLive === true && API.parseAwemeInfo({ live_sort_info: { sort: 1 } }).isLive === true && API.parseAwemeInfo({ author: { room_data: { id: 1 } } }).isLive === true);
  ok("isLive: 普通带「直播」文案短视频与 live_status:0 不误杀", API.parseAwemeInfo({ desc: "直播中，点击或按↓进入直播间" }).isLive === false && API.parseAwemeInfo({ live_status: 0 }).isLive === false);
  ok("isLive: module/feed item.cellRoom 合并识别", (function () {
    var raw = JSON.stringify({ cards: [{ aweme: { aweme_id: "ML1", desc: "普通" }, cellRoom: { rawdata: JSON.stringify({ title: "直播间" }) } }, { aweme: { aweme_id: "V2", desc: "视频" } }] });
    var res = API.processResponseSync({ scope: "xhr-module", type: 3 }, raw, [liveRule]);
    return res.removed === 1 && JSON.parse(res.text).cards.length === 1;
  })());

  // ---- v2.11.2：设置面板打开时提示框归属与居中置底 ----
  section("v2.11.2 弹窗内提示框定位");
  ok("TOAST_CSS / CHAPTER_TOAST_CSS 含 .in-panel 居中置底规则", API.TOAST_CSS.includes("#dy-rf-toast.in-panel{top:auto;bottom:88px}") && API.CHAPTER_TOAST_CSS.includes("#dy-rf-chapter-toast.in-panel{right:auto;bottom:88px;left:50%;transform:translateX(-50%)}"));
  (function () {
    var appends = 0, origAppend = doc.body.appendChild;
    doc.body.appendChild = function (c) { appends++; return origAppend(c); };
    API.showToast("面板外提示");
    var outside = domById["dy-rf-toast"];
    var outsideOk = outside.className === "show";
    var outsideAppends = appends;
    domById["dy-rf-panel"] = { id: "dy-rf-panel" };
    API.showToast("面板内提示");
    var insideOk = outside.className === "show in-panel" && appends === outsideAppends + 1;
    delete domById["dy-rf-panel"];
    API.showToast("恢复顶部提示");
    var restoredOk = outside.className === "show";
    doc.body.appendChild = origAppend;
    ok("showToast：面板外 show / 面板内 show in-panel 且重挂 body 末尾 / 关闭恢复", outsideOk && insideOk && restoredOk);
  })();
  (function () {
    domById["dy-rf-panel"] = { id: "dy-rf-panel" };
    API.showChapterNotice("已撤销 · 仅提示", 1000);
    var ct = domById["dy-rf-chapter-toast"];
    var noticeOk = !!ct && ct.className === "notice show in-panel" && ct.style.left === "" && ct.style.top === "";
    API.showChapterSkipToast(null, "k:0", 1, "skipped", 2, { id: "k", start: 0, end: 2000 });
    var skipOk = ct.className === "skipped show in-panel" && ct.style.left === "" && ct.style.right === "" && ct.style.bottom === "";
    API.positionChapterToast();
    var posOk = ct.style.left === "" && ct.style.top === "";
    delete domById["dy-rf-panel"];
    API.hideChapterToast();
    ok("章节提示框：面板内 notice/skipped 带 in-panel 且不清算视频坐标", noticeOk && skipOk && posOk);
  })();
  ok("代码约束：showToast/showChapterSkipToast/showChapterNotice/positionChapterToast 均按 el(\"dy-rf-panel\") 切换", /if \(el\("dy-rf-panel"\)\) \{\r?\n\s*t\.className = "show in-panel";/.test(code) && code.includes('t.className = el("dy-rf-panel") ? "notice show in-panel" : "notice show";') && code.includes('t.className = el("dy-rf-panel") ? mode + " show in-panel" : mode + " show";') && /if \(el\("dy-rf-panel"\)\) \{\r?\n\s*t\.style\.left = "";/.test(code));

  // ---- v2.12.1：P1-2 规则误杀收紧 / P1-1 大小写 / P1-3 数值归一化 / P1-5 缓存失效 / P2-1 全命中归因 ----
  section("v2.12.1 规则收紧与判定引擎 P1/P2");
  function ruleOf(uuid) { return rulesFile.find(function (r) { return r.uuid === uuid; }); }
  function hit(uuid, desc, nickname) {
    var r = ruleOf(uuid);
    if (!r) return false;
    return !!API.checkRulesSync([r], API.parseAwemeInfo({ aweme_id: "p", desc: desc, author: { nickname: nickname || "" } }), "xhr-tab");
  }
  var negativeCases = [
    ["rule-huawei", "ultimate 音质真不错"],
    ["rule-huawei", "我的 classmate 今天结婚"],
    ["rule-huawei", "花粉过敏必备攻略"],
    ["rule-huawei", "大嘴猴童装清仓"],
    ["rule-xiaomi", "桂林米粉的做法"],
    ["rule-xiaomi", "米粉店探店"],
    ["rule-car", "提了个问题想请教"],
    ["rule-car", "皮肤保养小技巧"],
    ["rule-car", "越野跑入门训练"],
    ["rule-car", "手机续航 12 小时实测"],
    ["rule-car", "老司机都懂的梗"],
    ["rule-nick-news", "突发奇想做一道甜品"],
    ["rule-nick-news", "健身打卡日报"],
    ["rule-nick-news", "电影里的记者太帅了"],
    ["rule-drama-push", "这部动画第3集真好看"],
    ["rule-drama-push", "经典小说赏析课"],
    ["rule-drama-push", "一口气看完四本书"],
    ["rule-region", "北京烤鸭怎么做"],
    ["rule-region", "四川话教学"],
    ["rule-region", "上海戏剧学院介绍"],
    ["rule-chicken-soup", "底层逻辑分析"],
    ["rule-chicken-soup", "情绪价值科普"],
    ["rule-cuisine", "今日美食分享"],
    ["rule-cuisine", "下饭菜推荐"],
    ["rule-scam-money", "象棋棋牌教学"],
    ["rule-scam-money", "购物返利攻略"],
    ["rule-gender-war", "独立女性成长话题"],
    ["rule-gender-war", "觉醒年代观后感"],
    ["rule-gender-war", "各地彩礼习俗科普"],
    ["rule-politics", "公司主席致辞"],
    ["rule-politics", "校园学生会选举"],
    ["rule-aigc-text", "数字人技术科普"],
    ["rule-aigc-text", "虚拟主播介绍"],
    ["rule-aigc-text", "AI教程入门"],
    ["rule-ad-words", "同款穿搭分享"],
    ["rule-ad-words", "点击下方看合集"]
  ];
  var falsePos = negativeCases.filter(function (c) { return hit(c[0], c[1]); });
  ok("P1-2：36 条高误杀负样本全部不命中", falsePos.length === 0, falsePos);
  var positiveCases = [
    ["rule-huawei", "华为 Mate 60 发布"],
    ["rule-huawei", "mate60 真香"],
    ["rule-huawei", "Pura 80 影像升级"],
    ["rule-huawei", "华为花粉俱乐部"],
    ["rule-xiaomi", "redmi 新机发布"],
    ["rule-xiaomi", "小米米粉节来了"],
    ["rule-car", "提车了！第一辆车"],
    ["rule-car", "suv 怎么选"],
    ["rule-car", "汽车保养避坑"],
    ["rule-drama-push", "小说推文看全文"],
    ["rule-drama-push", "更新到第3集抢先看"],
    ["rule-region", "地域黑真的没必要"],
    ["rule-region", "省份排名引战"],
    ["rule-aigc-text", "ai生成视频声明"],
    ["rule-aigc-text", "AIGC 作品展"],
    ["rule-aigc-text", "作者提示：内容为AI技术制作"],
    ["rule-nick-news", "央视新闻直播间"],
    ["rule-nick-news", "突发新闻现场"],
    ["rule-gender-war", "田园女权又来了"],
    ["rule-chicken-soup", "富人思维与吸引力法则"]
  ];
  var falseNeg = positiveCases.filter(function (c) { return !hit(c[0], c[1]); });
  ok("P1-2/P1-1：20 条正样本全部命中（含大小写不敏感）", falseNeg.length === 0, falseNeg);
  ok("P1-1：testMatch ignoreCase 开启/关闭与缓存隔离", API.testMatch("mate 60", "\\bmate\\s?[0-9x]{1,3}\\b", true) === true && API.testMatch("ultimate", "\\bmate\\s?[0-9x]{1,3}\\b", true) === false && API.testMatch("MATE 60", "\\bmate\\s?[0-9x]{1,3}\\b", false) === false);
  ok("P1-3：duration 字符串与顶层兜底归一化", API.parseAwemeInfo({ video: { duration: "2500" } }).duration === 2500 && API.parseAwemeInfo({ duration: 2000 }).duration === 2000 && API.parseAwemeInfo({ video: { duration: "abc" } }).duration === undefined);
  ok("P1-3：matchOne 数值字符串走比较分支", API.matchOne("2500", { ruleName: "duration", ruleValue: "<3000" }, {}) === true && API.matchOne("2500", { ruleName: "duration", ruleValue: ">3000" }, {}) === false);
  ok("P2：diggCount 缺统计不归零，避免 rule-zero-digg 误杀", API.parseAwemeInfo({ statistics: {} }).diggCount === undefined && API.checkRulesSync([{ enable: true, uuid: "rule-zero-digg", data: { scope: ["all"], ruleName: "diggCount", ruleValue: "=0" } }], API.parseAwemeInfo({ statistics: {} }), "xhr-tab") === null);
  (function () {
    var k = "cache-test|s|u";
    API.cachePut(k, { text: "旧结果", removed: 1, total: 1, hits: ["old"], ts: Date.now() });
    var before = !!API.cacheTake(k);
    API.cachePut(k, { text: "旧结果2", removed: 1, total: 1, hits: ["old"], ts: Date.now() });
    API.saveRules([{ enable: true, uuid: "new", data: { scope: ["all"], ruleName: "desc", ruleValue: "新规则" } }]);
    ok("P1-5：saveRules 清空补页缓存", before && API.cacheTake(k) === null);
    API.cachePut(k, { text: "旧结果3", removed: 1, total: 1, hits: ["old"], ts: Date.now() });
    store[API.KEY.pendingRules] = [{ enable: true, uuid: "remote", data: { scope: ["all"], ruleName: "desc", ruleValue: "远程" } }];
    var applied = API.applyPendingRules();
    ok("P1-5：applyPendingRules 清空补页缓存", applied && API.cacheTake(k) === null);
  })();
  (function () {
    var rA = { enable: true, uuid: "rule-A", data: { scope: ["all"], ruleName: "desc", ruleValue: "广告" } };
    var rB = { enable: true, uuid: "rule-B", data: { scope: ["all"], ruleName: "desc", ruleValue: "推广" } };
    var allHits = [];
    var first = API.checkRulesSync([rA, rB], API.parseAwemeInfo({ desc: "广告推广" }), "xhr-tab", allHits);
    var raw = JSON.stringify({ aweme_list: [{ aweme_id: "h1", desc: "广告推广" }] });
    var res = API.processResponseSync({ scope: "xhr-tab", type: 1 }, raw, [rA, rB]);
    API.report({ scope: "xhr-tab" }, res);
    var recent = API.getRecentRuleHits();
    ok("P2-1：checkRulesSync 收集全部命中但返回首条", first.uuid === "rule-A" && allHits.join(",") === "rule-A,rule-B");
    ok("P2-1：processResponseSync/report 保留全部命中归因", res.allHits && res.allHits.join(",") === "rule-A,rule-B" && recent[0].rule === "rule-B" && recent[1].rule === "rule-A");
  })();

  // ---- v2.13.0：试运行模式 / 最近命中快照 / 误杀一键放行 ----
  section("v2.13.0 试运行、快照与放行例外");
  API.saveAllowList([]);
  API.clearSnapshots();
  store[API.KEY.dryRun] = false;
  var adRule = { enable: true, uuid: "rule-test-ad", data: { scope: ["all"], ruleName: "desc", ruleValue: "广告" } };
  var feedRaw = JSON.stringify({ aweme_list: [
    { aweme_id: "A1", desc: "广告推广", author: { nickname: "测试号A", uid: "u1" } },
    { aweme_id: "A2", desc: "普通视频", author: { nickname: "测试号B", uid: "u2" } }
  ] });
  ok("试运行默认关闭", API.isDryRun() === false);
  ok("放行例外：类型校验、去重与 isAllowed 精确匹配",
    API.addAllowEntry("author", "测试号A") === true &&
    API.addAllowEntry("author", "测试号A") === false &&
    API.addAllowEntry("bogus", "x") === false &&
    API.isAllowed(API.parseAwemeInfo({ author: { nickname: "测试号A" } })) === true &&
    API.isAllowed(API.parseAwemeInfo({ author: { nickname: "测试号A2" } })) === false);
  (function () {
    var r = API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    ok("作者放行例外生效：命中规则作者 video 不被移除", r.removed === 0 && JSON.parse(r.text).aweme_list.length === 2);
    API.removeAllowEntry(0);
    var r2 = API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    ok("移除放行例外后恢复正常过滤", r2.removed === 1 && JSON.parse(r2.text).aweme_list[0].aweme_id === "A2");
  })();
  ok("放行例外：UUID 放行生效", (function () {
    API.addAllowEntry("uuid", "A1");
    var r = API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    return r.removed === 0;
  })());
  API.saveAllowList([]);
  ok("正常过滤写入命中快照（标题/作者/规则/模式）", (function () {
    API.clearSnapshots();
    API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    var s = API.getSnapshots();
    API.flushSnapshots();
    return s.length === 1 && s[0].id === "A1" && s[0].nick === "测试号A" && s[0].desc === "广告推广" &&
      s[0].rule === "rule-test-ad" && s[0].mode === "removed" &&
      Array.isArray(JSON.parse(win.sessionStorage.getItem(API.KEY.snapshots)));
  })());
  ok("同一视频重复命中快照去重", (function () {
    API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    return API.getSnapshots().length === 1;
  })());
  (function () {
    var totalBefore = JSON.parse(win.sessionStorage.getItem(API.KEY.stats) || '{"total":0}').total;
    store[API.KEY.dryRun] = true;
    var r = API.processResponseSync({ scope: "xhr-tab", type: 1 }, feedRaw, [adRule]);
    API.report({ scope: "xhr-tab" }, r);
    var totalAfter = JSON.parse(win.sessionStorage.getItem(API.KEY.stats) || '{"total":0}').total;
    var snap = API.getSnapshots()[0];
    ok("试运行：响应文本不变、removed=0、dryHits 记录命中", r.removed === 0 && r.text === feedRaw && r.dryHits.length === 1 && r.dryHits[0].id === "A1");
    ok("试运行：不写屏蔽统计、快照改为 dry 模式、命中归因仍记录", totalAfter === totalBefore && snap.mode === "dry" && API.getRecentRuleHits()[0].rule === "rule-test-ad");
    ok("试运行角标 CSS：只加视觉标记、pointer-events:none", API.DRY_HIT_CSS.includes("attr(data-dy-dry-hit)") && API.DRY_HIT_CSS.includes("pointer-events:none"));
    // 卡片打标与清理
    var attrs = { "data-e2e-video-id": "A1" };
    var card = {
      getAttribute(k) { return attrs[k] === undefined ? null : attrs[k]; },
      setAttribute(k, v) { attrs[k] = String(v); },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
      removeAttribute(k) { delete attrs[k]; }
    };
    var origQA = doc.querySelectorAll, origGE = doc.getElementById, origHA = doc.head.appendChild;
    doc.querySelectorAll = function (sel) { return sel.indexOf("data-e2e-video-id") !== -1 || sel.indexOf("data-dy-dry-hit") !== -1 ? [card] : []; };
    doc.getElementById = function (id) { return domById[id] || null; };
    doc.head.appendChild = function (c) { if (c && c.id) { domById[c.id] = c; c.parentNode = doc.head; } return c; };
    doc.head.removeChild = function (c) { if (c && c.id) { delete domById[c.id]; c.parentNode = null; } return c; };
    API.dryRunMarkCards();
    var marked = attrs["data-dy-dry-hit"] === "rule-test-ad" && !!domById["dy-rf-dry-style"];
    store[API.KEY.dryRun] = false;
    API.dryRunMarkCards();
    var cleared = !attrs["data-dy-dry-hit"] && !domById["dy-rf-dry-style"];
    doc.querySelectorAll = origQA;
    doc.getElementById = origGE;
    doc.head.appendChild = origHA;
    delete doc.head.removeChild;
    delete domById["dy-rf-dry-style"];
    ok("试运行角标：命中卡片打属性并注入样式，关闭时清除属性与样式", marked && cleared);
  })();
  ok("快照清零与放行列表清空", (function () {
    API.clearSnapshots();
    API.saveAllowList([]);
    return API.getSnapshots().length === 0 && win.sessionStorage.getItem(API.KEY.snapshots) === null && API.getAllowList().length === 0;
  })());

}
