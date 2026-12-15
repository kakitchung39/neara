# Neara v2

[简体中文](./README.zh-CN.md)

**Neara v2** is an open-source, high-frame-rate, low-latency remote desktop built on **Rust + Tauri + QUIC (per-frame independent streams) + WebCodecs**, derived from the MIT-licensed [`sqlpxc/airhand`](https://github.com/sqlpxc/airhand) engine.

One app acts as both host and controller (macOS Apple Silicon + Windows x64), with end-to-end encryption, physical LAN priority, color-accurate BT.709/sRGB streaming, and clean opt-in defaults.

---

## Highlights

- **High-FPS Low-Latency Streaming (60–120 FPS)**: Per-frame independent QUIC streams eliminate TCP head-of-line blocking. GPU zero-copy hardware encoding via Apple VideoToolbox (macOS) and Media Foundation / DXGI (Windows), decoded via WebCodecs.
- **Physical LAN Priority & Virtual NIC Filtering**: Automatically filters virtual/TUN interfaces (`198.18.0.0/15`, `100.64.0.0/10`, `utun`, `wintun`, `wg`, `tailscale`, etc.) and prefers direct physical LAN QUIC up to 300 Mbps, falling back to P2P punch and UDP 4433 relay.
- **Accurate Colors & Crisp Windowed Mode**: Unified `1-13-1` (`BT.709` + `sRGB / iec61966-2-1`) color pipeline with lossless Windows ACM/HDR SDR normalization, plus full-resolution windowed streaming with high-quality device-pixel canvas downscaling.
- **Simple One-Code Connection + Approval Popup**: Share a single 6-digit control code. Incoming unknown devices trigger a floating confirmation popup on the host (`Deny` / `Allow once` / `Allow & trust`), while unattended lock-screen pairing remains available as an optional fallback.
- **Optional Self-Hosted Account Sync**: Deploy the bundled `deploy/neara-server` to enable same-account device lists and automatic E2EE public-key trust for 1-click passwordless connect.
- **Clean, Respectful Defaults**:
  - **No silent autostart** (macOS Login Items and Windows startup/service auto-start are OFF by default; strictly opt-in).
  - **No background auto-update polling** (manual check by default; opt-in in Settings).
  - **Zero third-party telemetry** and zero hardcoded public/private servers.

---

## Architecture Requirement

Neara v2 uses QUIC signaling and NAT traversal and **requires a lightweight self-hosted relay server (`UDP 4433`)** to assign 6-digit control codes and coordinate P2P / LAN connections. No public relay server is bundled or hardcoded in this open-source release.

---

## Quick Start: Self-Host Server (`deploy/neara-server`)

Deploy the all-in-one stack (QUIC UDP `4433` relay + optional TCP `8443` account/trust API + optional TCP `8080` Web console) on any Linux VPS with Docker:

```bash
cd deploy/neara-server
cp .env.example .env
# Optional: raise UDP socket buffer sizes for high-bitrate streaming
sudo sysctl -w net.core.rmem_max=8388608 net.core.wmem_max=8388608
docker compose up -d --build
```

Retrieve the relay certificate SHA-256 fingerprint:

```bash
docker compose logs airhand | grep -i fingerprint
```

Open firewall ports:
- **`4433/udp`** (required): QUIC relay & P2P signaling
- **`8443/tcp`** (optional): Account login, device heartbeat & E2EE pubkey auto-trust API
- **`8080/tcp`** (optional): Browser Web console

---

## Configure the Client

1. Download the prebuilt installer from [GitHub Releases](https://github.com/kakitchung39/neara/releases) (`Neara_2.0.0_macos-arm64.dmg` or `Neara_2.0.0_windows-x64-setup.exe`), or build from source.
2. Open **Settings → Server** and enter your relay address (`your-server-ip:4433`) and optional SHA-256 fingerprint.
3. *(Optional)* Open **Account** in the sidebar and enter your account server URL (`http://your-server-ip:8443`) to sync your devices for 1-click connect.

### Build From Source (with Custom Default Server)

You can bake your own server address into binaries at build time via environment variables (or GitHub Actions repository variables):

```bash
export AIRHAND_SERVER="your-relay.example.com:4433"
export AIRHAND_SERVER_FP="<64-hex-sha256-fingerprint>"
export NEARA_ACCOUNT_SERVER="http://your-relay.example.com:8443"

cd client
npm ci
npx tauri build
```

---

## License & Attribution

Licensed under the **MIT License** — see [LICENSE](./LICENSE).

- Core QUIC streaming, capture, encoding, and E2EE handshake engine based on [`sqlpxc/airhand`](https://github.com/sqlpxc/airhand) (MIT License, Copyright (c) 2026 sqlpxc).
- Windows Virtual Display Driver integration uses [Virtual Display Driver (MttVDD)](https://github.com/VirtualDrivers/Virtual-Display-Driver) (MIT License).
- Software fallback encoder uses [OpenH264](https://github.com/cisco/openh264) (BSD-2-Clause License).
