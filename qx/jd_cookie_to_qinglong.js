// 京东 Cookie 同步到青龙（Quantumult X / Surge / Loon）
//
// 只做一件事：从京东 App 发往 api.m.jd.com 的请求里取 pt_key / pt_pin，
// 写进自己青龙面板的 JD_COOKIE 环境变量。
// 不采集设备指纹、位置等额外参数，不向青龙以外的任何地址发请求。
//
// 配置（二选一，都只存在手机本地，不要写进仓库）：
// 1. BoxJs 键：jd_ql_url / jd_client_id / jd_client_secret
// 2. 规则参数：#ql_url=http://面板地址:5700&client_id=xxx&client_secret=xxx

(function () {
  "use strict";

  var COOLDOWN_MS = 6 * 60 * 60 * 1000; // 同一 pt_key 6 小时内不重复上传
  var NOTIFY_GAP_MS = 10 * 60 * 1000; // 未变化/失败通知最多 10 分钟一次
  var LOCK_MS = 20 * 1000; // 并发锁，避免京东一串请求同时上传

  function storeRead(key) {
    try {
      if (typeof $prefs !== "undefined") return $prefs.valueForKey(key);
      if (typeof $persistentStore !== "undefined") return $persistentStore.read(key);
    } catch (e) {}
    return null;
  }

  function storeWrite(key, value) {
    try {
      if (typeof $prefs !== "undefined") return $prefs.setValueForKey(value, key);
      if (typeof $persistentStore !== "undefined") return $persistentStore.write(value, key);
    } catch (e) {}
    return false;
  }

  function notify(title, body) {
    try {
      if (typeof $notification !== "undefined" && $notification.post) {
        $notification.post(title, "", body);
      } else if (typeof $notify !== "undefined") {
        $notify(title, "", body);
      }
    } catch (e) {}
    console.log("[京东CK] " + title + " " + body);
  }

  function readConfig() {
    var cfg = { url: "", clientId: "", clientSecret: "" };

    if (typeof $argument !== "undefined" && $argument) {
      var argStr = typeof $argument === "string" ? $argument : JSON.stringify($argument);
      var pick = function (name) {
        var m = argStr.match(new RegExp(name + "=([^&\"']+)"));
        if (!m) return "";
        try {
          return decodeURIComponent(m[1]).trim();
        } catch (e) {
          return m[1].trim();
        }
      };
      cfg.url = pick("ql_url");
      cfg.clientId = pick("client_id");
      cfg.clientSecret = pick("client_secret");
    }

    var fromStore = function (key) {
      var v = storeRead(key);
      return v ? String(v).trim() : "";
    };
    if (!cfg.url) cfg.url = fromStore("jd_ql_url");
    if (!cfg.clientId) cfg.clientId = fromStore("jd_client_id");
    if (!cfg.clientSecret) cfg.clientSecret = fromStore("jd_client_secret");

    cfg.url = cfg.url.replace(/\/+$/, "");
    return cfg;
  }

  function headerGet(headers, name) {
    var lower = name.toLowerCase();
    for (var k in headers) {
      if (k.toLowerCase() === lower) return headers[k];
    }
    return "";
  }

  function extractCookie(headers) {
    var ua = headerGet(headers, "User-Agent");
    // 只认京东 App 的请求。微信小程序/H5 的 pt_key 不是 App 登录态，
    // 上传会覆盖面板里有效的 Cookie。
    if (ua.indexOf("jdapp;") !== 0) return null;

    var cookie = headerGet(headers, "Cookie");
    var keyMatch = cookie.match(/(?:^|;\s*)pt_key=([^;\s]+)/);
    var pinMatch = cookie.match(/(?:^|;\s*)pt_pin=([^;\s]+)/);
    if (!keyMatch || !pinMatch) return null;

    var ptKey = keyMatch[1].replace(/[,;]+$/, "");
    var ptPin = pinMatch[1].replace(/[,;]+$/, "");
    if (ptKey.length < 10 || ptKey === "app_open" || !ptPin) return null;

    var pinDecoded = ptPin;
    try {
      pinDecoded = decodeURIComponent(ptPin);
    } catch (e) {}

    return { ptKey: ptKey, ptPin: ptPin, pinDecoded: pinDecoded };
  }

  function maskPin(pin) {
    if (pin.length <= 4) return pin;
    return pin.slice(0, 2) + "***" + pin.slice(-2);
  }

  function httpReq(method, url, headers, body) {
    return new Promise(function (resolve, reject) {
      if (typeof $task !== "undefined") {
        $task
          .fetch({ url: url, method: method, headers: headers, body: body || "" })
          .then(function (resp) {
            resolve({ status: resp.statusCode, body: resp.body });
          })
          .catch(reject);
      } else if (typeof $httpClient !== "undefined") {
        var fn = $httpClient[method.toLowerCase()];
        if (!fn) {
          reject(new Error("当前客户端不支持 " + method + " 请求"));
          return;
        }
        fn.call($httpClient, { url: url, headers: headers, body: body || "" }, function (err, resp, data) {
          if (err) reject(err);
          else resolve({ status: resp.status, body: data });
        });
      } else {
        reject(new Error("不支持的运行环境"));
      }
    });
  }

  function parseJson(text) {
    try {
      return JSON.parse(text || "{}");
    } catch (e) {
      return {};
    }
  }

  function throttledNotify(storeKey, title, body) {
    var now = Date.now();
    var last = Number(storeRead(storeKey) || 0);
    if (now - last < NOTIFY_GAP_MS) return;
    storeWrite(storeKey, String(now));
    notify(title, body);
  }

  async function main() {
    var headers = (typeof $request !== "undefined" && $request.headers) || {};
    var ck = extractCookie(headers);
    if (!ck) return;

    var cfg = readConfig();
    if (!/^https?:\/\//.test(cfg.url) || !cfg.clientId || !cfg.clientSecret) {
      throttledNotify(
        "jd_qx_cfg_notify",
        "京东 CK 未配置",
        "请在 BoxJs 填 jd_ql_url / jd_client_id / jd_client_secret"
      );
      return;
    }

    var now = Date.now();
    var stateKey = "jd_qx_last_" + ck.pinDecoded;
    var state = parseJson(storeRead(stateKey));
    var force = String(storeRead("jd_qx_force") || "") === "1";
    if (force) storeWrite("jd_qx_force", "0");
    if (!force && state.ptKey === ck.ptKey && now - (state.time || 0) < COOLDOWN_MS) {
      throttledNotify(
        "jd_qx_same_notify_" + ck.pinDecoded,
        "京东 CK 未变化",
        "账号 " + maskPin(ck.pinDecoded) + "，pt_key 与上次相同，未重复上传"
      );
      return;
    }

    var lockKey = "jd_qx_lock_" + ck.pinDecoded;
    if (now - Number(storeRead(lockKey) || 0) < LOCK_MS) return;
    storeWrite(lockKey, String(now));

    try {
      var tokenResp = await httpReq(
        "GET",
        cfg.url +
          "/open/auth/token?client_id=" +
          encodeURIComponent(cfg.clientId) +
          "&client_secret=" +
          encodeURIComponent(cfg.clientSecret),
        {},
        ""
      );
      var tokenJson = parseJson(tokenResp.body);
      var token = (tokenJson.data || {}).token;
      if (!token) {
        throw new Error(
          "获取青龙 token 失败（HTTP " + tokenResp.status +
          (tokenJson.message ? "：" + tokenJson.message : "") +
          "），检查青龙地址、client_id/client_secret 和环境变量权限"
        );
      }

      var auth = { "Content-Type": "application/json", Authorization: "Bearer " + token };
      var value = "pt_key=" + ck.ptKey + ";pt_pin=" + ck.ptPin + ";";

      var listResp = await httpReq("GET", cfg.url + "/open/envs?searchValue=JD_COOKIE", auth, "");
      var list = (parseJson(listResp.body).data || []).filter(function (e) {
        return e.name === "JD_COOKIE";
      });
      var mine = list.filter(function (e) {
        var remarks = e.remarks || "";
        var remarksDecoded = remarks;
        try {
          remarksDecoded = decodeURIComponent(remarks);
        } catch (e2) {}
        return (
          remarks === ck.ptPin ||
          remarksDecoded === ck.pinDecoded ||
          (e.value || "").indexOf("pt_pin=" + ck.ptPin + ";") !== -1
        );
      });

      var envId = null;
      if (mine.length) {
        envId = mine[0].id;
        var putResp = await httpReq(
          "PUT",
          cfg.url + "/open/envs",
          auth,
          JSON.stringify({ id: envId, name: "JD_COOKIE", value: value, remarks: ck.pinDecoded })
        );
        if (putResp.status < 200 || putResp.status >= 300) {
          throw new Error("更新 JD_COOKIE 失败，青龙返回 " + putResp.status);
        }
      } else {
        var postResp = await httpReq(
          "POST",
          cfg.url + "/open/envs",
          auth,
          JSON.stringify([{ name: "JD_COOKIE", value: value, remarks: ck.pinDecoded }])
        );
        if (postResp.status < 200 || postResp.status >= 300) {
          throw new Error("新建 JD_COOKIE 失败，青龙返回 " + postResp.status);
        }
        var created = parseJson(postResp.body).data;
        if (Array.isArray(created) && created[0] && created[0].id) envId = created[0].id;
      }

      if (envId !== null && envId !== undefined) {
        try {
          await httpReq("PUT", cfg.url + "/open/envs/enable", auth, JSON.stringify([envId]));
        } catch (e) {}
      }

      storeWrite(stateKey, JSON.stringify({ ptKey: ck.ptKey, time: Date.now() }));
      notify(
        "京东 CK 已更新",
        "账号 " + maskPin(ck.pinDecoded) + " 已同步到青龙 JD_COOKIE" +
          (mine.length > 1 ? "（面板里有 " + mine.length + " 条同账号记录，只更新了第一条）" : "")
      );
    } catch (err) {
      throttledNotify(
        "jd_qx_fail_notify_" + ck.pinDecoded,
        "京东 CK 上传失败",
        "账号 " + maskPin(ck.pinDecoded) + "：" + String((err && err.message) || err)
      );
    } finally {
      storeWrite(lockKey, "0");
    }
  }

  main()
    .catch(function () {})
    .finally(function () {
      if (typeof $done !== "undefined") $done({});
    });
})();
