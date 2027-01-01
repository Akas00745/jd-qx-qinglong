#!/usr/bin/env bash
set -euo pipefail
F=/etc/nginx/sites-enabled/dsh
OLD=$(sudo grep -oE '"[0-9a-f]{64}" off;' "$F" | head -1 | tr -d '" ' | sed 's/off;//')
[ -n "$OLD" ] || { echo "没找到 dsh_auth token，未改动"; exit 1; }
NEW=$(openssl rand -hex 32)
sudo mkdir -p /root/nginx-backups
BAK=/root/nginx-backups/dsh.bak-$(date +%Y%m%d%H%M%S)
sudo cp -a "$F" "$BAK"
sudo sed -i "s/$OLD/$NEW/g" "$F"
if sudo nginx -t; then
  sudo systemctl reload nginx
  echo "dsh_auth 已轮换，旧 cookie 已失效。下次打开 13080 用原账号密码登录一次即可，无需保存新值。"
else
  sudo cp -a "$BAK" "$F"
  echo "配置检查失败，已自动恢复备份，未重载"; exit 1
fi
