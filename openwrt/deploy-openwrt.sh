#!/bin/sh
# Deploy VidaaStream to OpenWrt router (dedicated uhttpd instance on port 8088)
# Usage: ./deploy-openwrt.sh [ROUTER_IP] [PORT]

set -e

ROUTER_IP="${1:-192.168.1.1}"
PORT="${2:-8088}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "==> Empacotando arquivos do VidaaStream..."
TMP_TAR="/tmp/vidaa-xtream-deploy.tar.gz"
tar -czf "$TMP_TAR" -C "$PROJECT_DIR" www openwrt/cgi-bin

echo "==> Enviando para root@${ROUTER_IP}..."
scp -O "$TMP_TAR" "root@${ROUTER_IP}:/tmp/vidaa-xtream-deploy.tar.gz"

echo "==> Instalando em /www-xtream e configurando uhttpd na porta ${PORT}..."
ssh "root@${ROUTER_IP}" sh -s "$PORT" << 'EOF'
PORT="$1"
set -e
mkdir -p /www-xtream/cgi-bin
tar -xzf /tmp/vidaa-xtream-deploy.tar.gz -C /tmp
cp -r /tmp/www/* /www-xtream/
cp -r /tmp/openwrt/cgi-bin/* /www-xtream/cgi-bin/
chmod 755 /www-xtream/cgi-bin/config /www-xtream/cgi-bin/proxy /www-xtream/cgi-bin/state /www-xtream/cgi-bin/twitch
rm -rf /tmp/vidaa-xtream-deploy.tar.gz /tmp/www /tmp/openwrt

# Configure dedicated uhttpd instance 'xtream' without touching LuCI (main)
uci set uhttpd.xtream=uhttpd
uci set uhttpd.xtream.listen_http="0.0.0.0:${PORT}"
uci set uhttpd.xtream.home="/www-xtream"
uci set uhttpd.xtream.cgi_prefix="/cgi-bin"
uci set uhttpd.xtream.index_page="index.html"
uci set uhttpd.xtream.script_timeout="30"
uci set uhttpd.xtream.network_timeout="30"
uci set uhttpd.xtream.max_requests="20"
uci commit uhttpd
/etc/init.d/uhttpd restart

echo "==> Espaço restante em /overlay:"
df -h /overlay
EOF

rm -f "$TMP_TAR"
echo ""
echo "Deploy concluído!"
echo "  App TV:         http://${ROUTER_IP}:${PORT}/"
echo "  Painel Setup:   http://${ROUTER_IP}:${PORT}/setup.html"
