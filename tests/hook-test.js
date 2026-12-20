/* 集成自测：在 stub 浏览器里载入油猴脚本，验证 fetch / XHR 拦截、补页、预取缓存 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const scriptPath = path.join(__dirname, "..", "douyin-optimized-lite.user.js");
const code = fs.readFileSync(scriptPath, "utf8");

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log("  FAIL " + name + (extra !== undefined ? " -> " + JSON.stringify(extra) : "")); }
}

/* ---------- 最小浏览器环境 ---------- */
class MockHeaders {
  constructor(init) {
    this._m = {};
    if (init) {
      if (init instanceof MockHeaders) { for (const k in init._m) this._m[k] = init._m[k]; }
      else if (Array.isArray(init)) init.forEach(p => { if (p && p.length === 2) this._m[String(p[0]).toLowerCase()] = String(p[1]); });
      else if (typeof init === "object") for (const k in init) this._m[String(k).toLowerCase()] = String(init[k]);
    }
  }
  get(k) { const v = this._m[String(k).toLowerCase()]; return v === undefined ? null : v; }
  set(k, v) { this._m[String(k).toLowerCase()] = String(v); }
  forEach(cb) { for (const k in this._m) cb(this._m[k], k); }
}
class MockResponse {
  constructor(body, init) {
    this._text = String(body === undefined ? "" : body);
    this.status = (init && init.status) || 200;
    this.statusText = (init && init.statusText) || "";
    this.headers = new MockHeaders(init && init.headers);
    this.url = ""; this.redirected = false; this.type = "basic";
  }
  get ok() { return this.status >= 200 && this.status < 300; }
  text() { return Promise.resolve(this._text); }
  json() { return Promise.resolve(JSON.parse(this._text)); }
  clone() {
    const r = new MockResponse(this._text, { status: this.status, statusText: this.statusText, headers: new MockHeaders(this.headers) });
    r.url = this.url;
    return r;
  }
}

function aweme(id, desc, nick) {
  return { aweme_id: id, desc: desc, author: { nickname: nick || "作者" }, video: { duration: 30000 }, statistics: { digg_count: 100 } };
}
const GOOD = i => aweme("g" + i, "美食教程 " + i);
const BAD = i => aweme("b" + i, "电影解说 第" + i + "期");

const requests = [];
function pageText(items, hasMore, cursor, extra) {
  return JSON.stringify(Object.assign({ status_code: 0, aweme_list: items, has_more: hasMore ? 1 : 0, max_cursor: String(cursor) }, extra || {}));
}
/* 按 max_cursor 分发不同页 */
function responder(url) {
  let cursor = "0";
  try { cursor = new URL(url, "https://www.douyin.com/").searchParams.get("max_cursor") || "0"; } catch (e) {}
  requests.push({ url: String(url), cursor: cursor });
  if (cursor === "0") return pageText(
    [BAD(1), BAD(2), BAD(3), BAD(4), BAD(5), BAD(6), BAD(7), BAD(8), GOOD(1), GOOD(2)], true, 100);
  if (cursor === "100") {
    const p2 = []; for (let i = 0; i < 10; i++) p2.push(GOOD(10 + i));
    return pageText(p2, true, 200);
  }
  if (cursor === "200") return pageText([BAD(20), GOOD(20), BAD(21), GOOD(21), BAD(22), GOOD(22), BAD(23), GOOD(23)], false, 300);
  if (cursor === "500") return pageText([GOOD(50), GOOD(51), GOOD(52), GOOD(53), GOOD(54)], false, 600);
  if (cursor === "1000") return pageText([BAD(30), BAD(31), BAD(32), BAD(33), BAD(34), BAD(35), GOOD(30)], true, 1100);
  if (cursor === "1100") return pageText([GOOD(40), GOOD(41), GOOD(42), GOOD(43), GOOD(44)], true, 1200);
  if (cursor === "1200") return pageText([GOOD(60), GOOD(61), GOOD(62), GOOD(63)], false, 1300);
  if (cursor === "2000") return pageText([BAD(40), BAD(41), BAD(42), GOOD(70), GOOD(71)], false, 2100);
  return pageText([], false, cursor);
}

const rawFetch = function (input, init) {
  const url = typeof input === "string" ? input : (input && input.url) || "";
  const text = responder(url);
  const r = new MockResponse(text, { status: 200, statusText: "OK", headers: { "content-type": "application/json; charset=utf-8" } });
  r.url = url;
  return Promise.resolve(r);
};

/* Mock XHR */
function MockXHR() {
  this.readyState = 0; this.responseType = ""; this.status = 0; this._text = "";
  this._m = "GET"; this._u = "";
}
MockXHR.prototype.open = function (m, u) { this._m = String(m || "GET"); this._u = String(u); this.readyState = 1; };
MockXHR.prototype.setRequestHeader = function () {};
MockXHR.prototype.send = function () {
  this._text = responder(this._u);
  this.status = 200; this.readyState = 4;
  if (typeof this.onreadystatechange === "function") this.onreadystatechange();
  if (typeof this.onload === "function") this.onload();
};
Object.defineProperty(MockXHR.prototype, "responseText", {
  configurable: true,
  get() { if (this.responseType !== "" && this.responseType !== "text") throw new Error("InvalidStateError"); return this._text; }
});
Object.defineProperty(MockXHR.prototype, "response", {
  configurable: true,
  get() {
    if (this.responseType === "json") { try { return JSON.parse(this._text); } catch (e) { return null; } }
    if (this.responseType === "" || this.responseType === "text") return this._text;
    return null;
  }
});

