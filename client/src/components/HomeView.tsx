// Neara v2 主页：1:1 复刻极光毛玻璃样板（极简无重复 Logo 侧边栏 + 3 列 1:1 方形毛玻璃设备卡 + 通透底部状态栏）
import { useEffect, useState } from "react";
import { api, type AccountDevice, type AccountState, type HostState, type SavedDevice } from "../lib/api";
import { fmtCode, forgetDevice, hostAction, openSession } from "../lib/actions";
import { bestCodec } from "../lib/codec";
import { deviceTitle } from "../lib/devices";
import { useT, type MsgKey } from "../lib/i18n";
import { problemText } from "../lib/messages";
import { presetSettings } from "../lib/presets";
import { store, useStore } from "../lib/store";
import { ConnectCard } from "./ConnectCard";
import {
  IconCheck,
  IconCopy,
  IconInfo,
  IconMonitor,
  IconRefresh,
  IconSettings,
  IconShieldCheck,
  IconWarn,
} from "./Icons";
import { PairingCode } from "./PairingCode";

type HomeNav = "devices" | "assist" | "account";

function DeviceGlyph({ os }: { os?: string }) {
  const lower = (os || "").toLowerCase();
  if (lower.includes("win")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M2 20h20" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

function DotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="12" cy="19" r="1.5" />
    </svg>
  );
}

function LinkGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function HomeView() {
  const host = useStore((s) => s.host);
  const app = useStore((s) => s.app);
  const savedDevices = useStore((s) => s.devices);
  const activeSessions = useStore((s) => s.sessions);
  const showHost = !!api.host && (host === null || host.available);
  const [nav, setNav] = useState<HomeNav>("devices");
  const [account, setAccount] = useState<AccountState | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [copiedSelf, setCopiedSelf] = useState(false);
  const [cardMenu, setCardMenu] = useState<string | null>(null);

  useEffect(() => {
    if (!cardMenu) return;
    const close = () => setCardMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [cardMenu]);

  const refreshAccount = async (doSync: boolean) => {
    if (!api.account) return;
    setSyncing(true);
    try {
      const next = doSync ? await api.account.sync() : await api.account.state();
      setAccount(next);
    } catch {
      try {
        setAccount(await api.account.state());
      } catch {
        // ignore
      }
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!api.account) return;
    void refreshAccount(false).then(() => {
      void api.account?.state().then((st) => {
        if (st.loggedIn) void refreshAccount(true);
      });
    });
    const timer = window.setInterval(() => {
      void api.account?.state().then((st) => {
        setAccount(st);
      });
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const connectOneClick = (dev: AccountDevice) => {
    if (!dev.controlCode) return;
    const st = store.get();
    const codec = bestCodec(st.decoders);
    const quality = presetSettings(st.draft.preset, codec);
    void openSession(dev.controlCode, quality);
  };

  const connectSaved = (dev: SavedDevice) => {
    const st = store.get();
    const codec = bestCodec(st.decoders);
    const quality = dev.quality ?? presetSettings(st.draft.preset, codec);
    void openSession(dev.code, quality);
  };

  const removeAccountDevice = async (deviceId: string) => {
    if (!api.account) return;
    try {
      setAccount(await api.account.removeDevice(deviceId));
    } catch {
      // ignore
    }
  };

  const copySelfCode = async () => {
    const code = host?.code;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedSelf(true);
      window.setTimeout(() => setCopiedSelf(false), 1600);
    } catch {
      // ignore
    }
  };

  const status = hostStatus(host);
  const accountDevices = account?.devices ?? [];
  const remoteAccountDevices = accountDevices.filter((d) => d.deviceId !== account?.deviceId);
  const accountCodes = new Set(accountDevices.map((d) => d.controlCode).filter(Boolean));
  const extraSavedDevices = savedDevices.filter((d) => d.code !== host?.code && !accountCodes.has(d.code));
  const onlineCount = accountDevices.filter((d) => d.online).length;

  return (
    <div className="neara-shell">
      <div className="neara-body">
        <aside className="neara-sidebar">
          <nav className="neara-nav" aria-label="主导航">
            <button
              type="button"
              className={`neara-nav-item ${nav === "devices" ? "active" : ""}`}
              onClick={() => setNav("devices")}
            >
              <IconMonitor size={16} />
              <span>我的设备</span>
            </button>
            <button
              type="button"
              className={`neara-nav-item ${nav === "assist" ? "active" : ""}`}
              onClick={() => setNav("assist")}
            >
              <LinkGlyph />
              <span>临时协助码</span>
            </button>
            {api.account && (
              <button
                type="button"
                className={`neara-nav-item ${nav === "account" ? "active" : ""}`}
                onClick={() => setNav("account")}
              >
                <IconInfo size={16} />
                <span>账号与互信</span>
                {account?.loggedIn && onlineCount > 0 && <span className="neara-nav-badge">{onlineCount}</span>}
              </button>
            )}
            <button
              type="button"
              className="neara-nav-item"
              onClick={() => store.openSettings()}
            >
              <IconSettings size={16} />
              <span>完整设置</span>
            </button>
          </nav>

          <button
            type="button"
            className="neara-account-chip"
            onClick={() => setNav("account")}
            title={account?.loggedIn ? "查看账号与自动互信状态" : "登录账号开启一键免密直连"}
          >
            <span className="neara-avatar">
              {(account?.loggedIn ? account.username : app?.hostname || "N").slice(0, 1).toUpperCase()}
            </span>
            <span className="neara-account-meta">
              <span className="neara-account-name ellipsis">
                {account?.loggedIn ? account.username : "未登录账号"}
              </span>
              <span className="neara-account-sub ellipsis">
                {account?.loggedIn ? "同账号自动互信 · 免密" : "点击登录同步设备"}
              </span>
            </span>
          </button>
        </aside>

        <main className="neara-main">
          {nav === "devices" && (
            <div className="neara-pane">
              <header className="neara-pane-head">
                <div>
                  <h1 className="neara-pane-title">我的设备</h1>
                  <p className="neara-pane-sub">
                    原生 QUIC 每帧独立流 · 物理 LAN 优先 · 同账号一键免密直连
                  </p>
                </div>
                <div className="neara-pane-actions">
                  <button
                    type="button"
                    className="neara-glass-btn"
                    onClick={() => setNav("assist")}
                  >
                    <LinkGlyph />
                    <span>发起临时协助</span>
                  </button>
                  {api.account && (
                    <button
                      type="button"
                      className="neara-glass-btn icon"
                      disabled={syncing}
                      title="刷新同账号设备与公钥互信"
                      onClick={() => void refreshAccount(true)}
                    >
                      <IconRefresh size={15} />
                    </button>
                  )}
                </div>
              </header>

              {showHost && host && <HostAlerts host={host} />}

              <div className="neara-card-grid">
                {remoteAccountDevices.map((dev) => (
                  <article key={dev.deviceId} className="neara-device-card">
                    <div className="neara-card-top">
                      <span className="neara-card-icon">
                        <DeviceGlyph os={dev.os} />
                      </span>
                      <div className="neara-card-top-right">
                        <span className={`neara-dot ${dev.online ? "online" : "offline"}`} title={dev.online ? "在线" : "离线"} />
                        <button
                          type="button"
                          className="neara-card-menu-btn"
                          title="管理设备"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardMenu(cardMenu === dev.deviceId ? null : dev.deviceId);
                          }}
                        >
                          <DotsIcon />
                        </button>
                      </div>
                    </div>
                    {cardMenu === dev.deviceId && (
                      <div className="neara-card-dropdown" onClick={(e) => e.stopPropagation()}>
                        {dev.controlCode && (
                          <button
                            type="button"
                            className="neara-card-dd-item"
                            onClick={() => {
                              setCardMenu(null);
                              void navigator.clipboard.writeText(dev.controlCode);
                            }}
                          >
                            复制控制码
                          </button>
                        )}
                        <button
                          type="button"
                          className="neara-card-dd-item danger"
                          onClick={() => {
                            setCardMenu(null);
                            void removeAccountDevice(dev.deviceId);
                          }}
                        >
                          移除设备
                        </button>
                      </div>
                    )}
                    <div className="neara-card-mid">
                      <h3 className="neara-card-name ellipsis" title={dev.name}>
                        {dev.name}
                      </h3>
                      <p className="neara-card-meta ellipsis">
                        {dev.os || "Desktop"} · {dev.controlCode ? fmtCode(dev.controlCode) : "待上线"}
                      </p>
                      <span className={`neara-tag-pill ${dev.online ? "good" : ""}`}>
                        {dev.lanIps.length > 0
                          ? `LAN · ${dev.lanIps[0]}`
                          : dev.online
                            ? "QUIC 免密就绪"
                            : "当前离线"}
                      </span>
                    </div>
                    <div className="neara-card-foot">
                      <button
                        type="button"
                        className="neara-card-btn primary"
                        disabled={!dev.controlCode}
                        onClick={() => connectOneClick(dev)}
                      >
                        连接
                      </button>
                    </div>
                  </article>
                ))}

                {showHost && (
                  <article className="neara-device-card is-self">
                    <div className="neara-card-top">
                      <span className="neara-card-icon">
                        <DeviceGlyph os="macOS" />
                      </span>
                      <div className="neara-card-top-right">
                        <span className="neara-self-pill">本机</span>
                        <button
                          type="button"
                          className="neara-card-menu-btn"
                          title="管理本机"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCardMenu(cardMenu === "__self__" ? null : "__self__");
                          }}
                        >
                          <DotsIcon />
                        </button>
                      </div>
                    </div>
                    {cardMenu === "__self__" && (
                      <div className="neara-card-dropdown" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="neara-card-dd-item"
                          onClick={() => {
                            setCardMenu(null);
                            void copySelfCode();
                          }}
                        >
                          复制本机 ID
                        </button>
                        <button
                          type="button"
                          className="neara-card-dd-item"
                          onClick={() => {
                            setCardMenu(null);
                            store.openSettings();
                          }}
                        >
                          本机被控设置
                        </button>
                      </div>
                    )}
                    <div className="neara-card-mid">
                      <h3 className="neara-card-name ellipsis" title={app?.hostname || "本机"}>
                        {app?.hostname || "本机"}
                      </h3>
                      <p className="neara-card-meta ellipsis">
                        {host?.code ? `本机 · ${fmtCode(host.code)}` : "连接中…"}
                      </p>
                      <span className="neara-tag-pill">零拷贝 · 2x HiDPI</span>
                    </div>
                    <div className="neara-card-foot">
                      <button
                        type="button"
                        className="neara-card-btn secondary"
                        disabled={!host?.code}
                        onClick={() => void copySelfCode()}
                      >
                        {copiedSelf ? "已复制本机 ID" : "复制本机 ID"}
                      </button>
                    </div>
                  </article>
                )}

                {extraSavedDevices.map((dev) => {
                  const isOnline = activeSessions.some((x) => x.code === dev.code && x.state === "live");
                  return (
                    <article key={dev.code} className="neara-device-card">
                      <div className="neara-card-top">
                        <span className="neara-card-icon">
                          <DeviceGlyph os={dev.os} />
                        </span>
                        <div className="neara-card-top-right">
                          <span className={`neara-dot ${isOnline ? "online" : "offline"}`} title={isOnline ? "在线" : "已保存"} />
                          <button
                            type="button"
                            className="neara-card-menu-btn"
                            title="管理设备"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCardMenu(cardMenu === dev.code ? null : dev.code);
                            }}
                          >
                            <DotsIcon />
                          </button>
                        </div>
                      </div>
                      {cardMenu === dev.code && (
                        <div className="neara-card-dropdown" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="neara-card-dd-item"
                            onClick={() => {
                              setCardMenu(null);
                              void navigator.clipboard.writeText(dev.code);
                            }}
                          >
                            复制控制码
                          </button>
                          <button
                            type="button"
                            className="neara-card-dd-item danger"
                            onClick={() => {
                              setCardMenu(null);
                              void forgetDevice(dev.code);
                            }}
                          >
                            移除设备
                          </button>
                        </div>
                      )}
                      <div className="neara-card-mid">
                        <h3 className="neara-card-name ellipsis" title={deviceTitle(dev)}>
                          {deviceTitle(dev)}
                        </h3>
                        <p className="neara-card-meta ellipsis">
                          {dev.os || "Desktop"} · {fmtCode(dev.code)}
                        </p>
                        <span className={`neara-tag-pill ${isOnline ? "good" : ""}`}>
                          {isOnline ? "QUIC 在线" : "已保存设备"}
                        </span>
                      </div>
                      <div className="neara-card-foot">
                        <button
                          type="button"
                          className="neara-card-btn primary"
                          onClick={() => connectSaved(dev)}
                        >
                          连接
                        </button>
                      </div>
                    </article>
                  );
                })}

                {!account?.loggedIn && api.account && (
                  <article className="neara-device-card is-cta">
                    <div className="neara-card-top">
                      <span className="neara-card-icon">
                        <IconShieldCheck size={20} />
                      </span>
                    </div>
                    <div className="neara-card-mid">
                      <h3 className="neara-card-name">登录账号同步设备</h3>
                      <p className="neara-card-meta">
                        登录后自动同步同账号设备并完成端到端公钥互信，点击卡片 2 秒免密直连。
                      </p>
                    </div>
                    <div className="neara-card-foot">
                      <button
                        type="button"
                        className="neara-card-btn primary"
                        onClick={() => setNav("account")}
                      >
                        登录 / 注册
                      </button>
                    </div>
                  </article>
                )}
              </div>
            </div>
          )}

          {nav === "assist" && (
            <div className="neara-pane">
              <div className={`home-inner ${showHost ? "with-host" : "controller-only"}`}>
                <ConnectCard />
                {showHost && <ThisDevice host={host} />}
              </div>
            </div>
          )}

          {nav === "account" && api.account && (
            <div className="neara-pane">
              <AccountPanel
                account={account}
                syncing={syncing}
                onChanged={setAccount}
                onSync={() => void refreshAccount(true)}
              />
            </div>
          )}
        </main>
      </div>

      <footer className="neara-statusbar">
        <div className="neara-status-left">
          <span className={`neara-dot ${status.tone === "good" ? "online" : "offline"}`} />
          <span>QUIC 中继{status.tone === "good" ? "已就绪" : "连接中"}</span>
          <span className="neara-sep">·</span>
          <span className="neara-status-highlight">
            {account?.loggedIn
              ? `账号 ${account.username} 已连接（${onlineCount} 台在线 · 公钥自动互信）`
              : "未登录账号（可使用临时协助码连接）"}
          </span>
        </div>
        {host?.code && (
          <button type="button" className="neara-status-code" onClick={() => void copySelfCode()}>
            本机 {fmtCode(host.code)} · {copiedSelf ? "已复制" : "点击复制"}
          </button>
        )}
      </footer>
    </div>
  );
}

