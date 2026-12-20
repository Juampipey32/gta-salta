#!/bin/bash
# Publica el servidor del juego (127.0.0.1:8211) por https con nginx. Correr una vez, como root:
#   bash setup-nginx.sh [dominio]
# Solo agrega un sitio nuevo: no toca los que ya están.
set -euo pipefail
DOM=${1:-srv1916091.hstgr.cloud}
SITE=/etc/nginx/sites-available/gta-salta
LINK=/etc/nginx/sites-enabled/gta-salta

[ "$(id -u)" = 0 ] || { echo "Hay que correrlo como root"; exit 1; }
[[ "$DOM" =~ ^[a-z0-9.-]+$ ]] || { echo "Dominio inválido"; exit 1; }
if [ -e "$SITE" ] || [ -e "$LINK" ]; then echo "El sitio gta-salta ya existe: no cambio nada"; exit 1; fi
if grep -RqsF "$DOM" /etc/nginx/sites-enabled/; then echo "$DOM ya lo usa otro sitio: no cambio nada"; exit 1; fi
nginx -t
curl -fsS http://127.0.0.1:8211/salud >/dev/null || { echo "El servidor del juego no responde"; exit 1; }

undo() { rm -f "$LINK" "$SITE"; nginx -t && systemctl reload nginx; echo "FALLÓ: saqué el sitio nuevo, el resto quedó igual"; }
trap undo ERR

cat > "$SITE" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOM;

    location / {
        proxy_pass http://127.0.0.1:8211;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_read_timeout 120s;
    }
}
EOF
ln -s "$SITE" "$LINK"
nginx -t
systemctl reload nginx
certbot --nginx -d "$DOM" --non-interactive --redirect
trap - ERR
echo "LISTO: https://$DOM/salud"
