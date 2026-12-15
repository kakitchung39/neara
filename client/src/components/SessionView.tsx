import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { closeTab, toggleFullscreen } from "../lib/actions";
import { api, type QualitySettings } from "../lib/api";
import { t, useT } from "../lib/i18n";
import { LocalFiles } from "../lib/files";
import { noticeText, sessionStateText } from "../lib/messages";
import { CODEC_LABEL, PRESETS, matchPreset, presetDesc, presetName, presetSettings } from "../lib/presets";
import type { RemoteSession } from "../lib/session";
import { useSession, useStore } from "../lib/store";
import {
  IconCpu,
  IconWarn,
} from "./Icons";
import { Popover } from "./Popover";
import { SessionOverlay } from "./SessionOverlay";
import { QualityPanel, fmtKbps } from "./QualityPanel";
import { ApplicationPicker, ApplicationStatus, DetachedApplication } from "./ApplicationPanel";

/** 把会话的 canvas 挂到当前位置（同一时刻只会挂在一个地方） */
export function CanvasHost({ s, interactive }: { s: RemoteSession; interactive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrollStyle = useStore((st) => st.scrollStyle);
  useLayoutEffect(() => {
    const el = ref.current!;
    s.attach(el);
    s.setInteractive(interactive);
    s.screen.tabIndex = interactive ? 0 : -1;
    if (interactive) s.focus();
    return () => {
      s.setInteractive(false);
      s.detach();
    };
  }, [s, interactive]);
  const native = interactive && s.scaleMode === "native";
  return <div ref={ref} className={`canvas-host ${native ? "native" : ""} ${native && s.zoom === 1 && scrollStyle !== "bar" ? "auto-scroll" : ""}`} />;
}

type PillMenu = null | "diag" | "ratio" | "fps" | "bitrate" | "quality";

const HOT_EDGE = 8;
const LEAVE_TOP = 48;
const KEEP_NEAR = 32;

/**
 * 悬浮工具栏的显示 / 收起。供全屏模式、未固定胶囊及弹出窗口复用。
 */
export function useToolbarReveal(active: boolean, toolbar: RefObject<HTMLElement | null>, win: Window = window) {
  const [revealed, setRevealed] = useState(active);
  const shown = useRef(active);
  useEffect(() => {
    const set = (v: boolean) => {
      shown.current = v;
      setRevealed(v);
    };
    if (!active) {
      set(false);
      return;
    }
    const near = (x: number, y: number) => {
      const r = toolbar.current?.getBoundingClientRect();
      return !!r && x >= r.left - KEEP_NEAR && x <= r.right + KEEP_NEAR && y <= r.bottom + KEEP_NEAR;
    };
    const onPointer = (e: PointerEvent) => {
      if (e.clientY <= HOT_EDGE && (e.buttons === 0 || e.type === "pointerdown")) set(true);
      else if (shown.current && !near(e.clientX, e.clientY)) set(false);
    };
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget) return;
      set(e.clientY <= LEAVE_TOP && e.buttons === 0);
    };
    const doc = win.document;
    win.addEventListener("pointermove", onPointer);
    win.addEventListener("pointerdown", onPointer);
    doc.addEventListener("mouseout", onLeave);
    return () => {
      win.removeEventListener("pointermove", onPointer);
      win.removeEventListener("pointerdown", onPointer);
      doc.removeEventListener("mouseout", onLeave);
    };
  }, [active, toolbar, win]);
  return revealed;
}

function ChevronDownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pill-chevron" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  if (muted) {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="22" y1="9" x2="16" y2="15" />
        <line x1="16" y1="9" x2="22" y2="15" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

function FullscreenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
    </svg>
  );
}

function HangupIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

const FPS_OPTIONS = [120, 60, 30];

