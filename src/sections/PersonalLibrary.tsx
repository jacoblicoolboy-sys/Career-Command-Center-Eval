import { useEffect, useMemo, useState } from "react";
import { LockKeyhole, ShieldCheck, UnlockKeyhole } from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ResumeLibrary from "@/sections/ResumeLibrary";
import ProfileCategoryPanel from "@/sections/ProfileCategoryPanel";
import {
  PROFILE_TYPE_DESCRIPTIONS,
  PROFILE_TYPE_LABELS,
  PROFILE_TYPES,
  type ProfileItemType,
  type ProfileLibraryStatus,
} from "@contracts/profileLibrary";
import { useHashRoute, type GoFn } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const TAB_RESUME = "resume";
const TAB_ORDER: Array<{ id: "resume" | ProfileItemType; label: string }> = [
  { id: TAB_RESUME, label: "简历库" },
  ...PROFILE_TYPES.map((type) => ({ id: type, label: PROFILE_TYPE_LABELS[type] })),
];

function tabFromHash(section: string, params: URLSearchParams): "resume" | ProfileItemType {
  if (section === "resumes") return TAB_RESUME;
  const requested = params.get("tab");
  return requested && (PROFILE_TYPES as readonly string[]).includes(requested)
    ? requested as ProfileItemType
    : TAB_RESUME;
}

