import { useEffect, useState } from "react";
import ProjectFrame from "./ProjectFrame";

/**
 * 记事本：原版页面 iframe 嵌入（public/projects/notepad/index.html）。
 * 页面已按所有者要求局部增加健康标签和长按语音，保留原有点击语音入口。
 * /api/state、/api/items、/api/ai、/api/config、/api/stt 兼容接口持久化。
 * allow 里的 microphone 是原版按住说话功能所需。
 *
 * 挂载前先做一次性旧数据找回：React 重写版（v19 及更早）把事项存在浏览器
 * localStorage 的 career-ops-notepad-items-v1 里，换原版嵌入后这些记录不会
 * 自动出现。这里把它们导入服务端（/api/items/import 按 id 去重，幂等），
 * 成功后才标记完成；失败不阻塞使用，下次打开会重试。
 */

const LEGACY_ITEMS_KEY = "career-ops-notepad-items-v1";
const MIGRATED_KEY = "career-ops-notepad-migrated-v1";

function toMinute(value: unknown): string {
  const text = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return text;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function migrateLegacyItems(): Promise<void> {
  try {
    if (localStorage.getItem(MIGRATED_KEY) === "1") return;
    const raw = localStorage.getItem(LEGACY_ITEMS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const items = Array.isArray(parsed)
      ? parsed
          .filter((it): it is Record<string, unknown> => Boolean(it) && typeof it === "object")
          .map((it) => ({
            id: String(it.id || ""),
            title: String(it.title || ""),
            brief: String(it.brief || ""),
            detail: String(it.detail || ""),
            due: String(it.due || ""),
            done: Boolean(it.done),
            done_at: toMinute(it.doneAt ?? it.done_at),
            created: toMinute(it.created),
            source: String(it.source || "manual"),
            kind: it.kind === "note" ? "note" : "todo",
            tags: Array.isArray(it.tags) ? it.tags.filter((tag) => tag === "健康") : [],
          }))
          .filter((it) => it.title.trim())
      : [];
    if (items.length > 0) {
      const res = await fetch("/api/items/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!res.ok) throw new Error(`import failed: ${res.status}`);
    }
    localStorage.setItem(MIGRATED_KEY, "1");
  } catch {
    // 网络或接口异常时静默跳过，下次进入记事本会再试一次。
  }
}

export default function Notepad() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void migrateLegacyItems().finally(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!ready) {
    return (
      <div className="flex h-[calc(100dvh-104px)] items-center justify-center bg-white text-sm text-stone-500 md:h-[calc(100dvh-56px)]">
        正在找回旧版记事本记录…
      </div>
    );
  }
  return (
    <ProjectFrame
      title="记事本"
      // 独立版本参数用于击穿旧发布版可能残留的 iframe HTML 缓存。
      src="/projects/notepad/index.html?v=20261123-1"
      allow="clipboard-read; clipboard-write; microphone"
    />
  );
}
