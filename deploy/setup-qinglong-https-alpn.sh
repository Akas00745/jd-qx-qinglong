#!/usr/bin/env bash
# 青龙 HTTPS 安全化 v2：TLS-ALPN-01 验证（走 443，绕开 80 被拦）。
# sslip.io 免费域名 + acme.sh 签 Let's Encrypt 证书，nginx 只放行 /open/ 接口。
# 前置：青龙在本机 5700，nginx 已装，云防火墙放行 443，443 当前空闲。
set -euo pipefail

IP=""
for url in \
  "https://api.ip.sb/ip" \
  "https://ifconfig.me/ip" \
  "https://checkip.amazonaws.com" \
  "http://members.3322.org/dyndns/getip" \
  "http://metadata.tencentyun.com/latest/meta-data/public-ipv4"; do
  candidate="$(curl -4 -s --max-time 5 "$url" | tr -d '[:space:]' || true)"
  if [[ "$candidate" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    IP="$candidate"
    echo "公网 IP 获取成功（来源: $url）"
    break
  fi
done
if [ -z "$IP" ]; then
  echo "错误：所有来源都取不到公网 IP，已停止。" >&2
  exit 1
fi

DOMAIN="$(echo "$IP" | tr '.' '-').sslip.io"
echo "域名: $DOMAIN"

# 安装 acme.sh（多源带超时，Gitee 优先）
if [ ! -x /root/.acme.sh/acme.sh ] && ! sudo test -x /root/.acme.sh/acme.sh; then
  ok=""
  for src in \
    "https://gitee.com/neilpang/acme.sh/raw/master/acme.sh" \
    "https://cdn.jsdelivr.net/gh/acmesh-official/acme.sh@master/acme.sh" \
    "https://get.acme.sh"; do
    if curl -fsSL --max-time 30 "$src" -o /tmp/acme.sh && [ -s /tmp/acme.sh ]; then
      echo "acme.sh 下载成功（来源: $src）"
      ok=1
      break
    fi
  done
  if [ -z "$ok" ]; then
    echo "错误：acme.sh 三个来源都下载失败，已停止。" >&2
    exit 1
  fi
  sudo -i bash -c "cd /tmp && bash ./acme.sh --install --home /root/.acme.sh"
fi
sudo env -u SUDO_USER -u SUDO_UID -u SUDO_GID HOME=/root /root/.acme.sh/acme.sh --set-default-ca --server letsencrypt --home /root/.acme.sh

# TLS-ALPN 验证需要独占 443；续期时 nginx 已占 443，用 pre/post hook 停启
sudo env -u SUDO_USER -u SUDO_UID -u SUDO_GID HOME=/root /root/.acme.sh/acme.sh --issue -d "$DOMAIN" --alpn --tlsport 443 --keylength ec-256 \
  --home /root/.acme.sh \
  --pre-hook "systemctl stop nginx" \
  --post-hook "systemctl start nginx"

sudo mkdir -p /etc/nginx/ssl
sudo env -u SUDO_USER -u SUDO_UID -u SUDO_GID HOME=/root /root/.acme.sh/acme.sh --install-cert -d "$DOMAIN" --ecc \
  --home /root/.acme.sh \
  --key-file /etc/nginx/ssl/qinglong.key \
  --fullchain-file /etc/nginx/ssl/qinglong.crt \
  --reloadcmd "systemctl reload nginx"

sudo tee /etc/nginx/sites-available/qinglong-open >/dev/null <<EOF
server {
    listen 443 ssl;
    server_name $DOMAIN;

    ssl_certificate /etc/nginx/ssl/qinglong.crt;
    ssl_certificate_key /etc/nginx/ssl/qinglong.key;
    ssl_protocols TLSv1.2 TLSv1.3;

    location /open/ {
        proxy_pass http://127.0.0.1:5700;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location / {
        return 403;
    }
}

server {
    listen 80;
    server_name $DOMAIN;
    return 403;
}
EOF

sudo ln -sf /etc/nginx/sites-available/qinglong-open /etc/nginx/sites-enabled/qinglong-open
sudo nginx -t
sudo systemctl reload nginx

echo "--- 验证 ---"
echo "根路径（应为 403）:"
curl -sI "https://$DOMAIN/" | head -3
echo "接口路径（没带密钥，返回 JSON 报错即通）:"
curl -s "https://$DOMAIN/open/auth/token" | head -c 200
echo
echo "BoxJs 青龙地址填: https://$DOMAIN"
