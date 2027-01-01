// 模拟 Quantumult X 环境，验证脚本行为。不连接任何真实服务。
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const script = fs.readFileSync(
  path.join(__dirname, "..", "qx", "jd_cookie_to_qinglong.js"),
  "utf8"
);

function runScenario({ headers, store, envs }) {
  const calls = [];
  const notes = [];
  let doneResolve;
  const donePromise = new Promise((r) => (doneResolve = r));

  const sandbox = {
    console,
    $request: { headers, url: "https://api.m.jd.com/client.action" },
    $prefs: {
      valueForKey: (k) => (k in store ? store[k] : null),
      setValueForKey: (v, k) => {
        store[k] = v;
        return true;
      },
    },
    $notify: (title, _sub, body) => notes.push(title + " " + body),
    $task: {
      fetch: async ({ url, method, body }) => {
        calls.push({ method, url, body });
        if (url.includes("/open/auth/token")) {
          return { statusCode: 200, body: JSON.stringify({ data: { token: "t" } }) };
        }
        if (method === "GET" && url.includes("/open/envs")) {
          return { statusCode: 200, body: JSON.stringify({ data: envs }) };
        }
        if (method === "POST" && url.endsWith("/open/envs")) {
          return { statusCode: 200, body: JSON.stringify({ data: [{ id: 99 }] }) };
        }
        return { statusCode: 200, body: "{}" };
      },
    },
    $done: () => doneResolve(),
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  return donePromise.then(() => ({ calls, notes, store }));
}

const baseStore = () => ({
  jd_ql_url: "http://panel.example:5700",
  jd_client_id: "cid",
  jd_client_secret: "csecret",
});
const jdHeaders = {
  "User-Agent": "jdapp;iPhone;13.0.0;17.0;network/wifi;",
  Cookie: "pt_key=AAJtestkey123456; pt_pin=jd_test_user;",
};

(async () => {
  // 1. 面板无记录 -> 新建并启用
  let r = await runScenario({ headers: jdHeaders, store: baseStore(), envs: [] });
  assert(r.calls.some((c) => c.method === "POST" && c.url.endsWith("/open/envs")), "应新建 JD_COOKIE");
  assert(r.calls.some((c) => c.url.endsWith("/open/envs/enable")), "应启用新建记录");
  const post = r.calls.find((c) => c.method === "POST");
  assert(post.body.includes("pt_key=AAJtestkey123456;pt_pin=jd_test_user;"), "值格式应为 pt_key/pt_pin");
  assert(r.notes.some((n) => n.includes("已更新")), "应通知已更新");
  console.log("pass: 新建");

  // 2. 面板已有同账号 -> 更新第一条，不新建
  r = await runScenario({
    headers: jdHeaders,
    store: baseStore(),
    envs: [{ id: 7, name: "JD_COOKIE", value: "pt_key=old;pt_pin=jd_test_user;", remarks: "jd_test_user" }],
  });
  assert(r.calls.some((c) => c.method === "PUT" && c.url.endsWith("/open/envs")), "应更新已有记录");
  assert(!r.calls.some((c) => c.method === "POST"), "不应新建");
  console.log("pass: 更新");

  // 3. pt_key 未变化且在冷却内 -> 不发任何请求
  const store3 = baseStore();
  store3["jd_qx_last_jd_test_user"] = JSON.stringify({ ptKey: "AAJtestkey123456", time: Date.now() });
  r = await runScenario({ headers: jdHeaders, store: store3, envs: [] });
  assert.strictEqual(r.calls.length, 0, "未变化不应上传");
  assert(r.notes.some((n) => n.includes("未变化")), "应通知未变化");
  console.log("pass: 去重");

  // 4. 非京东 App 请求（微信小程序 UA）-> 完全忽略
  r = await runScenario({
    headers: { "User-Agent": "Mozilla/5.0 MicroMessenger/8.0", Cookie: jdHeaders.Cookie },
    store: baseStore(),
    envs: [],
  });
  assert.strictEqual(r.calls.length, 0, "小程序请求不应上传");
  assert.strictEqual(r.notes.length, 0, "小程序请求不应通知");
  console.log("pass: 忽略非京东App");

  // 5. 未配置 -> 只提醒，不发请求
  r = await runScenario({ headers: jdHeaders, store: {}, envs: [] });
  assert.strictEqual(r.calls.length, 0, "未配置不应发请求");
  assert(r.notes.some((n) => n.includes("未配置")), "应提醒未配置");
  console.log("pass: 未配置提醒");

  console.log("全部通过");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