function formatRemaining(expiresAt: string | null, now: number): string {
  if (!expiresAt) return "";
  const remaining = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function PersonalLibrary({ go }: { go: GoFn }) {
  const { section, params } = useHashRoute();
  const activeTab = tabFromHash(section, params);
  const [status, setStatus] = useState<ProfileLibraryStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/profile-library/status", { cache: "no-store", credentials: "same-origin" });
        const payload = await response.json().catch(() => ({})) as ProfileLibraryStatus & { error?: string };
        if (!response.ok) throw new Error(payload.error || "个人资料库状态读取失败");
        if (alive) {
          setStatus(payload);
          setStatusError("");
        }
      } catch (reason) {
        if (alive) {
          setStatusError(reason instanceof Error ? reason.message : "个人资料库状态读取失败");
          setStatus(prev => prev ? { ...prev, unlocked: false, expiresAt: null } : prev);
        }
      }
    };
    void load();
    const timer = window.setInterval(load, 30_000);
    const onVisibility = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const sessionRemaining = useMemo(
    () => formatRemaining(status?.expiresAt || null, now),
    [status?.expiresAt, now],
  );
  const sessionExpired = Boolean(status?.expiresAt && new Date(status.expiresAt).getTime() <= now);

  async function submitPassword(kind: "setup" | "unlock") {
    if (busy) return;
    setFormError("");
    if (kind === "setup" && password !== confirmPassword) {
      setFormError("两次输入的访问密码不一致。");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/profile-library/${kind === "setup" ? "password" : "unlock"}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; expiresAt?: string; lockedUntil?: string };
      if (!response.ok) throw new Error(payload.error || "个人资料库操作失败");
      setStatus(prev => ({
        hasPassword: true,
        unlocked: true,
        expiresAt: payload.expiresAt || null,
        lockedUntil: payload.lockedUntil || null,
        sessionMinutes: prev?.sessionMinutes || 15,
      }));
      setPassword("");
      setConfirmPassword("");
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "个人资料库操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function lock() {
    try {
      await fetch("/api/profile-library/lock", { method: "POST", credentials: "same-origin" });
    } finally {
      setStatus(prev => prev ? { ...prev, unlocked: false, expiresAt: null } : prev);
      setPassword("");
    }
  }

  function changeTab(tab: "resume" | ProfileItemType) {
    const keepJob = tab === TAB_RESUME ? params.get("jobId") : null;
    go("profileLibrary", { tab, jobId: keepJob || undefined });
  }

  if (!status) {
    return (
      <div className="animate-fade-up">
        <SectionHeader code="PROFILE // 个人资料库" title="个人资料库" />
        {statusError ? (
          <div className="panel-card border-crit/40 bg-crit/10 p-5 text-sm text-crit" role="alert">
            {statusError}
            <div className="mt-2 text-xs text-dim">请确认主账号仍处于登录状态后刷新；未解锁时不会展示任何资料。</div>
          </div>
        ) : (
          <div className="panel-card p-5 text-sm text-dim">正在检查资料库访问状态…</div>
        )}
      </div>
    );
  }

  if (!status.unlocked || sessionExpired) {
    const setup = !status.hasPassword;
    return (
      <div className="animate-fade-up">
        <SectionHeader
          code="PROFILE // 个人资料库"
          title="个人资料库"
          desc="简历、教育、身体、体检、车辆和其他资料集中保存。进入前需要独立访问密码；原始简历库保留在默认子板块。"
        />
        <div className="panel-card mx-auto max-w-xl p-5 md:p-6">
          <div className="mb-4 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-md border border-live/40 bg-live/10 text-live">
              {setup ? <ShieldCheck className="size-5" /> : <LockKeyhole className="size-5" />}
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                {setup ? "首次设置资料库访问密码" : "解锁个人资料库"}
              </h3>
              <p className="mt-0.5 text-xs leading-5 text-dim">
                {setup
                  ? "密码只在服务端保存哈希；设置后 15 分钟内有效，可随时主动锁定。"
                  : "资料库已锁定。密码不会写入浏览器存储、URL 或日志。"}
              </p>
            </div>
          </div>
          {status.lockedUntil && new Date(status.lockedUntil).getTime() > Date.now() && (
            <div className="mb-3 rounded-sm border border-warn/40 bg-warn/10 p-3 text-sm text-warn" role="status">
              连续输错次数过多，请稍后再试。锁定截止：{new Date(status.lockedUntil).toLocaleTimeString("zh-CN", { hour12: false })}
            </div>
          )}
          {statusError && <div className="mb-3 rounded-sm border border-crit/40 bg-crit/10 p-3 text-sm text-crit" role="alert">{statusError}</div>}
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitPassword(setup ? "setup" : "unlock");
            }}
          >
            <label className="block text-xs text-dim">
              访问密码
              <Input
                name="profile-password"
                className="mt-1"
                type="password"
                autoComplete={setup ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                maxLength={128}
                required
              />
            </label>
            {setup && (
              <label className="block text-xs text-dim">
                再次输入密码
                <Input
                  name="profile-password-confirm"
                  className="mt-1"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  minLength={8}
                  maxLength={128}
                  required
                />
              </label>
            )}
            {formError && <div className="rounded-sm border border-crit/40 bg-crit/10 p-3 text-sm text-crit" role="alert">{formError}</div>}
            <Button type="submit" disabled={busy} className="w-full bg-live text-white hover:bg-live/90">
              {busy ? "处理中…" : setup ? "设置并解锁" : "解锁资料库"}
            </Button>
          </form>
          <p className="mt-4 text-xs leading-5 text-dim">
            忘记密码不提供前端绕过入口；需要由管理员在受控服务端流程中重新验证主账号后重置。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-up">
      <SectionHeader
        code="PROFILE // 个人资料库"
        title="个人资料库"
        desc="简历库保持原有完整功能；教育、身体、体检、车辆和其他资料使用同一服务端权限边界。"
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-safe/30 bg-safe/5 px-3 py-2">
        <Tag tone="safe"><UnlockKeyhole className="size-3.5" /> 已解锁</Tag>
        <span className="text-xs text-dim">剩余 {sessionRemaining || "—"} · 仅当前会话有效</span>
        <button type="button" onClick={() => void lock()} className="ml-auto cursor-pointer text-xs text-warn underline-offset-2 hover:underline">
          主动锁定
        </button>
      </div>
      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-line pb-1" role="tablist" aria-label="个人资料库子板块">
        {TAB_ORDER.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => changeTab(tab.id)}
            className={cn(
              "shrink-0 cursor-pointer rounded-sm px-3 py-2 text-sm transition-colors",
              activeTab === tab.id ? "bg-live/15 font-semibold text-live" : "text-dim hover:bg-panel2 hover:text-slate-100",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {activeTab === TAB_RESUME ? (
        <ResumeLibrary go={go} />
      ) : (
        <ProfileCategoryPanel type={activeTab} onAuthExpired={() => setStatus(prev => prev ? { ...prev, unlocked: false, expiresAt: null } : prev)} />
      )}
      {activeTab !== TAB_RESUME && (
        <p className="mt-5 text-[11px] leading-5 text-dim">{PROFILE_TYPE_DESCRIPTIONS[activeTab]}</p>
      )}
    </div>
  );
}
