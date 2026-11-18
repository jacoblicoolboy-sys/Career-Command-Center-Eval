import { useEffect, useState, type ReactNode } from "react";

function goToLogin() {
  const next = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.replace(`/login?next=${encodeURIComponent(next)}`);
}

/** 生产环境由服务端拦截所有请求；这道检查同时覆盖 Vite 开发环境和失效会话。 */
export default function PlatformAuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<"checking" | "ok" | "error">("checking");

  useEffect(() => {
    let alive = true;
    fetch("/api/platform-auth/session", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json() as { authenticated?: boolean };
        if (!alive) return;
        if (data.authenticated) setStatus("ok");
        else goToLogin();
      })
      .catch(() => {
        if (alive) setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (status === "ok") return children;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-6 text-sm text-dim">
      {status === "checking" ? "正在验证平台访问状态…" : "暂时无法验证登录状态，请刷新页面重试。"}
    </div>
  );
}
