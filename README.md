# 京东 CK 同步到青龙

自己的小工具：手机打开京东 App 时，Quantumult X 抓取 `pt_key` / `pt_pin`，
自动写进自己青龙面板的 `JD_COOKIE` 环境变量，签到脚本不用再手动换 Cookie。

## 设计原则

- **东西拿在自己手里**：脚本在自己的仓库里，更新前自己看 diff，不订阅陌生人的远程脚本。
- **只取必需字段**：只提取 `pt_key` / `pt_pin`，不采集设备指纹、经纬度等额外参数。
- **只连自己的面板**：脚本只向配置里填的青龙地址发请求，没有第三方上报。
- **仓库里没有密钥**：青龙地址和应用密钥只存在手机 BoxJs 里，仓库公开也无妨。
  任何情况下不要把真实 Cookie、client_secret 提交进仓库。

## 配置步骤

1. 青龙面板 → 系统设置 → 应用设置 → 创建应用，名称 `JD-QX`，权限只勾「环境变量」。
2. Quantumult X → 配置 → 重写 → 规则资源，添加 `qx/jd_cookie_to_qinglong.conf` 的原始链接，
   类型选「规则资源」。
3. 配置 BoxJs：先在圈X 重写规则资源里添加 BoxJs 本体
   `https://raw.githubusercontent.com/chavyleung/scripts/master/box/rewrite/boxjs.rewrite.quanx.conf`，
   断开重连圈X 后 Safari 打开 boxjs.com，在「订阅」里添加本仓库的 BoxJs 订阅
   `https://raw.githubusercontent.com/Akas00745/jd-qx-qinglong/main/boxjs/jd-qx-qinglong.boxjs.json`，
   然后在「应用」里打开「京东 CK 同步青龙」，填三个字段：
   - 青龙地址（`jd_ql_url`）：如 `http://你的面板IP:5700`，结尾不要加 `/`
   - Client ID（`jd_client_id`）：第 1 步应用的 Client ID
   - Client Secret（`jd_client_secret`）：第 1 步应用的 Client Secret
4. 圈X 里开启「重写」和「MitM」，MitM 生成 CA 证书并安装，
   再到 iOS 设置 → 通用 → 关于本机 → 证书信任设置，打开 Quantumult X 证书信任。
5. 开启圈X 连接，打开京东 App 随便逛一下。收到「京东 CK 已更新」通知后，
   去青龙环境变量确认 `JD_COOKIE` 的更新时间和备注（备注是京东账号）。

## 行为说明

- 只处理京东 App（UA 以 `jdapp;` 开头）的请求，微信小程序/H5 的 Cookie 不会覆盖面板记录。
- 同一账号 `pt_key` 没变时 6 小时内不重复上传，通知最多 10 分钟一次。
- 面板里已有同账号记录时更新第一条并启用；没有时新建。不会删除任何记录。
- 通知里的账号名做了打码，方便截图排查。

## 安全提醒

- 青龙面板用公网 IP + HTTP 暴露时，面板登录和应用密钥都是明文传输。
  建议后续上 HTTPS 反向代理，并只放行 `/open/` 接口路径，或用防火墙限制来源。
- 仓库必须保持无密钥：提交前检查 diff，`.gitignore` 已忽略常见本地配置文件，
  但人工检查不能省。

## 本地测试

```bash
node tests/mock_test.js
```

用模拟的圈X 环境验证新建、更新、未变化去重、非京东 App 请求忽略四种情况，
不连接任何真实服务。
