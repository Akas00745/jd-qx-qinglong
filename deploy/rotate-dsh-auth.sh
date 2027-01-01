#!/usr/bin/env bash
set -euo pipefail
F=/etc/nginx/sites-enabled/dsh
[ -f "$F" ] || { echo "找不到 $F"; exit 1; }
sudo grep -q 'dsh_auth' "$F" || { echo "$F 里没有 dsh_auth，未改动"; exit 1; }
NEW=$(openssl rand -hex 24)
sudo cp -a "$F" "$F.bak-$(date +%Y%m%d%H%M%S)"
sudo perl -0777 -i -pe "s/(dsh_auth\\s*[=:]\\s*)\"?[A-Za-z0-9_\\-\\.]+\"?/\${1}\"$NEW\"/g" "$F"
if sudo nginx -t; then
  sudo systemctl reload nginx
  echo "dsh_auth 已轮换，新值（只显示这一次，存好别截图）：$NEW"
else
  echo "nginx 配置检查失败，已保留备份，未重载"; exit 1
fi