/* ---------- window / document ---------- */
const doc = {
  readyState: "complete",
  head: { appendChild() {} },
  documentElement: { appendChild() {} },
  body: { appendChild() {}, removeChild() {} },
  addEventListener() {},
  getElementById() { return null; },
  createElement() { return { style: {}, addEventListener() {}, click() {}, appendChild() {} }; }
};
const win = {
  document: doc,
  location: { href: "https://www.douyin.com/?recommend=1" },
  history: { pushState() {}, replaceState() {} },
  sessionStorage: {
    _d: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  addEventListener() {},
  removeEventListener() {},
  fetch: rawFetch,
  XMLHttpRequest: MockXHR,
  Headers: MockHeaders,
  Response: MockResponse,
  confirm() { return true; },
  alert() {},
  setTimeout, clearTimeout, setInterval, clearInterval
};
win.window = win;
win.self = win; win.top = win;

const store = {};
const rules = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "rules", "抖音优化-视频过滤规则.json"), "utf8"));
// 只保留与测试相关的两条规则：电影|解说
const testRules = [{
  enable: true, uuid: "r-test", name: "电影解说", data: { scope: ["all"], ruleName: ["desc"], ruleValue: "电影\\|解说|电影|解说", isFunctionHandler: false, remarks: "" }, dynamicData: []
}];
store["dy-video-filter-rule"] = testRules;

const sandbox = {
  console, URL, Blob: class {}, FileReader: class {}, Promise, Map, Set, JSON, Math, Date, RegExp,
  Number, String, Object, Array, Boolean, Function,
  setTimeout, clearTimeout, setInterval, clearInterval,
  Headers: MockHeaders, Response: MockResponse,
  window: win, unsafeWindow: win,
  GM_getValue(k, d) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d; },
  GM_setValue(k, v) { store[k] = v; },
  GM_deleteValue(k) { delete store[k]; },
  GM_registerMenuCommand() {},
  GM_unregisterMenuCommand() {}
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: scriptPath });

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log("== fetch hook：过滤 + 异步补页 ==");
  const res1 = await win.fetch("https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=0&a_bogus=A1&count=10", { method: "GET" });
  const j1 = await res1.json();
  ok("fetch 返回过滤后的新 Response", j1 && Array.isArray(j1.aweme_list), j1);
  ok("8 条被过滤后被移除且不足 4 条触发补页（2 剩 + 10 补 = 12）", j1.aweme_list.length === 12, j1.aweme_list.length);
  ok("过滤结果不含命中项", j1.aweme_list.every(a => a.desc.indexOf("电影") === -1 && a.desc.indexOf("解说") === -1));
  ok("补页后游标推进到 page2 的下一页(200)", String(j1.max_cursor) === "200" && j1.has_more === 1, { max_cursor: j1.max_cursor, has_more: j1.has_more });
  ok("新 Response 可 clone 再读", (await res1.clone().json()).aweme_list.length === 12);

  console.log("\n== fetch hook：预取缓存命中 ==");
  await sleep(80); // 等预取（cursor=200）完成
  const before = requests.length;
  const res2 = await win.fetch("https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=200&a_bogus=B2&count=10", { method: "GET" });
  const j2 = await res2.json();
  ok("a_bogus 变化仍命中预取缓存", requests.length === before + 1, requests.length - before);
  ok("缓存内容为已过滤的 page3（4 条）", j2.aweme_list.length === 4 && j2.aweme_list.every(a => a.desc.indexOf("电影") === -1), j2.aweme_list.length);
  ok("缓存内容游标/结束位正确", String(j2.max_cursor) === "300" && j2.has_more === 0, { max_cursor: j2.max_cursor, has_more: j2.has_more });

  console.log("\n== fetch hook：无命中不改写但可继续读取 ==");
  const res3 = await win.fetch("https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=500&a_bogus=C3", { method: "GET" });
  const j3 = await res3.json();
  ok("无命中内容原样保留", j3.aweme_list.length === 5 && String(j3.max_cursor) === "600");
  ok("无命中时返回的 Response 仍可 clone", (await res3.clone().json()).aweme_list.length === 5);

  console.log("\n== 统计数据 ==");
  await sleep(900); // 等统计 800ms 合并写盘
  const stats = JSON.parse(win.sessionStorage.getItem("dy-refactor-filter-stats") || "null");
  ok("sessionStorage 记录了屏蔽统计", !!stats && stats.total > 0 && stats.byRule["r-test"] > 0, stats);

  console.log("\n== XHR hook：responseText + 同步补页 ==");
  const x1 = new win.XMLHttpRequest();
  x1.open("GET", "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=1000&a_bogus=D1");
  x1.send();
  const xj1 = JSON.parse(x1.responseText);
  ok("XHR responseText 已过滤", xj1.aweme_list.every(a => a.desc.indexOf("电影") === -1 && a.desc.indexOf("解说") === -1));
  ok("XHR 过滤后剩余 1 条触发同步补页（1 + 5 = 6）", xj1.aweme_list.length === 6, xj1.aweme_list.length);
  ok("XHR 补页后游标推进 (1200)", String(xj1.max_cursor) === "1200" && xj1.has_more === 1, { max_cursor: xj1.max_cursor });

  console.log("\n== XHR hook：responseType=json ==");
  const x2 = new win.XMLHttpRequest();
  x2.responseType = "json";
  x2.open("GET", "https://www.douyin.com/aweme/v1/web/tab/feed/?max_cursor=2000&a_bogus=E1");
  x2.send();
  const xr2 = x2.response;
  ok("responseType=json 返回过滤后的对象", xr2 && xr2.aweme_list.length === 2 && xr2.aweme_list.every(a => a.desc.indexOf("电影") === -1), xr2);

  console.log("\n========================================");
  console.log("HOOK TEST  PASS: " + pass + "   FAIL: " + fail);
  console.log("========================================");
  process.exit(fail > 0 ? 1 : 0);
})();
