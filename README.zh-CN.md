# Neara v2

[English](./README.md)

**Neara v2** 是一款开源、高帧率、低延迟的跨平台远程桌面客户端（macOS Apple Silicon + Windows x64），基于 MIT 协议的 [`sqlpxc/airhand`](https://github.com/sqlpxc/airhand)（Rust + Tauri + QUIC 每帧独立流 + WebCodecs）深度定制。

单应用同时内置被控端与控制端，提供双主题毛玻璃界面、物理局域网直连优先、精准色彩还原、单 6 位控制码弹窗授权、可选自建账号一键免密直连，以及干净克制的默认行为。

---

## 核心特性

- **60–120 FPS 高刷低延迟**：基于 QUIC 每帧独立流避免 TCP 队头阻塞；macOS（VideoToolbox）与 Windows（Media Foundation / DXGI）全链路 GPU 零拷贝硬编 + WebCodecs 硬件解码。
- **物理局域网优先与虚拟网卡过滤**：自动剔除代理/虚拟网卡（`198.18.0.0/15`、`100.64.0.0/10`、`utun`、`wintun`、`wg`、`tailscale` 等），同网段优先物理 LAN QUIC 直连（最高解锁至 300 Mbps），外网自动 P2P 打洞或走自建 UDP 4433 中继。
- **色彩准确 & 非全屏高清**：全链路对齐 `1-13-1`（`BT.709` + `sRGB / iec61966-2-1`）并修复 Windows ACM/HDR 偏灰发暗问题；非全屏窗口模式保持高分原流输出并以高质量滤波精确映射到设备像素，告别窗口发糊。
- **单 6 位连接码 + 弹窗确认**：陌生设备连接无需交换两套密码，只需分享 1 个 6 位控制码，被控端自动弹出置顶确认窗（拒绝 / 仅本次允许 / 允许并记住）；锁屏无人值守场景仍保留折叠配对码兜底。
- **可选自建账号一键直连**：搭配内置 `deploy/neara-server` 部署账号服务后，同账号设备自动同步在线状态与端到端公钥互信，点击设备卡片即可免密直连。
- **清爽干净，无流氓行为**：
  - **默认不开启开机自启**：macOS 不静默注册系统登录项，Windows 安装后服务为手动按需启动且不写注册表 `Run` 项（均可在设置中按需开启）。
  - **默认不后台自动联网检查更新**：仅手动点击检查时联网。
  - **零内置私人服务器、零第三方遥测埋点**。

---

## 部署前提说明

Neara v2 采用 QUIC 信令与 NAT 打洞架构，**需要自备一台轻量服务器部署中继服务（UDP 4433）**以分配 6 位控制码并协调连接（建连后同局域网自动走物理 LAN 直连、外网优先 P2P，不通时走中继）。本开源版**不绑定任何内置公共或私人服务器**。

---

## 快速开始：一键部署自建服务端

仓库内已附带一体化 Docker Compose（同时包含 UDP `4433` QUIC 中继、可选 TCP `8443` 账号与设备互信服务、可选 TCP `8080` Web 控制台）：

```bash
cd deploy/neara-server
cp .env.example .env
# 建议调大宿主机 UDP 缓冲区，提升高码率传输稳定性
sudo sysctl -w net.core.rmem_max=8388608 net.core.wmem_max=8388608
docker compose up -d --build
```

获取中继证书 SHA-256 指纹：

```bash
docker compose logs airhand | grep -i fingerprint
```

防火墙 / 云安全组放行端口：
- **`4433/udp`**（必需）：QUIC 中继与打洞信令
- **`8443/tcp`**（可选）：账号登录、设备心跳与公钥自动互信 API
- **`8080/tcp`**（可选）：浏览器 Web 控制台

---

## 客户端使用与自编译

1. 从 [GitHub Releases](https://github.com/kakitchung39/neara/releases) 下载对应平台安装包（`Neara_2.0.0_macos-arm64.dmg` / `Neara_2.0.0_windows-x64-setup.exe`）。
2. 打开客户端 **完整设置 → 服务器**，填入你的自建中继地址（`你的服务器IP:4433`）及证书指纹。
3. *（可选）* 如需同账号设备列表与一键免密直连，在左侧 **账号与互信** 页面填入 `http://你的服务器IP:8443` 注册并登录即可。

### 从源码构建（支持编译期注入默认服务器）

支持通过环境变量（或 GitHub Actions Repository Variables）在构建时注入你自己的服务器默认地址：

```bash
export AIRHAND_SERVER="your-relay.example.com:4433"
export AIRHAND_SERVER_FP="<64位SHA-256指纹>"
export NEARA_ACCOUNT_SERVER="http://your-relay.example.com:8443"

cd client
npm ci
npx tauri build
```

---

## 开源许可与致谢

本项目基于 **MIT License** 开源，详见 [LICENSE](./LICENSE)。

- 核心 QUIC 传输、硬件采编与端到端加密握手引擎基于 [`sqlpxc/airhand`](https://github.com/sqlpxc/airhand)（MIT License, Copyright (c) 2026 sqlpxc）。
- Windows 虚拟显示器驱动集成自 [Virtual Display Driver (MttVDD)](https://github.com/VirtualDrivers/Virtual-Display-Driver)（MIT License）。
- 软件兜底编码器基于 [OpenH264](https://github.com/cisco/openh264)（BSD-2-Clause License）。
