import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * PWA 安装入口：
 *  - 浏览器判定可安装时会抛 beforeinstallprompt，这里捕获后显示按钮，点击走系统安装流程
 *  - 已在 standalone（已安装）模式下运行，或浏览器不支持该事件时，按钮隐藏
 *  - 纯增量组件，不影响任何现有板块
 */
export default function PwaInstallButton() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setHidden(true);
      return;
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden || !deferred) return null;

  return (
    <button
      type="button"
      onClick={async () => {
        await deferred.prompt();
        await deferred.userChoice;
        setDeferred(null);
      }}
      className="mb-5 inline-flex cursor-pointer items-center rounded-sm border border-live/50 bg-live/10 px-3 py-1.5 font-mono text-[11px] text-live transition-colors hover:bg-live/20"
    >
      安装 PWA 应用到本机 / 手机
    </button>
  );
}
