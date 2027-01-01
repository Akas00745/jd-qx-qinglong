#!/usr/bin/env bash
# 青龙 HTTPS 安全化 v3：Tailscale Funnel 隧道（80/443 入站被重置时的备选）。
# nginx 本机 8081 只放行 /open/，Funnel 把它以 https://<机器>.<tailnet>.ts.net 暴露。
# 前置：青龙在本机 5700，nginx 已装。首次运行会打印 Tailscale 登录链接，需浏览器打开授权。
set -euo pipefail

# 1) nginx 本机接口站：只放行 /open/
sudo tee /etc/nginx/sites-available/qinglong-funnel >/dev/null <<'EOF'
server {
    listen 127.0.0.1:8081;
    server_name _;

    location /open/ {
        proxy_pass http://127.0.0.1:5700;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    location / {
        return 403;
    }
}
EOF
sudo ln -sf /etc/nginx/sites-available/qinglong-funnel /etc/nginx/sites-enabled/qinglong-funnel
sudo nginx -t
sudo systemctl reload nginx
echo "nginx 本机接口站就绪（127.0.0.1:8081，只放行 /open/）"

# 2) 安装 Tailscale
if ! command -v tailscale >/dev/null 2>&1; then
  CODENAME="$(. /etc/os-release && echo "$UBUNTU_CODENAME")"
  sudo mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL --max-time 30 "https://mirrors.ustc.edu.cn/tailscale/ubuntu/$CODENAME.noarmor.gpg" -o /tmp/tailscale.gpg     || curl -fsSL --max-time 30 "https://pkgs.tailscale.com/stable/ubuntu/$CODENAME.noarmor.gpg" -o /tmp/tailscale.gpg
  sudo cp /tmp/tailscale.gpg /usr/share/keyrings/tailscale-archive-keyring.gpg
  echo "deb [signed-by=/usr/share/keyrings/tailscale-archive-keyring.gpg] https://mirrors.ustc.edu.cn/tailscale/ubuntu $CODENAME main" \
    | sudo tee /etc/apt/sources.list.d/tailscale.list >/dev/null
  sudo apt-get update && sudo apt-get install -y tailscale
fi
sudo systemctl enable --now tailscaled

# 3) 登录（已登录则跳过）；未登录会打印授权链接，浏览器打开确认后继续
if ! sudo tailscale status >/dev/null 2>&1; then
  echo "请打开下面打印的链接完成 Tailscale 登录授权..."
  sudo tailscale up --hostname=qinglong
fi
sudo tailscale status

# 4) 开 Funnel：公网 HTTPS -> 本机 8081
# 首次可能打印启用 Funnel 的链接，打开确认后再重跑本脚本。
sudo tailscale funnel --bg --https=443 http://127.0.0.1:8081
sudo tailscale funnel status

echo "--- 验证（本机经 Funnel 域名）---"
DOMAIN="$(sudo tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
echo "根路径（应为 403）:"
curl -sI "https://$DOMAIN/" | head -3
echo "接口路径（没带密钥，返回 JSON 报错即通）:"
curl -s "https://$DOMAIN/open/auth/token" | head -c 200
echo
echo "BoxJs 青龙地址填: https://$DOMAIN"
