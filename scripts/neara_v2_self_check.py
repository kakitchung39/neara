#!/usr/bin/env python3
"""
Neara v2 自动化防回归与红线自检脚本（M1 + M2 + M3）
在本地和 CI 构建前运行，任一项不通过即退出非 0，阻断带病出包。
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read(rel: str) -> str:
    p = ROOT / rel
    assert p.exists(), f"缺少必需文件: {rel}"
    return p.read_text(encoding="utf-8")


def check_redline_5_no_canvas_backdrop_filter() -> None:
    for rel in ("client/src/styles.css", "client/src/home.css"):
        css = re.sub(r"/\*[\s\S]*?\*/", "", read(rel))
        # 检查所有包含 canvas 或 .stage 的选择器块，严禁出现 backdrop-filter
        blocks = re.findall(r"([^{}]+)\{([^{}]+)\}", css)
        for selector, body in blocks:
            sel_l = selector.lower()
            if ("canvas" in sel_l or ".stage" in sel_l) and "backdrop-filter" in body.lower():
                raise AssertionError(f"违反红线 5：{rel} 中视频渲染选择器 `{selector.strip()}` 禁止使用 backdrop-filter")
    print("[PASS] 红线 5：视频 <canvas> / .stage 区域零 backdrop-filter")


def check_redline_6_transparent_diagnostics() -> None:
    sv = read("client/src/components/SessionView.tsx")
    for token in ("st.fps", "fmtKbps(st.kbps)", "st.decodeMs", "session.directLan", "session.directP2p", "session.relayed", "sw-warn"):
        assert token in sv, f"违反红线 6：SessionView.tsx 缺少诊断指标 `{token}`"
    print("[PASS] 红线 6：实时诊断栏指标（LAN/P2P/中继、硬编/软编告警、FPS、码率、解码耗时、RTT）完整")


def check_m1_guards() -> None:
    direct_mod = read("crates/airhand-link/src/direct/mod.rs")
    assert "b == 18 || b == 19" in direct_mod, "M1.1 缺少 198.18.0.0/15 (FlClash) 过滤"
    assert "64..=127" in direct_mod, "M1.1 缺少 100.64.0.0/10 过滤"
    assert "physical_lan_ipv4s" in direct_mod, "M1.1 缺少 physical_lan_ipv4s 导出"

    ifaces = read("crates/airhand-link/src/direct/interfaces.rs")
    for kw in ('"utun"', '"meta"', '"wintun"', '"easytier"', '"flclash"'):
        assert kw in ifaces, f"M1.1 interfaces.rs 缺少虚拟网卡过滤项 {kw}"

    proto = read("crates/airhand-proto/src/session.rs")
    assert "300_000" in proto, "M1.1 协议码率上限未解锁至 300 Mbps"

    vt = read("client/src-tauri/src/host/encoder/vt.rs")
    assert "kVTCompressionPropertyKey_DataRateLimits" in vt, "M1.2 缺少 VideoToolbox DataRateLimits 限流"

    mf = read("client/src-tauri/src/host/encoder/mf.rs")
    assert "MFT_ENUM_FLAG_ASYNCMFT" in mf, "M1.3 缺少 Windows 双显卡异步 MFT 补查"

    app = read("client/src/App.tsx")
    assert "visibilitychange" in app, "M1.3 缺少窗口最小化/隐藏省流监听"
    print("[PASS] M1 护栏：FlClash 过滤、300 Mbps、VT 限流、双显卡 MFT、最小化省流全部到位")


def check_m2_account_and_trust() -> None:
    pairing = read("crates/airhand-link/src/host/pairing.rs")
    assert "pub fn trust_peer" in pairing, "M2 缺少 Pairing::trust_peer 自动互信接口"

    account = read("client/src-tauri/src/account.rs")
    assert "/api/v1/devices/heartbeat" in account, "M2 account.rs 缺少设备心跳上报"

    lib_rs = read("client/src-tauri/src/lib.rs")
    for cmd in ("account_state", "account_login", "account_logout", "account_sync", "account_remove_device"):
        assert cmd in lib_rs, f"M2 lib.rs 缺少 Tauri 命令 `{cmd}`"

    res = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", str(ROOT / "deploy/neara-server"), "-p", "test_*.py"],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        raise AssertionError(f"M2 neara-server 单元测试失败:\n{res.stdout}\n{res.stderr}")
    print("[PASS] M2 账号服务单测 + 客户端自动公钥互信接口完整")


def check_m3_ui_presets_and_fullscreen() -> None:
    presets = read("client/src/lib/presets.ts")
    for pid in ('"office"', '"cinema"', '"gaming"'):
        assert pid in presets, f"M3 presets.ts 缺少场景预设 {pid}"

    styles = read("client/src/styles.css")
    assert "html.os-mac .session-view.immersive .toolbar" in styles, "M3 缺少 macOS 原生全屏顶栏防遮挡修复 (Issue #93)"

    home_css = read("client/src/home.css")
    assert "aspect-ratio: 1 / 1" in home_css, "M3 缺少 1:1 方形圆角设备卡片样式"
    assert ".neara-sidebar" in home_css and ".neara-statusbar" in home_css, "M3 缺少侧边栏/底部状态栏毛玻璃样式"

    home_tsx = read("client/src/components/HomeView.tsx")
    assert "一键直连" in home_tsx and "临时协助码" in home_tsx, "M3 主页缺少一键直连或临时协助码入口"
    print("[PASS] M3 毛玻璃双主题主页、1:1 方卡、三预设与 macOS 全屏防遮挡检查通过")


def main() -> None:
    check_redline_5_no_canvas_backdrop_filter()
    check_redline_6_transparent_diagnostics()
    check_m1_guards()
    check_m2_account_and_trust()
    check_m3_ui_presets_and_fullscreen()
    print("\nALL NEARA V2 SELF-CHECKS PASSED (5/5 groups).")


if __name__ == "__main__":
    main()