export function SessionView({ s }: { s: RemoteSession }) {
  useT();
  useSession(s);
  const immersive = useStore((st) => st.immersive);
  const [menu, setMenu] = useState<PillMenu>(null);
  const [pinned, setPinned] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const toolbarRef = useRef<HTMLElement>(null);

  const autoHide = immersive || !pinned;
  const revealed = useToolbarReveal(autoHide, toolbarRef);
  const showPill = !autoHide || revealed || menu !== null;

  const closeMenu = useCallback(() => {
    setMenu(null);
    s.focus();
  }, [s]);
  const toggleMenu = (m: PillMenu) => setMenu((cur) => (cur === m ? null : m));

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  const pointerLocked = s.pointerLocked;
  const lockHinted = useRef(false);
  useEffect(() => {
    if (!pointerLocked || lockHinted.current) return;
    lockHinted.current = true;
    setToast(t("session.mouseLocked"));
  }, [pointerLocked]);

  useEffect(() => {
    if (s.appPopupBlocked) setToast(t("apps.blocked"));
  }, [s.appPopupBlocked]);

  const fullscreen = async () => {
    setMenu(null);
    await toggleFullscreen();
    s.focus();
  };

  const applyQuality = (patch: Partial<QualitySettings>) => {
    s.updateSettings({ ...s.settings, ...patch });
  };

  const st = s.stats;
  const live = s.state === "live";
  const detachedApp = s.application && s.isPopped(0);
  const rtt = st.rttMs != null ? Math.round(st.rttMs) : null;
  const pathText =
    st.direct === null
      ? live
        ? "QUIC"
        : sessionStateText(s)
      : st.direct
        ? rtt != null && rtt <= 5
          ? t("session.directLan")
          : t("session.directP2p")
        : t("session.relayed");

  const ratioLabel =
    s.scaleMode === "native"
      ? "1:1 原生"
      : s.settings.maxShort === 0
        ? "自适应 · 2x"
        : "自适应";

  const matchedPreset = matchPreset(s.settings);
  const bitrateLabel = matchedPreset
    ? `${presetName(matchedPreset)} ${Math.round(s.settings.bitrateKbps / 1000)}M`
    : fmtKbps(s.settings.bitrateKbps);

  const isSwFallback = !!(s.encoder && live && !s.encoder.hardware);

  return (
    <div className={`session-view ${immersive ? "immersive" : ""}`}>
      {autoHide && <div className="hot-edge" />}
      {autoHide && !showPill && <div className="pill-handle" aria-hidden="true" />}

      <header
        ref={toolbarRef}
        className={`toolbar neara-pill-toolbar ${showPill ? "revealed" : "pill-hidden"}`}
      >
        {/* 1. 连接状态与延迟（点击展开实时诊断浮层） */}
        <div className="menu-anchor">
          <button
            type="button"
            className={`pill-status-btn ${isSwFallback ? "sw-warn" : ""}`}
            aria-expanded={menu === "diag"}
            title="点击查看实时诊断指标"
            onClick={() => toggleMenu("diag")}
          >
            <span className={`pill-dot ${live ? (isSwFallback ? "warn" : "good") : "muted"}`} />
            <span>
              {live
                ? `${pathText}${rtt != null ? ` · ${rtt}ms` : ""}`
                : sessionStateText(s)}
            </span>
          </button>
          {menu === "diag" && (
            <Dropdown onClose={closeMenu} className="left pill-diag-menu">
              <div className="pill-diag-head">实时诊断</div>
              <div className="pill-diag-grid">
                <span className="pill-diag-k">连接路径</span>
                <span className="pill-diag-v">{pathText}</span>
                <span className="pill-diag-k">真实帧率</span>
                <span className="pill-diag-v">{Math.round(st.fps)} fps</span>
                <span className="pill-diag-k">实时码率</span>
                <span className="pill-diag-v">{fmtKbps(st.kbps)}</span>
                <span className="pill-diag-k">往返延迟</span>
                <span className="pill-diag-v">{rtt != null ? `${rtt} ms` : "—"}</span>
                <span className="pill-diag-k">解码耗时</span>
                <span className="pill-diag-v">{st.decodeMs > 0 ? `${st.decodeMs.toFixed(1)} ms` : "—"}</span>
                {st.width > 0 && (
                  <>
                    <span className="pill-diag-k">画面分辨率</span>
                    <span className="pill-diag-v">{st.width}×{st.height}</span>
                  </>
                )}
              </div>
              {s.encoder && live && (
                <div className={`pill-diag-enc ${s.encoder.hardware ? "hw" : "sw-warn"}`}>
                  {s.encoder.hardware ? <IconCpu size={13} /> : <IconWarn size={13} />}
                  <span>
                    {CODEC_LABEL[s.encoder.codec]} · {s.encoder.hardware ? t("session.hwEncoding") : t("session.swEncoding")}
                  </span>
                </div>
              )}
            </Dropdown>
          )}
        </div>

        <span className="pill-sep" aria-hidden="true" />

        {/* 2. 屏幕比例（含 2x Retina 开关） */}
        <div className="menu-anchor">
          <button
            type="button"
            className={`pill-menu-btn ${menu === "ratio" ? "on" : ""}`}
            aria-expanded={menu === "ratio"}
            onClick={() => toggleMenu("ratio")}
          >
            <span>{ratioLabel}</span>
            <ChevronDownIcon />
          </button>
          {menu === "ratio" && (
            <Dropdown onClose={closeMenu} className="pill-compact-menu">
              <div className="pill-menu-section">自适应（推荐）</div>
              <button
                type="button"
                className={`dd-item ${s.scaleMode === "fit" ? "active" : ""}`}
                onClick={() => {
                  s.setScaleMode("fit");
                  closeMenu();
                }}
              >
                匹配本机比例与窗口缩放
              </button>
              <label className="dd-item toggle">
                <span>2x Retina 原始分辨率</span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={s.settings.maxShort === 0}
                  onChange={(e) => applyQuality({ maxShort: e.target.checked ? 0 : 1080 })}
                />
              </label>
              <div className="dd-sep" />
              <div className="pill-menu-section">自带分辨率</div>
              <button
                type="button"
                className={`dd-item ${s.scaleMode === "native" ? "active" : ""}`}
                onClick={() => {
                  s.setScaleMode("native", 1);
                  closeMenu();
                }}
              >
                1:1 原生像素显示
              </button>
              <button
                type="button"
                className={`dd-item ${s.settings.maxShort === 1440 ? "active" : ""}`}
                onClick={() => {
                  applyQuality({ maxShort: 1440 });
                  closeMenu();
                }}
              >
                2560 × 1440 (1440p)
              </button>
              <button
                type="button"
                className={`dd-item ${s.settings.maxShort === 1080 ? "active" : ""}`}
                onClick={() => {
                  applyQuality({ maxShort: 1080 });
                  closeMenu();
                }}
              >
                1920 × 1080 (1080p)
              </button>
            </Dropdown>
          )}
        </div>

        {/* 3. FPS 帧率 */}
        <div className="menu-anchor">
          <button
            type="button"
            className={`pill-menu-btn ${menu === "fps" ? "on" : ""}`}
            aria-expanded={menu === "fps"}
            onClick={() => toggleMenu("fps")}
          >
            <span>{s.settings.fps} FPS</span>
            <ChevronDownIcon />
          </button>
          {menu === "fps" && (
            <Dropdown onClose={closeMenu} className="pill-fps-menu">
              {FPS_OPTIONS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`dd-item ${s.settings.fps === f ? "active" : ""}`}
                  onClick={() => {
                    applyQuality({ fps: f });
                    closeMenu();
                  }}
                >
                  {f} FPS{f === 60 ? "（推荐）" : ""}
                </button>
              ))}
            </Dropdown>
          )}
        </div>

        {/* 4. 码率 / 画质预设 */}
        <div className="menu-anchor">
          <button
            type="button"
            className={`pill-menu-btn ${menu === "bitrate" || menu === "quality" ? "on" : ""}`}
            aria-expanded={menu === "bitrate" || menu === "quality"}
            onClick={() => toggleMenu(menu === "quality" ? null : "bitrate")}
          >
            <span>{bitrateLabel}</span>
            <ChevronDownIcon />
          </button>
          {menu === "bitrate" && (
            <Dropdown onClose={closeMenu} className="pill-bitrate-menu">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`dd-item pill-preset-item ${matchedPreset === p.id ? "active" : ""}`}
                  onClick={() => {
                    s.updateSettings(presetSettings(p.id, s.settings.codec));
                    closeMenu();
                  }}
                >
                  <div className="pill-preset-title">
                    {presetName(p.id)} · {Math.round(p.settings.bitrateKbps / 1000)} Mbps
                  </div>
                  <div className="pill-preset-sub">{presetDesc(p.id)}</div>
                </button>
              ))}
              <div className="dd-sep" />
              <button
                type="button"
                className="dd-item"
                onClick={() => setMenu("quality")}
              >
                高级画质与编码设置…
              </button>
            </Dropdown>
          )}
          {menu === "quality" && <QualityPanel s={s} onClose={closeMenu} />}
        </div>

        <span className="pill-sep" aria-hidden="true" />

        {/* 5. 纯色线性声音图标 */}
        <button
          type="button"
          className={`pill-icon-btn ${s.audioEnabled ? "" : "muted-off"}`}
          title={s.audioEnabled ? "静音" : "开启声音"}
          aria-label={s.audioEnabled ? "静音" : "开启声音"}
          onClick={() => s.setAudioEnabled(!s.audioEnabled)}
        >
          <SoundIcon muted={!s.audioEnabled} />
        </button>

        {/* 6. 纯色线性图钉图标 */}
        <button
          type="button"
          className={`pill-icon-btn ${pinned ? "pinned" : ""}`}
          title={pinned ? "取消固定（移出顶部自动收起）" : "固定顶部胶囊"}
          aria-label="固定顶部栏"
          aria-pressed={pinned}
          onClick={() => setPinned((p) => !p)}
        >
          <PinIcon />
        </button>

        {/* 7. 纯色线性全屏图标 */}
        <button
          type="button"
          className={`pill-icon-btn ${immersive ? "pinned" : ""}`}
          title={immersive ? "退出全屏" : "全屏 (Ctrl+Alt+Enter / F11)"}
          aria-label={immersive ? "退出全屏" : "全屏"}
          onClick={() => void fullscreen()}
        >
          <FullscreenIcon />
        </button>

        {/* 8. 红色圆形挂断按钮 */}
        <button
          type="button"
          className="pill-hangup-btn"
          title="断开远控"
          aria-label="断开远控"
          onClick={() => closeTab(s.id)}
        >
          <HangupIcon />
        </button>
      </header>

      <div
        className={`stage ${dropping ? "dropping" : ""}`}
        onDragOver={(e) => {
          if (api.kind !== "web" || !live || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          if (!s.clipboardSync) {
            e.dataTransfer.dropEffect = "none";
            return;
          }
          e.dataTransfer.dropEffect = "copy";
          if (!dropping) setDropping(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDropping(false);
        }}
        onDrop={(e) => {
          if (api.kind !== "web" || !live) return;
          e.preventDefault();
          setDropping(false);
          if (!s.clipboardSync) return;
          const files = LocalFiles.fromDataTransfer(e.dataTransfer);
          if (files && s.offerFiles(files)) setToast(t("session.filesOffered"));
        }}
      >
        {!s.application ? <CanvasHost s={s} interactive={live} /> : live && (
          !s.appWindow ? <ApplicationPicker s={s} /> : detachedApp ? <DetachedApplication s={s} /> : (
            <>
              <CanvasHost s={s} interactive={s.appInteractive} />
              <ApplicationStatus s={s} />
            </>
          )
        )}
        {dropping && <div className="drop-hint">{t("session.dropFiles")}</div>}

        {!live && <SessionOverlay key={s.state} s={s} />}

        {s.notice && (
          <button className="notice" onClick={() => { s.dismissNotice(); s.focus(); }}>
            <IconWarn size={16} />
            <span>{noticeText(s.notice, s.hostPlatform)}</span>
          </button>
        )}
        {live && s.gamePaused && <div className="lock-hint">{t("session.clickToLock")}</div>}
        {s.remoteFiles && (
          <div className="files-bar">
            <span className="files-bar-text">
              {s.download
                ? t("session.downloading", {
                    pct: s.download.total > 0 ? Math.floor((s.download.done * 100) / s.download.total) : 0,
                  })
                : t("session.remoteFiles", {
                    n: s.remoteFiles.items.length,
                    names: s.remoteFiles.items
                      .slice(0, 3)
                      .map((i) => i.path[0])
                      .join("、")
                      .concat(s.remoteFiles.items.length > 3 ? "…" : ""),
                  })}
            </span>
            <button className="primary-btn small" disabled={s.download !== null} onClick={() => void s.downloadRemoteFiles()}>
              {t("session.download")}
            </button>
            <button className="ghost-btn small" disabled={s.download !== null} onClick={() => s.dismissRemoteFiles()}>
              ✕
            </button>
          </div>
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </div>
  );
}

function Dropdown({ children, onClose, className = "" }: { children: ReactNode; onClose: () => void; className?: string }) {
  return (
    <Popover className={`dropdown ${className}`} onClose={onClose}>
      {children}
    </Popover>
  );
}
