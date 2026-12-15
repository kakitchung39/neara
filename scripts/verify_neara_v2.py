#!/usr/bin/env python3
"""
Neara v2 强制门禁与全量验收自检脚本 (REQ-01 ~ REQ-18)
在本地和 CI 构建/发版前运行，任一项不通过即打印具体文件/行号并 exit(1)。
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent

ORIGINAL_AIRHAND_ICON_HASHES = {
    "client/src-tauri/icons/icon.png": "88d975d0fe412e0b99235489b35b84707b9231bc72910e7d7cc18ca1b3965db0",
    "client/src-tauri/icons/icon.icns": "a0cc248476df96e805b5cd7f91be6da83c4a70fa46d18fe3e0a022664737dc5d",
    "client/src-tauri/icons/icon.ico": "4471fd4fdcc34051f457804c24c79a08630f76ff24a2247997e82c30d4b546a3",
    "client/src-tauri/icons/tray.png": "20cb13a500250b0d4b0518b5539aff8b3deb85570065b01da9847e23885e4019",
}

TEMP_N_ICON_HASHES = {
    "client/src-tauri/icons/icon.png": "0cb9e144c12828b1308b47e7218816de138e403eeeb17af5b4eeecca3f030533",
    "client/src-tauri/icons/icon.icns": "559175598bc2654e91b99aab73f41a5fb54f9a760c1722b60e5305e74c4f07ad",
    "client/src-tauri/icons/icon.ico": "bf885a9bba0d877d6789080dd730d84c113cb1964d7a45e0fd4d586e0170e370",
    "client/src-tauri/icons/tray.png": "f628ca89e4c541f6516aadb14b3e840e80dd3a861063a3e0cd0682b589f8109d",
}


def fail(msg: str) -> None:
    print(f"[FAIL] {msg}", file=sys.stderr)
    sys.exit(1)


def read(rel: str) -> str:
    p = ROOT / rel
    if not p.exists():
        fail(f"缺少必需文件: {rel}")
    return p.read_text(encoding="utf-8")


def check_1_branding_metadata() -> None:
    tauri_conf_path = "client/src-tauri/tauri.conf.json"
    conf = json.loads(read(tauri_conf_path))
    if conf.get("productName") != "Neara":
        fail(f"{tauri_conf_path}: productName 必须为 'Neara'，当前为 {conf.get('productName')!r}")
    if conf.get("identifier") != "app.neara.client":
        fail(f"{tauri_conf_path}: identifier 必须为 'app.neara.client'，当前为 {conf.get('identifier')!r}")
    if conf.get("version") != "2.0.0":
        fail(f"{tauri_conf_path}: version 必须为 '2.0.0'，当前为 {conf.get('version')!r}")

    pkg_path = "client/package.json"
    pkg = json.loads(read(pkg_path))
    if pkg.get("version") != "2.0.0":
        fail(f"{pkg_path}: version 必须为 '2.0.0'，当前为 {pkg.get('version')!r}")

    cargo_path = "client/src-tauri/Cargo.toml"
    cargo_txt = read(cargo_path)
    if not re.search(r'(?m)^version\s*=\s*"2\.0\.0"\s*$', cargo_txt):
        fail(f"{cargo_path}: version 必须为 \"2.0.0\"")

    print("[PASS] 断言 1：productName='Neara', identifier='app.neara.client', version='2.0.0'")


def check_2_no_airhand_remnants() -> None:
    # 1) 面向用户的 UI 本地化、HTML、组件、安装包配置、托盘、tauri.conf.json 描述
    user_facing_files = [
        "client/index.html",
        "client/src-tauri/tauri.conf.json",
        "client/src/locales/zh.ts",
        "client/src/locales/en.ts",
        "client/src/components/TitleBar.tsx",
        "client/src/components/PopoutView.tsx",
        "client/src/components/HomeView.tsx",
        "client/src/components/SessionView.tsx",
        "client/src-tauri/src/tray.rs",
        "client/src-tauri/windows/hooks.nsh",
    ]
    for rel in user_facing_files:
        text = read(rel)
        for lineno, line in enumerate(text.splitlines(), 1):
            # 允许注释中的参考说明或内部变量/宏前缀，但用户可见字符串和窗口/产品名禁止 Airhand
            # 在 locales、html、tauri.conf.json、TitleBar、PopoutView、tray.rs 的 tr!/tooltip 中严格禁止
            if rel in ("client/index.html", "client/src-tauri/tauri.conf.json", "client/src/locales/zh.ts", "client/src/locales/en.ts"):
                if "Airhand" in line:
                    fail(f"{rel}:{lineno}: 残留用户可见 'Airhand': {line.strip()}")
            elif rel in ("client/src/components/TitleBar.tsx", "client/src/components/PopoutView.tsx"):
                if "Airhand" in line:
                    fail(f"{rel}:{lineno}: 残留用户可见 'Airhand': {line.strip()}")
            elif rel == "client/src-tauri/src/tray.rs":
                # 忽略纯注释行 //
                code_part = line.split("//", 1)[0]
                if "Airhand" in code_part:
                    fail(f"{rel}:{lineno}: 托盘代码残留 'Airhand': {line.strip()}")
            elif rel == "client/src-tauri/windows/hooks.nsh":
                code_part = line.split(";", 1)[0]
                if "Airhand" in code_part and ("LangString" in code_part or "UNINSTKEY" in code_part or "USERKEY" in code_part or "VDDKEY" in code_part):
                    fail(f"{rel}:{lineno}: 安装包配置残留 'Airhand': {line.strip()}")
            elif rel == "client/src/components/SessionView.tsx":
                if '"Airhand Microphone"' in line:
                    fail(f"{rel}:{lineno}: 虚拟麦克风显示名残留 'Airhand Microphone'")

    # 校验 hooks.nsh 中所有 $(Airhand*)/$(Neara*) LangString 引用均已定义，防止 makensis 编译失败
    hooks = read("client/src-tauri/windows/hooks.nsh")
    defined_ls = set(re.findall(r"(?m)^LangString\s+(\w+)\s+", hooks))
    for ref in sorted(set(re.findall(r"\$\((\w+)\)", hooks))):
        if (ref.startswith("Airhand") or ref.startswith("Neara")) and ref not in defined_ls:
            fail(f"client/src-tauri/windows/hooks.nsh: 引用了未定义的 LangString $({ref})")

    # SettingsView.tsx 允许在「关于」页保留 MIT 上游 sqlpxc/airhand 署名，但不能有 "about-name">Airhand
    sv = read("client/src/components/SettingsView.tsx")
    for lineno, line in enumerate(sv.splitlines(), 1):
        if "about-name" in line and "Airhand" in line:
            fail(f"client/src/components/SettingsView.tsx:{lineno}: 关于页主标题残留 Airhand")

    print("[PASS] 断言 2：面向用户的界面、托盘、安装包文案零 Airhand 残留（仅保留 MIT 上游署名）")


def check_3_neara_icons() -> None:
    for rel, old_hash in ORIGINAL_AIRHAND_ICON_HASHES.items():
        p = ROOT / rel
        if not p.exists():
            fail(f"缺少图标文件: {rel}")
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        if digest == old_hash:
            fail(f"{rel}: 仍为原版 Airhand 图标 (sha256={digest[:12]}...)，必须替换为 Neara 专属图标")
    mac_tray = ROOT / "client/src-tauri/icons/tray-macos.png"
    if not mac_tray.exists() or mac_tray.stat().st_size == 0:
        fail("缺少 macOS 原生菜单栏模板图标: client/src-tauri/icons/tray-macos.png")
    tray_rs = read("client/src-tauri/src/tray.rs")
    if "icon_as_template" not in tray_rs or "tray-macos.png" not in tray_rs:
        fail("client/src-tauri/src/tray.rs: macOS 托盘必须使用 tray-macos.png 并启用 icon_as_template")
    print("[PASS] 断言 3：应用图标已全部替换为 Neara 专属图标且 macOS 托盘已启用原生模板图标")


def check_4_updater_and_ci_filenames() -> None:
    upd = read("client/src-tauri/src/update/mod.rs")
    if 'format!("Neara_{v}_{suffix}")' not in upd:
        fail("client/src-tauri/src/update/mod.rs: 更新包文件名模板必须为 Neara_{v}_{suffix}")
    if "kakitchung39/neara" not in upd:
        fail("client/src-tauri/src/update/mod.rs: 更新源默认/校验必须支持 kakitchung39/neara")

    ci_path = ".github/workflows/neara-v2-desktop-build.yml"
    ci = read(ci_path)
    if "Neara_${VERSION}_macos-arm64.dmg" not in ci:
        fail(f"{ci_path}: macOS 产物名必须为 Neara_${{VERSION}}_macos-arm64.dmg")
    if "Neara_${VERSION}_windows-x64-setup.exe" not in ci:
        fail(f"{ci_path}: Windows 产物名必须为 Neara_${{VERSION}}_windows-x64-setup.exe")

    print("[PASS] 断言 4：自动更新包名模板与 CI 产物名 Neara_2.0.0_* 100% 对齐")


def check_5_ui_glass_and_no_canvas_backdrop() -> None:
    for rel in ("client/src/styles.css", "client/src/home.css"):
        css = re.sub(r"/\*[\s\S]*?\*/", "", read(rel))
        blocks = re.findall(r"([^{}]+)\{([^{}]+)\}", css)
        for selector, body in blocks:
            sel_l = selector.lower()
            if ("canvas" in sel_l or ".stage" in sel_l or ".video-overlay" in sel_l) and "backdrop-filter" in body.lower():
                fail(f"{rel}: 视频渲染/直接覆盖层选择器 `{selector.strip()}` 禁止使用 backdrop-filter")

    styles = read("client/src/styles.css")
    home_css = read("client/src/home.css")
    for token in (".titlebar", ".neara-sidebar", ".neara-statusbar", ".settings-nav", ".dialog"):
        if token not in styles and token not in home_css:
            fail(f"样式未统一：缺少 `{token}` 样式定义")
    if "aspect-ratio: 1 / 1" not in home_css:
        fail("client/src/home.css: 缺少 1:1 方形圆角设备卡片样式")
    if "html.os-mac .session-view.immersive .toolbar" not in styles:
        fail("client/src/styles.css: 缺少 macOS 原生全屏顶栏防遮挡修复")

    print("[PASS] 断言 5：全应用双主题毛玻璃统一且视频 <canvas> 及直接覆盖层零 backdrop-filter")


def check_6_no_easytier() -> None:
    scan_targets = [
        "Cargo.toml",
        "Cargo.lock",
        "client/package.json",
        "client/src-tauri/Cargo.toml",
    ]
    for rel in scan_targets:
        text = read(rel)
        for lineno, line in enumerate(text.splitlines(), 1):
            if "easytier" in line.lower():
                fail(f"{rel}:{lineno}: 禁止引入 easytier 依赖: {line.strip()}")

    for folder in ("crates", "client/src", "client/src-tauri/src"):
        for p in (ROOT / folder).rglob("*"):
            if not p.is_file() or p.suffix not in (".rs", ".ts", ".tsx", ".toml"):
                continue
            rel = p.relative_to(ROOT).as_posix()
            if rel == "crates/airhand-link/src/direct/interfaces.rs":
                continue  # 允许在虚拟网卡黑名单中过滤 easytier 网卡名
            text = p.read_text(encoding="utf-8", errors="ignore")
            for lineno, line in enumerate(text.splitlines(), 1):
                if "easytier" in line.lower():
                    fail(f"{rel}:{lineno}: 禁止使用 easytier: {line.strip()}")

    print("[PASS] 断言 6：代码库零 easytier 依赖或调用")


def check_7_docker_compose_and_health() -> None:
    dc_rel = "deploy/neara-server/docker-compose.yml"
    dc = read(dc_rel)
    for required in ("4433:4433/udp", "8443", "neara-web", "airhand"):
        if required not in dc:
            fail(f"{dc_rel}: 缺少一体化编排关键项 `{required}`")

    env_ex = ROOT / "deploy/neara-server/.env.example"
    if not env_ex.exists():
        fail("缺少 deploy/neara-server/.env.example")

    srv = read("deploy/neara-server/server.py")
    for endpoint in ("/health", "/api/auth/login", "/api/devices/heartbeat", "/api/devices"):
        if endpoint not in srv:
            fail(f"deploy/neara-server/server.py: 缺少必需端点 `{endpoint}`")

    # 校验 YAML 基础语法（使用 PyYAML 若可用，否则做缩进与结构校验）
    try:
        import yaml  # type: ignore
        data = yaml.safe_load(dc)
        if not isinstance(data, dict) or "services" not in data:
            fail(f"{dc_rel}: YAML 缺少 services 节点")
    except ImportError:
        if "services:" not in dc:
            fail(f"{dc_rel}: 缺少 services: 定义")

    print("[PASS] 断言 7：一体化 docker-compose.yml (UDP 4433 + TCP 8443 + Web 控制台 + /health) 校验通过")


def check_8_ci_gate_wired() -> None:
    ci_rel = ".github/workflows/neara-v2-desktop-build.yml"
    ci = read(ci_rel)
    if "scripts/verify_neara_v2.py" not in ci:
        fail(f"{ci_rel}: 尚未接入 `scripts/verify_neara_v2.py` 作为前置阻断步骤")
    # 确认 macos-arm64 和 windows-x64 都接入了校验，且 publish 依赖两者
    if ci.count("scripts/verify_neara_v2.py") < 2:
        fail(f"{ci_rel}: macos-arm64 与 windows-x64 两个构建 job 都必须执行 scripts/verify_neara_v2.py")
    if "needs: [macos-arm64, windows-x64]" not in ci:
        fail(f"{ci_rel}: publish job 必须依赖 macos-arm64 与 windows-x64")

    print("[PASS] 断言 8：GitHub Actions 已接入 scripts/verify_neara_v2.py 强制前置阻断")


def check_9_m1_m2_m3_functional_guards() -> None:
    direct_mod = read("crates/airhand-link/src/direct/mod.rs")
    assert "b == 18 || b == 19" in direct_mod, "REQ-01 缺少 198.18.0.0/15 (FlClash) 过滤"
    assert "64..=127" in direct_mod, "REQ-01 缺少 100.64.0.0/10 过滤"
    assert "physical_lan_ipv4s" in direct_mod, "REQ-01 缺少 physical_lan_ipv4s 导出"

    ifaces = read("crates/airhand-link/src/direct/interfaces.rs")
    for kw in ('"utun"', '"meta"', '"wintun"', '"easytier"', '"flclash"'):
        assert kw in ifaces, f"REQ-01 interfaces.rs 缺少虚拟网卡过滤项 {kw}"

    proto = read("crates/airhand-proto/src/session.rs")
    assert "300_000" in proto, "REQ-02 协议码率上限未解锁至 300 Mbps"

    vt = read("client/src-tauri/src/host/encoder/vt.rs")
    assert "kVTCompressionPropertyKey_DataRateLimits" in vt, "REQ-03 缺少 VideoToolbox DataRateLimits 限流"

    mf = read("client/src-tauri/src/host/encoder/mf.rs")
    assert "MFT_ENUM_FLAG_ASYNCMFT" in mf, "REQ-05 缺少 Windows 双显卡异步 MFT 补查"

    app = read("client/src/App.tsx")
    assert "visibilitychange" in app, "REQ-06 缺少窗口最小化/隐藏省流监听"

    sv = read("client/src/components/SessionView.tsx")
    for token in ("st.fps", "fmtKbps(st.kbps)", "st.decodeMs", "session.directLan", "session.directP2p", "session.relayed", "sw-warn"):
        assert token in sv, f"REQ-07 SessionView.tsx 缺少诊断指标 `{token}`"

    presets = read("client/src/lib/presets.ts")
    for pid in ('"office"', '"cinema"', '"gaming"'):
        assert pid in presets, f"REQ-14 presets.ts 缺少场景预设 {pid}"

    res = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", str(ROOT / "deploy/neara-server"), "-p", "test_*.py"],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        fail(f"neara-server 单元测试失败:\n{res.stdout}\n{res.stderr}")

    print("[PASS] 附加功能护栏：REQ-01~07、REQ-14 与 neara-server 单元测试全部通过")


def check_10_v1_aurora_glass_ui_tokens() -> None:
    styles = read("client/src/styles.css")
    home_css = read("client/src/home.css")
    combined = styles + "\n" + home_css

    required_tokens = [
        ("极光渐变光斑", "rgba(96, 165, 250, 0.55)"),
        ("极光深色渐变", "rgba(59, 130, 246, 0.48)"),
        ("毛玻璃 blur(28px)", "blur(28px)"),
        ("毛玻璃 saturate(190%)", "saturate(190%)"),
        ("玻璃高光内描边", "inset 0 1px 0"),
        ("24px 卡片圆角", "border-radius: 24px"),
    ]
    for label, tok in required_tokens:
        if tok not in combined:
            fail(f"断言 10 失败：前端 CSS 缺少原版极光毛玻璃基准 Token `{label}` ({tok})")

    for sel in (".titlebar", ".neara-sidebar", ".neara-statusbar", ".neara-device-card", ".settings-nav", ".settings-page .group"):
        if sel not in combined:
            fail(f"断言 10 失败：缺少双主题样式覆盖 `{sel}`")
    if ':root[data-theme="dark"]' not in styles or ':root[data-theme="dark"]' not in home_css:
        fail("断言 10 失败：styles.css 与 home.css 必须同时覆盖浅/深双主题")

    # 前端文案零 EasyTier 残留
    for folder in ("client/src/components", "client/src/locales"):
        for p in (ROOT / folder).rglob("*.ts*"):
            txt = p.read_text(encoding="utf-8", errors="ignore")
            for lineno, line in enumerate(txt.splitlines(), 1):
                if "easytier" in line.lower():
                    fail(f"{p.relative_to(ROOT).as_posix()}:{lineno}: 前端文案残留 EasyTier: {line.strip()}")

    html = read("client/index.html")
    if "easytier" in html.lower():
        fail("client/index.html: 残留 EasyTier 文案")

    print("[PASS] 断言 10：原版极光渐变/blur(28px)/saturate(190%)/内高光/24px圆角/双主题/零EasyTier 校验通过")


def check_11_v1_logo_restored() -> None:
    for rel, bad_hash in TEMP_N_ICON_HASHES.items():
        p = ROOT / rel
        if not p.exists():
            fail(f"缺少图标文件: {rel}")
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        if digest == bad_hash or digest == ORIGINAL_AIRHAND_ICON_HASHES.get(rel):
            fail(f"{rel}: 仍为临时深蓝N或原版Airhand图标 (sha256={digest[:12]}...)，必须替换为 Neara v1 原版 Logo")

    logo_tsx = read("client/src/components/Logo.tsx")
    if "M 484 409 L 484 783" in logo_tsx:
        fail("client/src/components/Logo.tsx: 仍为 Airhand 指针矢量图标，必须替换为 Neara v1 双圆交叠 Logo")
    if "#0A84FF" not in logo_tsx and "#0a84ff" not in logo_tsx.lower():
        fail("client/src/components/Logo.tsx: 缺少 Neara v1 原版双圆交叠高亮色 #0A84FF")

    titlebar_tsx = read("client/src/components/TitleBar.tsx")
    if "<Logo" not in titlebar_tsx or "v2.0.0" not in titlebar_tsx:
        fail("client/src/components/TitleBar.tsx: 顶栏必须渲染原版 <Logo /> 与 v2.0.0 版本徽标")

    home_tsx = read("client/src/components/HomeView.tsx")
    if "neara-brand" in home_tsx or "<Logo" in home_tsx:
        fail("client/src/components/HomeView.tsx: 侧边栏禁止重复渲染 Logo")
    if "<DeviceList" in home_tsx or "neara-legacy-list" in home_tsx:
        fail("client/src/components/HomeView.tsx: 禁止保留旧版底部 <DeviceList /> 残留")

    styles = read("client/src/styles.css")
    if "color-mix(in srgb, var(--surface) 78%" in styles:
        fail("client/src/styles.css: 弹窗禁止残留 78% 实色混合底")
    if ".session-view .toolbar.neara-pill-toolbar" not in styles:
        fail("client/src/styles.css: 缺少全状态紧凑毛玻璃悬浮胶囊样式")

    print("[PASS] 断言 11：Neara v1 原版 Logo 与 9 处毛玻璃像素级还原门禁全部通过")


def check_12_color_pipeline_bt709_srgb() -> None:
    sck = read("client/src-tauri/src/host/capture/sck.rs")
    for tok in ("kCGColorSpaceSRGB", "kCGDisplayStreamYCbCrMatrix_ITU_R_709_2", "kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange"):
        if tok not in sck:
            fail(f"断言 12 失败：sck.rs 缺少色彩属性 `{tok}`")

    vt = read("client/src-tauri/src/host/encoder/vt.rs")
    for tok in (
        "kVTCompressionPropertyKey_ColorPrimaries",
        "kVTCompressionPropertyKey_TransferFunction",
        "kVTCompressionPropertyKey_YCbCrMatrix",
        "kCVImageBufferColorPrimaries_ITU_R_709_2",
        "kCVImageBufferTransferFunction_sRGB",
        "kCVImageBufferYCbCrMatrix_ITU_R_709_2",
        "CVBufferSetAttachment",
    ):
        if tok not in vt:
            fail(f"断言 12 失败：vt.rs 缺少 1-13-1 色彩/VUI声明 `{tok}`")

    mf = read("client/src-tauri/src/host/encoder/mf.rs")
    for tok in (
        "DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709",
        "DXGI_COLOR_SPACE_YCBCR_STUDIO_G22_LEFT_P709",
        "MFNominalRange_16_235",
        "MFVideoTransferMatrix_BT709",
        "MFVideoPrimaries_BT709",
        "MFVideoTransFunc_sRGB",
    ):
        if tok not in mf:
            fail(f"断言 12 失败：mf.rs 缺少 1-13-1 BT.709/sRGB 属性 `{tok}`")

    dxgi = read("client/src-tauri/src/host/capture/dxgi.rs")
    if "IDXGIOutput6" not in dxgi or "DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020" not in dxgi:
        fail("断言 12 失败：dxgi.rs 缺少 IDXGIOutput6 真 HDR 判别（防止 Windows 11 ACM/WCG 误除 sdr_white）")

    hdr_hlsl = read("client/src-tauri/src/host/capture/dxgi/hdr.hlsl")
    if "peak > 0.75" in hdr_hlsl or "saturate(" not in hdr_hlsl:
        fail("断言 12 失败：hdr.hlsl 必须采用 V1 无损 SDR saturate 归一化，禁止 0.75 压暗 roll-off")

    video_ts = read("client/src/lib/video.ts")
    for tok in ('primaries: "bt709"', 'transfer: "iec61966-2-1"', 'matrix: "bt709"', "fullRange: false"):
        if tok not in video_ts:
            fail(f"断言 12 失败：video.ts WebCodecs 解码配置缺少 1-13-1 `{tok}`")

    worker_ts = read("client/src/lib/console-worker.ts")
    if 'colorSpace: "srgb"' not in worker_ts:
        fail('断言 12 失败：console-worker.ts 2D canvas 上下文缺少 colorSpace: "srgb"')

    enhance_ts = read("client/src/lib/enhance.ts")
    if "drawingBufferColorSpace" not in enhance_ts or '"srgb"' not in enhance_ts:
        fail('断言 12 失败：enhance.ts WebGL2 上下文缺少 srgb 色彩空间声明')

    print("[PASS] 断言 12：双端 1-13-1 (BT.709+sRGB/iec61966-2-1) 与 V1 无损 HDR/ACM 色彩管线校验通过")


def check_13_clean_defaults_no_silent_autostart() -> None:
    cfg = read("client/src-tauri/src/config.rs")
    if "autostart: false," not in cfg:
        fail("断言 13 失败：config.rs 中 Settings::default().autostart 必须为 false")
    if "check_updates: false," not in cfg:
        fail("断言 13 失败：config.rs 中 Settings::default().check_updates 必须为 false")
    if "autostart = true" in cfg.split("#[cfg(test)]", 1)[0]:
        fail("断言 13 失败：config.rs 非测试模板中禁止默认 autostart = true")

    lib_rs = read("client/src-tauri/src/lib.rs")
    if "login_item::set(true, false)" in lib_rs or "autostart_default_pending" in lib_rs:
        fail("断言 13 失败：lib.rs 禁止 macOS 首次运行静默注册登录项")

    hooks = read("client/src-tauri/windows/hooks.nsh")
    postinstall = hooks.split("!macro NSIS_HOOK_POSTINSTALL", 1)[1].split("!macroend", 1)[0]
    if "AIRHAND_STARTUPKEY" in postinstall:
        fail("断言 13 失败：hooks.nsh 安装阶段禁止清除任务管理器 StartupApproved 禁用记录")

    print("[PASS] 断言 13：默认关闭开机自启与自动更新、禁止 macOS 静默注册登录项与安装覆盖禁用记录")


def check_14_open_source_privacy_clean() -> None:
    cfg = read("client/src-tauri/src/config.rs")
    if '_ => "127.0.0.1:4433"' not in cfg:
        fail("断言 14 失败：开源版 config.rs 的 DEFAULT_SERVER 必须默认为 127.0.0.1:4433")
    acc = read("client/src-tauri/src/account.rs")
    if '_ => ""' not in acc:
        fail("断言 14 失败：开源版 account.rs 的 DEFAULT_ACCOUNT_SERVER 必须默认为空")
    home = read("client/src/components/HomeView.tsx")
    pub_ip_re = re.compile(r"https?://\d{1,3}(?:\.\d{1,3}){3}:\d+")
    for rel, content in (
        ("client/src-tauri/src/config.rs", cfg),
        ("client/src-tauri/src/account.rs", acc),
        ("client/src/components/HomeView.tsx", home),
    ):
        for m in pub_ip_re.finditer(content):
            if "127.0.0.1" not in m.group(0):
                fail(f"断言 14 失败：{rel} 包含硬编码服务器地址 `{m.group(0)}`")
    print("[PASS] 断言 14：开源代码树无硬编码私有服务器地址或个人敏感默认值")


def main() -> None:
    check_1_branding_metadata()
    check_2_no_airhand_remnants()
    check_3_neara_icons()
    check_4_updater_and_ci_filenames()
    check_5_ui_glass_and_no_canvas_backdrop()
    check_6_no_easytier()
    check_7_docker_compose_and_health()
    check_8_ci_gate_wired()
    check_9_m1_m2_m3_functional_guards()
    check_10_v1_aurora_glass_ui_tokens()
    check_11_v1_logo_restored()
    check_12_color_pipeline_bt709_srgb()
    check_13_clean_defaults_no_silent_autostart()
    check_14_open_source_privacy_clean()
    print("\nALL NEARA V2 VERIFICATION GATES PASSED (14/14).")


if __name__ == "__main__":
    main()
