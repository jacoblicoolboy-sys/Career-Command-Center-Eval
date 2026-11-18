import { useEffect } from "react";

/** 密码页由服务端输出；客户端路由跳到这里时也强制走完整请求。 */
export default function Login() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next") || "/";
    window.location.replace(`/login?next=${encodeURIComponent(next)}`);
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-dim">
      正在前往密码登录…
    </div>
  );
}
