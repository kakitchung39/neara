import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// 最先应用外观（浅色 / 深色），第一帧就是对的颜色
import "./lib/theme";
import "./styles.css";

const root = createRoot(document.getElementById("root")!);
const isApprovalWindow = new URLSearchParams(window.location.search).get("approval") === "1";

if (isApprovalWindow) {
  void import("./components/ApprovalWindow").then(({ ApprovalWindow }) => {
    root.render(
      <StrictMode>
        <ApprovalWindow />
      </StrictMode>,
    );
  });
} else {
  void Promise.all([import("./App"), import("./lib/store")]).then(([{ App }, { store }]) => {
    // 仅开发模式：方便用 DevTools / 自动化脚本查看会话状态（例如测量音画同步）
    if (import.meta.env.DEV) Object.assign(window, { __airhand: { store } });
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
