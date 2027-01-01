#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu/qinglong
cp docker-compose.yml "docker-compose.yml.bak-$(date +%Y%m%d%H%M%S)"
grep -n '5700' docker-compose.yml || true
sed -i -E 's/"5700:5700"/"127.0.0.1:5700:5700"/; s/- 5700:5700/- 127.0.0.1:5700:5700/' docker-compose.yml
grep -n '5700' docker-compose.yml
docker compose up -d
sleep 5
docker ps --filter name=qinglong --format '{{.Names}} {{.Ports}}'
ss -tln | grep ':5700 ' || true
curl -s -o /dev/null -w 'local panel HTTP %{http_code}\n' http://127.0.0.1:5700/
curl -s -o /dev/null -w 'funnel root HTTP %{http_code}\n' https://qinglong.taildce1a4.ts.net/
