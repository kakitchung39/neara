# Neara v2 一体化服务端部署指南

本目录提供单机一体化 Docker Compose 编排，同时启动：
1. `airhand`：QUIC/UDP `4433` 中继与打洞信令服务；
2. `neara-account`：TCP `8443` 账号与设备在线心跳/互信管理 API（SQLite，含 `/health` 健康检查）；
3. `neara-web`：TCP `8080` Web 控制台（浏览器免装客户端直连同一 `4433` 中继）。

## 1. 一键启动

```bash
cd deploy/neara-server
cp .env.example .env
# 建议调大宿主机 UDP 缓冲区上限，提升高码率传输稳定性
sudo sysctl -w net.core.rmem_max=8388608 net.core.wmem_max=8388608
docker compose up -d --build
```

查看中继证书指纹（可填入客户端「设置 → 服务器」或 `.env` 中的 `AIRHAND_SERVER_FP`）：

```bash
docker compose logs airhand | grep -i fingerprint
```

检查账号服务健康状态：

```bash
curl -s http://127.0.0.1:8443/health
```

## 2. 防火墙与云安全组放行清单

| 端口 | 协议 | 用途 | 必须放行 |
| --- | --- | --- | --- |
| `4433` | **UDP** | QUIC 中继与 P2P 打洞信令 | 是 |
| `8443` | **TCP** | 账号登录、设备心跳与公钥互信 API | 是 |
| `8080` | **TCP** | Web 控制台（HTTP/HTTPS） | 按需 |

UFW 示例：

```bash
sudo ufw allow 4433/udp
sudo ufw allow 8443/tcp
sudo ufw allow 8080/tcp
```
