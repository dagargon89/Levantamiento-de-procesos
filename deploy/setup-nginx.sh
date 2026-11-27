#!/usr/bin/env bash
# Publica procesos.participajuarez.org (nginx + HTTPS) hacia el contenedor en 127.0.0.1:3010.
# Ejecutar UNA sola vez en el VPS, como root, cuando el proyecto Docker ya esté corriendo:
#   bash setup-nginx.sh
set -euo pipefail

DOMAIN=procesos.participajuarez.org
PORT=3010

if [ "$(id -u)" -ne 0 ]; then echo "Ejecuta como root." >&2; exit 1; fi
command -v nginx >/dev/null || { echo "nginx no está instalado." >&2; exit 1; }
curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null \
  || { echo "La app no responde en 127.0.0.1:${PORT}. Despliega primero el proyecto Docker." >&2; exit 1; }

if [ -d /etc/nginx/sites-available ]; then
  CONF="/etc/nginx/sites-available/${DOMAIN}.conf"; LINK="/etc/nginx/sites-enabled/${DOMAIN}.conf"
else
  CONF="/etc/nginx/conf.d/${DOMAIN}.conf"; LINK=""
fi

if [ -e "$CONF" ]; then
  echo "Ya existe $CONF; se conserva tal cual."
else
  cat > "$CONF" <<CONFIG
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        # Generar pasos con IA puede tardar más de un minuto.
        proxy_read_timeout 180s;
    }
}
CONFIG
  [ -n "$LINK" ] && ln -sf "$CONF" "$LINK"
fi

nginx -t
systemctl reload nginx

command -v certbot >/dev/null \
  || { echo "Falta certbot: apt install -y certbot python3-certbot-nginx" >&2; exit 1; }
certbot --nginx -d "$DOMAIN" --redirect

echo "Listo: https://${DOMAIN}"
