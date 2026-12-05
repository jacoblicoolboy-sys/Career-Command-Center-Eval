import { useCallback, useEffect, useState, type FormEvent } from "react";
import { LoaderCircle, Lock, LockKeyhole, ShieldCheck } from "lucide-react";
import type { ProfileType } from "@contracts/profileLibrary";
import { SectionHeader } from "@/components/chrome";
import { PROFILE_TYPE_LABELS } from "@/lib/profileLibrary";
import { useHashRoute, type GoFn } from "@/lib/navigation";
import ResumeLibrary from "@/sections/ResumeLibrary";
import ProfileRecordsSection from "@/sections/ProfileRecordsSection";

type Tab = "resume" | ProfileType;
type SecurityStatus = { initialized: boolean; unlocked: boolean; expiresAt: number | null; lockedUntil: number | null };

const tabs: Tab[] = ["resume", "education", "body", "medical", "vehicle", "other"];

function tabLabel(tab: Tab): string {
  return tab === "resume" ? "简历库" : PROFILE_TYPE_LABELS[tab];
}

function AccessForm({ initialized, onComplete }: { initialized: boolean; onComplete: (status: SecurityStatus) => void }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (password.length < 12) { setError("访问密码至少 12 个字符"); return; }
    if (!initialized && password !== confirmation) { setError("两次输入的密码不一致"); return; }
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/profile/${initialized ? "unlock" : "setup"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; unlocked?: boolean; expiresAt?: number };
      if (!response.ok) throw new Error(data.error || "验证失败");
      setPassword("");
      setConfirmation("");
      onComplete({ initialized: true, unlocked: data.unlocked !== false, expiresAt: data.expiresAt || null, lockedUntil: null });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "验证失败";
      setError(message);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-md border border-line bg-panel2 p-6">
      <LockKeyhole className="mb-3 size-7 text-live" />
      <h3 className="text-lg font-semibold text-slate-100">{initialized ? "解锁个人资料库" : "首次设置访问密码"}</h3>
      <p className="mt-2 text-sm leading-6 text-dim">简历库与其他个人资料使用同一独立保护。密码只在服务端保存 bcrypt 哈希，解锁会话 15 分钟后自动失效。</p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="block text-xs text-dim">访问密码<input required minLength={12} maxLength={128} type="password" autoComplete={initialized ? "current-password" : "new-password"} value={password} onChange={event => setPassword(event.target.value)} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>
        {!initialized && <label className="block text-xs text-dim">再次输入访问密码<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} className="mt-1 w-full rounded-sm border border-line bg-panel px-3 py-2 text-sm text-slate-100" /></label>}
        {error && <div role="alert" className="text-sm text-crit">{error}</div>}
        <button type="submit" disabled={pending} className="inline-flex cursor-pointer items-center gap-2 rounded-sm bg-live px-4 py-2 text-sm text-white disabled:opacity-50">{pending && <LoaderCircle className="size-4 animate-spin" />}{initialized ? "解锁" : "设置密码并解锁"}</button>
      </form>
    </div>
  );
}

export default function ProfileLibrary({ go }: { go: GoFn }) {
  const { params } = useHashRoute();
  const requestedTab = params.get("profileTab") as Tab | null;
  const activeTab: Tab = requestedTab && tabs.includes(requestedTab) ? requestedTab : "resume";
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/profile/status", { cache: "no-store" });
      const data = await response.json().catch(() => ({})) as SecurityStatus & { error?: string };
      if (!response.ok) throw new Error(data.error || "无法验证个人资料库访问状态");
      setStatus({ initialized: Boolean(data.initialized), unlocked: Boolean(data.unlocked), expiresAt: data.expiresAt || null, lockedUntil: data.lockedUntil || null });
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "访问状态读取失败");
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  useEffect(() => {
    if (!status?.unlocked || !status.expiresAt) return;
    const delay = Math.max(0, status.expiresAt - Date.now());
    const timer = window.setTimeout(() => setStatus(current => current ? { ...current, unlocked: false, expiresAt: null } : current), delay);
    return () => window.clearTimeout(timer);
  }, [status?.expiresAt, status?.unlocked]);

  function locked() {
    setStatus(current => current ? { ...current, unlocked: false, expiresAt: null } : current);
  }

  async function lockNow() {
    try {
      const response = await fetch("/api/profile/lock", { method: "POST" });
      if (!response.ok) throw new Error("主动锁定请求失败，请重试");
      locked();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "主动锁定请求失败，请重试");
    }
  }

  function selectTab(tab: Tab) {
    go("resumes", { ...Object.fromEntries(params.entries()), profileTab: tab });
  }

  return (
    <section>
      <SectionHeader code="PERSONAL PROFILE" title="个人资料库" desc="默认保留完整简历库，并在同一独立访问验证下管理教育、身体、体检、车辆和其他资料。" />
      {error && status && <div role="alert" className="mb-4 rounded-sm border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
      {status?.unlocked && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-sm border border-live/30 bg-live/5 px-3 py-2 text-xs text-live"><ShieldCheck className="size-4" />已解锁{status.expiresAt ? ` · ${new Date(status.expiresAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 前自动锁定` : ""}<button type="button" onClick={() => void lockNow()} className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-sm border border-line px-2 py-1 text-dim"><Lock className="size-3.5" />立即锁定</button></div>}
      {loading ? <div className="rounded-sm border border-line p-8 text-center text-sm text-dim"><LoaderCircle className="mr-2 inline size-4 animate-spin" />正在验证访问状态…</div> : error && !status ? <div role="alert" className="rounded-sm border border-crit/40 bg-crit/10 p-5 text-sm text-crit">{error}<button type="button" onClick={() => void loadStatus()} className="ml-3 cursor-pointer underline">重试</button></div> : status && !status.unlocked ? <AccessForm initialized={status.initialized} onComplete={next => { setError(""); setStatus(next); }} /> : status ? <>
        <nav aria-label="个人资料库子板块" className="mb-5 flex gap-2 overflow-x-auto pb-2">{tabs.map(tab => <button key={tab} type="button" aria-current={activeTab === tab ? "page" : undefined} onClick={() => selectTab(tab)} className={activeTab === tab ? "shrink-0 cursor-pointer rounded-sm border border-live bg-live px-3 py-2 text-sm text-white" : "shrink-0 cursor-pointer rounded-sm border border-line bg-panel2 px-3 py-2 text-sm text-dim"}>{tabLabel(tab)}</button>)}</nav>
        {activeTab === "resume" ? <ResumeLibrary go={go} /> : <ProfileRecordsSection key={activeTab} type={activeTab} onLocked={locked} />}
      </> : null}
    </section>
  );
}
