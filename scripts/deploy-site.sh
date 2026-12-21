#!/usr/bin/env bash
set -euo pipefail

# 悟鸣文件保险箱 官网部署脚本（独立目录 + 独立应用端口 8796 + 80/443 HTTPS 反代 + 接入 admin.wumingai.xyz）
# 用法：
#   DEPLOY_HOST=root@43.156.59.156 ./scripts/deploy-site.sh                # 同步静态官网到服务器
#   DEPLOY_HOST=root@43.156.59.156 ./scripts/deploy-site.sh --sync-nginx   # 同步静态官网并更新 Nginx 配置
#   ./scripts/deploy-site.sh --dry-run                                     # 仅在本地校验，不上传

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

REMOTE_HOST="${DEPLOY_HOST:-}"
SSH_KEY="${DEPLOY_SSH_KEY:-$HOME/.ssh/id_ed25519}"
REMOTE_DIR="${DEPLOY_DIR:-/var/www/wvault}"
SITE_DOMAIN="${SITE_DOMAIN:-vault.wumingai.xyz}"
SITE_PORT="${SITE_PORT:-8796}"
NGINX_CONF_PATH="${NGINX_CONF_PATH:-/etc/nginx/conf.d/wuming-vault.conf}"
WEBSITE_DIR="${DEPLOY_WEBSITE_DIR:-$ROOT_DIR/website}"
SSH_OPTS=(-i "$SSH_KEY" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=30 -o StrictHostKeyChecking=accept-new)

DRY_RUN=0
SYNC_NGINX=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --sync-nginx) SYNC_NGINX=1 ;;
    *) echo "Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

if [[ "$DRY_RUN" -eq 0 && -z "${REMOTE_HOST//[[:space:]]/}" ]]; then
  echo "ERROR: 缺少必填环境变量 DEPLOY_HOST（例如 DEPLOY_HOST=root@43.156.59.156）" >&2
  exit 1
fi

for f in index.html styles.css docs.css app.js releases.json icon.png docs/index.html releases/index.html robots.txt sitemap.xml llms.txt; do
  if [[ ! -f "$WEBSITE_DIR/$f" ]]; then
    echo "ERROR: Missing required website file: $WEBSITE_DIR/$f" >&2
    exit 1
  fi
done

python3 -c "import json; json.load(open('$WEBSITE_DIR/releases.json'))"
python3 "$ROOT_DIR/scripts/sync-site-version.py" "$WEBSITE_DIR"
echo "==> Validated website files & releases.json in $WEBSITE_DIR"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "==> Dry run complete."
  exit 0
fi

echo "==> Syncing static website to ${REMOTE_HOST}:${REMOTE_DIR} ..."
ssh "${SSH_OPTS[@]}" "$REMOTE_HOST" "mkdir -p '$REMOTE_DIR'"
rsync -avz --delete --chmod=Du=rwx,Dg=rx,Do=rx,Fu=rw,Fg=r,Fo=r \
  -e "ssh -i $SSH_KEY -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=30 -o StrictHostKeyChecking=accept-new" \
  "$WEBSITE_DIR/" "${REMOTE_HOST}:${REMOTE_DIR}/"

if [[ "$SYNC_NGINX" -eq 1 ]]; then
  HAS_CERT="$(ssh "${SSH_OPTS[@]}" "$REMOTE_HOST" "test -f /etc/letsencrypt/live/${SITE_DOMAIN}/fullchain.pem && echo 1 || echo 0")"
  echo "==> Syncing Nginx config (${SITE_DOMAIN}, backend port ${SITE_PORT}, ssl=${HAS_CERT}) ..."
  ssh "${SSH_OPTS[@]}" "$REMOTE_HOST" "cat > '${NGINX_CONF_PATH}.new' <<'EOF'
map \$remote_addr \$wv_client_ip {
    127.0.0.1 \$http_x_real_ip;
    ::1       \$http_x_real_ip;
    default   \$remote_addr;
}

map \"\$remote_addr:\$http_x_forwarded_proto\" \$wv_forwarded_proto {
    \"~^(127\.0\.0\.1|::1):(.+)\$\" \$2;
    default                      \$scheme;
}

upstream wuming_vault_stats {
    server 127.0.0.1:18800;
    keepalive 8;
}

