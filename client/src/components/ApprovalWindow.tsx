import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { IconShieldCheck } from "./Icons";

interface PendingApproval {
  id: number;
  name: string;
  safety: string;
  terminal: boolean;
  application: boolean;
  viewOnly: boolean;
  timeoutSecs: number;
}

type ApprovalDecision = "allowOnce" | "allowAndTrust" | "deny";

export function ApprovalWindow() {
  const [req, setReq] = useState<PendingApproval | null>(null);
  const [remaining, setRemaining] = useState<number>(45);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void invoke<PendingApproval | null>("pending_approval").then((initial) => {
      if (!active) return;
      setReq(initial);
      if (initial) setRemaining(initial.timeoutSecs);
    });
    const unlistenPromise = listen<PendingApproval | null>("approval-changed", (ev) => {
      if (!active) return;
      setReq(ev.payload);
      setBusy(false);
      if (ev.payload) setRemaining(ev.payload.timeoutSecs);
    });
    return () => {
      active = false;
      void unlistenPromise.then((u) => u());
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    setRemaining(req.timeoutSecs);
    const timer = window.setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [req?.id, req?.timeoutSecs]);

  const reply = async (decision: ApprovalDecision) => {
    if (!req || busy) return;
    setBusy(true);
    try {
      await invoke("respond_approval", { id: req.id, decision });
    } catch {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void reply("deny");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [req, busy]);

  if (!req) {
    return (
      <div className="approval-shell" data-tauri-drag-region>
        <p className="approval-empty">正在等待连接请求…</p>
      </div>
    );
  }

  const modeLabel = req.terminal
    ? "远程终端"
    : req.application
      ? "单窗口控制"
      : req.viewOnly
        ? "仅观看屏幕"
        : "远程桌面控制";
  const pct = Math.max(0, Math.min(100, (remaining / Math.max(1, req.timeoutSecs)) * 100));

  return (
    <div className="approval-shell">
      <div className="approval-head" data-tauri-drag-region>
        <span className="approval-icon">
          <IconShieldCheck size={20} />
        </span>
        <div className="approval-titles" data-tauri-drag-region>
          <h1 className="approval-title">收到远程连接请求</h1>
          <p className="approval-sub">Neara · {remaining} 秒后自动拒绝</p>
        </div>
      </div>

      <div className="approval-body">
        <div className="approval-peer">
          <span className="approval-peer-name ellipsis" title={req.name}>
            {req.name}
          </span>
          <span className="approval-mode-pill">{modeLabel}</span>
        </div>
        <p className="approval-meta">
          请求接入本机，端到端安全码：<strong>{req.safety}</strong>
        </p>
        <div className="approval-progress" aria-hidden="true">
          <div className="approval-progress-bar" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="approval-actions">
        <button
          type="button"
          className="neara-card-btn secondary"
          disabled={busy}
          onClick={() => void reply("deny")}
        >
          拒绝
        </button>
        <button
          type="button"
          className="neara-card-btn secondary"
          disabled={busy}
          onClick={() => void reply("allowOnce")}
        >
          仅本次允许
        </button>
        <button
          type="button"
          className="neara-card-btn primary"
          disabled={busy}
          onClick={() => void reply("allowAndTrust")}
        >
          允许并记住
        </button>
      </div>
    </div>
  );
}
