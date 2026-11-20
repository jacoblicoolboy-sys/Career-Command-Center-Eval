import { useState, type FormEvent } from "react";

/**
 * 前端密码登录页。
 * 预览环境可能由静态服务器托管所有非 /api 路径（服务端 GET /login 不可达），
 * 因此这里直接渲染表单并走 /api/platform-auth/login，绝不再跳回服务端 /login，避免死循环。
 */
export default function Login() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/platform-auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password }),
      });
      const data = await response.json() as { ok?: boolean; error?: string };
      if (response.ok && data.ok) {
        const params = new URLSearchParams(window.location.search);
        const next = params.get("next") || "/";
        window.location.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
        return;
      }
      setError(data.error || "登录失败，请重试");
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "#101419", color: "#e8edf2", fontFamily: '"Segoe UI","Microsoft YaHei",system-ui,sans-serif' }}>
      <main style={{ width: "100%", maxWidth: 400, border: "1px solid #2b3540", background: "#171d24", padding: 32, borderRadius: 16 }}>
        <div style={{ width: 42, height: 42, display: "grid", placeItems: "center", border: "1px solid #2f7f73", borderRadius: 11, color: "#72c7b7", fontSize: 20, fontWeight: 700, marginBottom: 22 }}>C</div>
        <h1 style={{ fontSize: 23, margin: "0 0 8px" }}>职业作战指挥台</h1>
        <p style={{ color: "#96a3af", lineHeight: 1.7, fontSize: 14, margin: "0 0 24px" }}>这是私人工作台，请输入访问密码后继续。</p>
        {error && <div role="alert" style={{ padding: "10px 12px", marginBottom: 16, border: "1px solid #75483f", background: "#2b1d1b", color: "#efad9d", borderRadius: 8, fontSize: 13 }}>{error}</div>}
        <form onSubmit={onSubmit}>
          <label htmlFor="password" style={{ display: "block", color: "#b9c4cd", fontSize: 13, marginBottom: 8 }}>访问密码</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ width: "100%", height: 46, border: "1px solid #34414d", borderRadius: 9, background: "#10161c", color: "#f3f6f8", padding: "0 13px", fontSize: 16, outline: "none", boxSizing: "border-box" }}
          />
          <button
            type="submit"
            disabled={loading}
            style={{ width: "100%", height: 46, marginTop: 16, border: 0, borderRadius: 9, background: "#66b7a5", color: "#0d1a17", fontWeight: 700, fontSize: 15, cursor: "pointer", opacity: loading ? 0.6 : 1 }}
          >
            {loading ? "验证中…" : "进入工作台"}
          </button>
        </form>
        <p style={{ textAlign: "center", color: "#65737f", fontSize: 12, margin: "20px 0 0" }}>登录状态在当前浏览器内保持 7 天</p>
      </main>
    </div>
  );
}