function AccountPanel({
  account,
  syncing,
  onChanged,
  onSync,
}: {
  account: AccountState | null;
  syncing: boolean;
  onChanged: (next: AccountState) => void;
  onSync: () => void;
}) {
  const [server, setServer] = useState(account?.server || "");
  const [username, setUsername] = useState(account?.username || "");
  const [password, setPassword] = useState("");
  const [registerMode, setRegisterMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (account?.server) setServer(account.server);
    if (account?.username) setUsername(account.username);
  }, [account?.server, account?.username]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!api.account) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.account.login(server, username, password, registerMode);
      setPassword("");
      onChanged(next);
    } catch (err) {
      setError(typeof err === "string" ? err : err instanceof Error ? err.message : "登录失败");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    if (!api.account) return;
    setBusy(true);
    try {
      onChanged(await api.account.logout());
    } finally {
      setBusy(false);
    }
  };

  const removeDev = async (deviceId: string) => {
    if (!api.account) return;
    try {
      onChanged(await api.account.removeDevice(deviceId));
    } catch (err) {
      setError(typeof err === "string" ? err : "移除设备失败");
    }
  };

  if (account?.loggedIn) {
    return (
      <section className="card neara-account-card">
        <header className="card-head">
          <h2 className="card-title">
            <IconShieldCheck size={20} />
            已登录账号：{account.username}
          </h2>
          <div className="neara-pane-actions">
            <button type="button" className="ghost-btn small" disabled={syncing} onClick={onSync}>
              立即同步互信
            </button>
            <button type="button" className="danger-ghost small" disabled={busy} onClick={() => void logout()}>
              退出登录
            </button>
          </div>
        </header>
        <p className="field-hint">
          账号服务：{account.server} · 本机 ID：{account.deviceId}
        </p>
        {account.lastError && <p className="field-error">{account.lastError}</p>}
        {error && <p className="field-error">{error}</p>}
        <div className="neara-bound-list">
          {account.devices.map((d) => (
            <div key={d.deviceId} className="neara-bound-row">
              <div>
                <strong>{d.name}</strong>
                {d.deviceId === account.deviceId && <span className="neara-self-pill">本机</span>}
                <div className="field-hint">
                  {d.os} · 控制码 {d.controlCode ? fmtCode(d.controlCode) : "—"} ·{" "}
                  {d.lanIps.length > 0 ? `LAN: ${d.lanIps.join(", ")}` : "未上报 LAN"}
                </div>
              </div>
              {d.deviceId !== account.deviceId && (
                <button
                  type="button"
                  className="ghost-btn small"
                  onClick={() => void removeDev(d.deviceId)}
                >
                  移除
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="card neara-account-card">
      <header className="card-head">
        <h2 className="card-title">
          <IconShieldCheck size={20} />
          {registerMode ? "注册 Neara 账号" : "登录 Neara 账号"}
        </h2>
        <button
          type="button"
          className="ghost-btn small"
          onClick={() => {
            setRegisterMode(!registerMode);
            setError(null);
          }}
        >
          {registerMode ? "已有账号？去登录" : "首次使用？注册新账号"}
        </button>
      </header>
      <p className="field-hint">
        登录同一账号后，所有在线设备会自动上报物理 LAN 地址并完成端到端公钥互信，点击设备卡片即可免密直连。
      </p>
      <form className="neara-account-form" onSubmit={(e) => void submit(e)}>
        <label className="neara-field">
          <span>账号服务器地址</span>
          <input
            type="text"
            value={server}
            onChange={(e) => setServer(e.target.value)}
            placeholder="http://your-server:8443"
            required
          />
        </label>
        <label className="neara-field">
          <span>用户名</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="3~32 位字母数字"
            required
          />
        </label>
        <label className="neara-field">
          <span>密码</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="至少 6 位"
            required
          />
        </label>
        {error && <p className="field-error">{error}</p>}
        <button type="submit" className="primary-btn" disabled={busy}>
          {busy ? "处理中…" : registerMode ? "注册并同步设备" : "登录并同步设备"}
        </button>
      </form>
    </section>
  );
}

type Tone = "good" | "warn" | "bad" | "muted";

function hostStatus(h: HostState | null): { tone: Tone; label: MsgKey } {
  if (!h) return { tone: "muted", label: "host.status.starting" };
  if (h.runtime === "stopped") return { tone: "bad", label: "host.status.stopped" };
  if (h.runtime === "starting") return { tone: "warn", label: "host.status.starting" };
  if (h.runtime === "elsewhere") return { tone: "muted", label: "host.status.elsewhere" };
  if (h.server.state === "connected" && h.code) return { tone: "good", label: "host.status.online" };
  if (h.server.state === "disconnected") return { tone: "bad", label: "host.status.offline" };
  return { tone: "warn", label: "host.status.connecting" };
}

function ThisDevice({ host }: { host: HostState | null }) {
  const t = useT();
  const name = useStore((s) => s.app?.hostname);
  const status = hostStatus(host);
  const running = host?.runtime === "running";
  return (
    <section className="card host-card" aria-labelledby="host-title">
      <header className="card-head">
        <h2 id="host-title" className="card-title"><IconMonitor size={21} />{t("host.title")}</h2>
        <span className={`status-pill ${status.tone}`}><span className="dot" />{t(status.label)}</span>
      </header>
      {name && <p className="host-name ellipsis" title={name}>{name}</p>}
      {running && host.controllers.length > 0 && <Controllers host={host} />}
      {host && <HostAlerts host={host} />}
      {running && <Codes host={host} />}
      {running && host.controllers.length === 0 && (
        <p className="card-foot"><IconShieldCheck size={17} />{t("host.share")}</p>
      )}
    </section>
  );
}

function HostAlerts({ host }: { host: HostState }) {
  const t = useT();
  return (
    <>
      {host.runtime === "stopped" && (
        <div className="alert bad" role="alert">
          <IconWarn size={16} />
          <span className="alert-text">{t("host.stopped")}</span>
          <button className="primary-btn small" onClick={() => hostAction({ cmd: "startService" })}>
            {t("host.startService")}
          </button>
        </div>
      )}
      {host.runtime === "starting" && (
        <div className="alert" role="status">
          <span className="spinner tiny" />
          <span className="alert-text">{t("host.starting")}</span>
        </div>
      )}
      {host.runtime === "elsewhere" && (
        <div className="alert" role="status">
          <IconInfo size={16} />
          <span className="alert-text">{t("host.elsewhere")}</span>
        </div>
      )}
      {host.permissions && (
        <div className="alert warn stack" role="alert">
          <div className="alert-title">
            <IconWarn size={16} />
            {t("host.perm.title")}
          </div>
          {host.permissions.screen && (
            <div className="alert-row">
              <span>{t("host.perm.screen")}</span>
              <button className="ghost-btn small" onClick={() => hostAction({ cmd: "openPermission", pane: "screen" })}>
                {t("host.perm.open")}
              </button>
            </div>
          )}
          {host.permissions.input && (
            <div className="alert-row">
              <span>{t("host.perm.input")}</span>
              <button className="ghost-btn small" onClick={() => hostAction({ cmd: "openPermission", pane: "input" })}>
                {t("host.perm.open")}
              </button>
            </div>
          )}
        </div>
      )}
      {host.windowsToGo && (
        <div className="alert warn">
          <IconWarn size={16} />
          <span className="alert-text">{t("host.windowsToGo")}</span>
        </div>
      )}
    </>
  );
}

function Codes({ host }: { host: HostState }) {
  const t = useT();
  const { code, pairing } = host;
  const [copied, setCopied] = useState<"code" | "pairing" | "failed" | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (what: "code" | "pairing") => {
    const value = host[what];
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div className="codes">
      <div className="code-main">
        <div className="code-label">
          <span>{t("host.code")}</span>
          <button className="icon-btn" title={t("host.newCode")} aria-label={t("host.newCode")} disabled={!code}
            onClick={() => store.setConfirm({ kind: "newCode" })}><IconRefresh size={16} /></button>
        </div>
        <button className="big-code" title={t("host.clickToCopy")} disabled={!code} onClick={() => copy("code")}>
          <span>{code ? fmtCode(code) : "––– –––"}</span>
          <span className="copy-action" aria-label={t("host.copyCode")}>
            {copied === "code" ? <IconCheck size={17} /> : <IconCopy size={17} />}
            {t(copied === "code" ? "common.copied" : "common.copy")}
          </span>
        </button>
        {!code && host.server.state === "disconnected" && <p className="field-error">{problemText(host.server.reason)}</p>}
      </div>
      {host.pairingLocked ? (
        <div className="alert warn" role="alert">
          <IconWarn size={16} />
          <span className="alert-text">{t("host.pairingLocked")}</span>
          <button className="ghost-btn small" onClick={() => hostAction({ cmd: "newPairing" })}>
            {t("host.pairingLockedAction")}
          </button>
        </div>
      ) : pairing && (
        <details className="neara-unattended-pairing">
          <summary className="neara-unattended-summary">无人值守 / 锁屏配对码（仅锁屏无人点击弹窗时使用）</summary>
          <div className="pairing-row">
            <div className="code-label">
              <span>{t("host.pairing")}</span><span className="field-hint">{t("host.pairingHint")}</span>
            </div>
            <div className="pairing-actions">
              <PairingCode value={pairing} />
              <button className="icon-btn" title={t("host.copyPairing")} aria-label={t("host.copyPairing")} onClick={() => copy("pairing")}>
                {copied === "pairing" ? <IconCheck size={17} /> : <IconCopy size={17} />}
              </button>
              <button className="icon-btn" title={t("host.newPairing")} aria-label={t("host.newPairing")}
                onClick={() => hostAction({ cmd: "newPairing" })}><IconRefresh size={17} /></button>
            </div>
          </div>
        </details>
      )}
      <span role="status" className={copied === "failed" ? "field-error" : "visually-hidden"}>
        {copied && t(copied === "failed" ? "common.copyFailed" : "common.copied")}
      </span>
    </div>
  );
}

function Controllers({ host }: { host: HostState }) {
  const t = useT();
  const list = host.controllers;
  return (
    <div className="controllers" role="status">
      <div className="controllers-head">
        <span className="dot live-ring" />
        <span className="controllers-title">{t("host.controlledBy", { n: list.length })}</span>
        <button className="danger-ghost small" onClick={() => hostAction({ cmd: "kickAll" })}>
          {t("host.kickAll")}
        </button>
      </div>
      <ul className="controller-list">
        {list.map((c) => (
          <li key={c.id} className="controller">
            <span className="avatar small">{(c.name || "?").slice(0, 1).toUpperCase()}</span>
            <span className="controller-meta">
              <span className="controller-name">
                <span className="ellipsis">{c.name || t("host.unknownDevice")}</span>
                {c.terminal && <span className="badge">{t("host.viaTerminal")}</span>}
                {c.application && <span className="badge">{t("connect.application")}</span>}
                {c.viewOnly && <span className="badge">{t("connect.viewOnly")}</span>}
              </span>
              <span className="controller-sub">
                {c.ip}
                {c.safety && (
                  <span title={t("host.safetyHint")}>
                    {" · "}
                    {t("host.safety", { code: c.safety })}
                  </span>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
