#!/usr/bin/env bash
# 青龙 HTTPS 安全化：nginx 反代只放行 /open/ 接口，sslip.io 免费域名 + certbot 自动签证书。
# 前置：青龙在本机 5700，nginx 已装，云防火墙放行 80/443。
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
  echo "错误：所有来源都取不到公网 IP，已停止，没有改任何配置。" >&2
  exit 1
fi

DOMAIN="$(echo "$IP" | tr '.' '-').sslip.io"
echo "域名: $DOMAIN"

if ! command -v certbot >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y certbot python3-certbot-nginx
fi

sudo tee /etc/nginx/sites-available/qinglong-open >/dev/null <<EOF
server {
    listen 80;
    server_name $DOMAIN;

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
EOF

sudo ln -sf /etc/nginx/sites-available/qinglong-open /etc/nginx/sites-enabled/qinglong-open
sudo nginx -t
sudo systemctl reload nginx

sudo certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos \
  --register-unsafely-without-email --redirect

echo "--- 验证 ---"
echo "根路径（应为 403）:"
curl -sI "https://$DOMAIN/" | head -3
echo "接口路径（没带密钥，返回 JSON 报错即通）:"
curl -s "https://$DOMAIN/open/auth/token" | head -c 200
echo
echo "BoxJs 青龙地址填: https://$DOMAIN"