server {
    listen ${SITE_PORT};
    listen [::]:${SITE_PORT};
    server_name ${SITE_DOMAIN} _;

    absolute_redirect off;
    port_in_redirect off;

    root ${REMOTE_DIR};
    index index.html;

    add_header Accept-CH \"Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness\" always;

    location = /index.html {
        add_header Cache-Control \"no-cache\";
        add_header Accept-CH \"Sec-CH-UA-Platform-Version, Sec-CH-UA-Arch, Sec-CH-UA-Bitness\" always;
    }

    location = /releases.json {
        add_header Cache-Control \"no-cache\";
    }

    location ~ ^/d/v([^/]+)/([^/]+)\$ {
        proxy_pass http://wuming_vault_stats;
        proxy_http_version 1.1;
        proxy_set_header Connection \"\";
        proxy_set_header Host \$host;
        proxy_set_header X-Site-Id \"vault\";
        proxy_set_header X-Real-IP \$wv_client_ip;
        proxy_set_header X-Forwarded-Proto \$wv_forwarded_proto;
        proxy_connect_timeout 2s;
        proxy_read_timeout 5s;
        proxy_intercept_errors on;
        error_page 500 502 503 504 = @wv_direct_download;
    }

    location @wv_direct_download {
        rewrite ^/d/v[^/]+/([^/]+)\$ https://mingmingruyue-hz.oss-cn-hangzhou.aliyuncs.com/2025/\$1 redirect;
        return 302 /;
    }

    location /api/ {
        proxy_pass http://wuming_vault_stats;
        proxy_http_version 1.1;
        proxy_set_header Connection \"\";
        proxy_set_header Host \$host;
        proxy_set_header X-Site-Id \"vault\";
        proxy_set_header X-Real-IP \$wv_client_ip;
        proxy_set_header X-Forwarded-Proto \$wv_forwarded_proto;
        client_max_body_size 64k;
    }

    location = /admin {
        return 301 /admin/;
    }

    location = /admin/ {
        proxy_pass http://wuming_vault_stats;
        proxy_http_version 1.1;
        proxy_set_header Connection \"\";
        proxy_set_header Host \$host;
        proxy_set_header X-Site-Id \"vault\";
        proxy_set_header X-Real-IP \$wv_client_ip;
        proxy_set_header X-Forwarded-Proto \$wv_forwarded_proto;
        add_header X-Robots-Tag \"noindex, nofollow\" always;
    }

    location ~ ^/(robots\.txt|sitemap\.xml|llms\.txt)\$ {
        charset utf-8;
        try_files \$uri =404;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}

server {
    listen 80;
    listen [::]:80;
    server_name ${SITE_DOMAIN};

    include /etc/nginx/snippets/acme-challenge.conf;

    location / {
$(if [[ "$HAS_CERT" == "1" ]]; then
  echo "        return 301 https://\$host\$request_uri;"
else
  echo "        proxy_pass http://127.0.0.1:${SITE_PORT};"
  echo "        proxy_http_version 1.1;"
  echo "        proxy_set_header Host \$host;"
  echo "        proxy_set_header X-Real-IP \$remote_addr;"
  echo "        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;"
  echo "        proxy_set_header X-Forwarded-Proto \$scheme;"
  echo "        proxy_buffering off;"
  echo "        proxy_read_timeout 300s;"
fi)
    }
}
EOF"

  if [[ "$HAS_CERT" == "1" ]]; then
    ssh "${SSH_OPTS[@]}" "$REMOTE_HOST" "cat >> '${NGINX_CONF_PATH}.new' <<'EOF'

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name ${SITE_DOMAIN};

    ssl_certificate /etc/letsencrypt/live/${SITE_DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${SITE_DOMAIN}/privkey.pem;
    include /etc/nginx/snippets/ssl-common.conf;

    location / {
        proxy_pass http://127.0.0.1:${SITE_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
EOF"
  fi

  ssh "${SSH_OPTS[@]}" "$REMOTE_HOST" "
    if [[ -f '${NGINX_CONF_PATH}' ]]; then cp -f '${NGINX_CONF_PATH}' '${NGINX_CONF_PATH}.bak'; fi
    mv -f '${NGINX_CONF_PATH}.new' '${NGINX_CONF_PATH}'
    if ! nginx -t; then
      if [[ -f '${NGINX_CONF_PATH}.bak' ]]; then mv -f '${NGINX_CONF_PATH}.bak' '${NGINX_CONF_PATH}'; fi
      exit 1
    fi
    systemctl reload nginx
  "
fi

echo "==> Done."
