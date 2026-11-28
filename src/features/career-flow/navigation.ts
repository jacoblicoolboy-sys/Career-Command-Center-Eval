import { useEffect, useState } from "react";
import type { RouteParams } from "./types";

export interface ParsedRoute {
  section: string;
  params: URLSearchParams;
}

export function parseHashRoute(hash: string): ParsedRoute {
  const raw = hash.replace(/^#/, "");
  const queryIndex = raw.indexOf("?");
  if (queryIndex < 0) {
    return { section: raw, params: new URLSearchParams() };
  }
  return {
    section: raw.slice(0, queryIndex),
    params: new URLSearchParams(raw.slice(queryIndex + 1)),
  };
}

/**
 * 主链接形式为 /#jobs?jobId=...。同时兼容把参数放在 search 中：
 * /?jobId=...#jobs。hash 中一旦带查询参数，就以 hash 为准，避免旧 search 反复触发。
 */
export function readRoute(hash: string, search = ""): ParsedRoute {
  const hashRoute = parseHashRoute(hash);
  if (hash.includes("?")) return hashRoute;
  return {
    section: hashRoute.section,
    params: new URLSearchParams(search),
  };
}

export function buildSectionHash(section: string, params?: RouteParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return `#${section}${query ? `?${query}` : ""}`;
}

export function routeParamsFromRecord(params: URLSearchParams): RouteParams {
  return Object.fromEntries(params.entries());
}

export function routeKey(params: URLSearchParams): string {
  return [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

export function useRouteParams(): URLSearchParams {
  const [params, setParams] = useState(() =>
    typeof window === "undefined"
      ? new URLSearchParams()
      : readRoute(window.location.hash, window.location.search).params,
  );

  useEffect(() => {
    const update = () => {
      setParams(readRoute(window.location.hash, window.location.search).params);
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);

  return params;
}

/** 仅允许应用内的 section 返回链接，拒绝协议相对地址和外部 URL。 */
export function parseReturnTo(
  value: string | null,
  allowedSections: string[],
): ParsedRoute | null {
  if (!value) return null;
  if (/^(https?:)?\/\//i.test(value) || value.includes("\\") || value.includes("\n")) {
    return null;
  }
  const route = parseHashRoute(value.startsWith("#") ? value : `#${value}`);
  if (!allowedSections.includes(route.section)) return null;
  return route;
}

export function replaceHashParams(section: string, params: RouteParams): void {
  if (typeof window === "undefined") return;
  const nextHash = buildSectionHash(section, params);
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}${nextHash}`,
  );
}

/**
 * 离散导航（例如生成报告）新增历史条目，并通知 Home 与 useRouteParams。
 * 筛选输入仍使用 replaceHashParams，避免每次按键都污染历史。
 */
export function pushHashParams(section: string, params: RouteParams): void {
  if (typeof window === "undefined") return;
  const nextHash = buildSectionHash(section, params);
  window.history.pushState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}${nextHash}`,
  );
  window.dispatchEvent(new Event("popstate"));
}
