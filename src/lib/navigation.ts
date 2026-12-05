import { useMemo, useSyncExternalStore } from "react";

/**
 * 现有工作台用 hash 作为模块路由。这里只增加“模块 + 查询参数”的解析，
 * 不引入新的路由框架，保证直接打开链接、刷新和浏览器返回都可用。
 */

export type NavParamValue = string | number | boolean | null | undefined;
export type NavParams = Record<string, NavParamValue>;
export type GoFn = (id: string, params?: NavParams) => void;

export function buildHash(section: string, params?: NavParams): string {
  const search = new URLSearchParams();
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === false) continue;
      search.set(key, value === true ? "1" : String(value));
    }
  }
  const query = search.toString();
  return `#${section}${query ? `?${query}` : ""}`;
}

export interface ParsedHash {
  section: string;
  params: URLSearchParams;
}

export function parseHash(hash: string): ParsedHash {
  const raw = hash.replace(/^#/, "");
  const question = raw.indexOf("?");
  const section = question >= 0 ? raw.slice(0, question) : raw;
  const query = question >= 0 ? raw.slice(question + 1) : "";
  return { section, params: new URLSearchParams(query) };
}

function currentHash(): string {
  return typeof window === "undefined" ? "" : window.location.hash;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

/** 读取当前 hash 的 section 与查询参数；hash 变化时自动更新。 */
export function useHashRoute(): ParsedHash {
  const hash = useSyncExternalStore(subscribe, currentHash, () => "");
  return useMemo(() => parseHash(hash), [hash]);
}

export function paramString(params: URLSearchParams, key: string): string {
  return (params.get(key) ?? "").trim();
}

/** 只保留白名单参数，避免把整份岗位/简历内容塞进 URL。 */
export function pickParams(
  params: URLSearchParams,
  keys: string[],
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const key of keys) {
    const value = params.get(key);
    if (value) picked[key] = value;
  }
  return picked;
}

/**
 * 历史 hash 深链别名。内部模块 ID 与存储键保持不变，只兼容旧 URL 形态。
 */
export const SECTION_ALIASES: Record<string, string> = {
  "career-copilot": "careerCopilot",
  career_copilot: "careerCopilot",
  copilot: "careerCopilot",
  "zhiyin-assistant": "careerCopilot",
  "iteration-plan": "iterationPlan",
  "personal-library": "resumes",
  library: "resumes",
  iterations: "iterationPlan",
  iteration: "iterationPlan",
};

export function resolveNavSection(
  section: string,
  isValidSection: (id: string) => boolean,
): string {
  const normalized = String(section || "").trim();
  const resolved = SECTION_ALIASES[normalized] ?? normalized;
  return isValidSection(resolved) ? resolved : "";
}
