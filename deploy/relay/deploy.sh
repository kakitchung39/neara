#!/usr/bin/env bash
set -euo pipefail

# Neara v2 M0 云服务器中继一键部署脚本（UDP 4433）
# 用法：
#   sudo bash deploy.sh [你的服务器公网IP或域名]
# 示例：
#   sudo bash deploy.sh 1.2.3.4

SERVER_HOST="${1:-neara-relay}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/neara-v2-relay}"
AIRHAND_VERSION="${AIRHAND_VERSION:-0.4.4}"

echo "[1/4] 调大 Linux UDP 缓冲区上限（8 MiB，提升 QUIC 吞吐并持久化）..."
sudo sysctl -w net.core.rmem_max=8388608 net.core.wmem_max=8388608 >/dev/null
cat <<'EOF' | sudo tee /etc/sysctl.d/99-neara-v2-udp.conf >/dev/null
net.core.rmem_max=8388608
net.core.wmem_max=8388608
EOF

echo "[2/4] 准备部署目录: ${DEPLOY_DIR} ..."
sudo mkdir -p "${DEPLOY_DIR}/data"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sudo cp "${SCRIPT_DIR}/docker-compose.yml" "${DEPLOY_DIR}/docker-compose.yml"

cat <<EOF | sudo tee "${DEPLOY_DIR}/.env" >/dev/null
AIRHAND_VERSION=${AIRHAND_VERSION}
AIRHAND_CERT_NAMES=${SERVER_HOST},localhost
EOF

echo "[3/4] 拉取并启动 ghcr.io/sqlpxc/airhand-server:${AIRHAND_VERSION} (UDP 4433)..."
cd "${DEPLOY_DIR}"
sudo docker compose pull
sudo docker compose up -d

echo "[4/4] 等待容器生成 TLS 证书并提取 SHA-256 指纹..."
for i in $(seq 1 15); do
  FP_LINE="$(sudo docker compose logs airhand 2>&1 | grep -i "fingerprint" | tail -n 1 || true)"
  if [ -n "${FP_LINE}" ]; then
    echo ""
    echo "=========================================="
    echo "部署成功！请在云防火墙放行 UDP 4433 端口。"
    echo "中继地址: ${SERVER_HOST}:4433"
    echo "${FP_LINE}"
    echo "=========================================="
    exit 0
  fi
  sleep 1
done

echo "容器已启动，暂未匹配到 fingerprint 日志，请手动执行："
echo "  cd ${DEPLOY_DIR} && sudo docker compose logs airhand | grep -i fingerprint"
