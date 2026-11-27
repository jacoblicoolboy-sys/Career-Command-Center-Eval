export type SectionParams = URLSearchParams | Record<string, string | number | null | undefined>;

export function toSearchParams(params: SectionParams = {}): URLSearchParams {
  if (params instanceof URLSearchParams) return new URLSearchParams(params);
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && String(value) !== "") {
      search.set(key, String(value));
    }
  }
  return search;
}

export function buildSectionHash(id: string, params: SectionParams = {}): string {
  const search = toSearchParams(params).toString();
  return `#${id}${search ? `?${search}` : ""}`;
}

export function parseSectionHash(hash: string): { id: string; params: URLSearchParams } {
  const raw = String(hash || "").replace(/^#/, "").replace(/^\//, "");
  const separator = raw.indexOf("?");
  const id = (separator >= 0 ? raw.slice(0, separator) : raw).trim();
  const query = separator >= 0 ? raw.slice(separator + 1) : "";
  return { id, params: new URLSearchParams(query) };
}

export function sectionHref(id: string, params: SectionParams = {}): string {
  return buildSectionHash(id, params);
}

/** 只接受站内模块查询，避免把 return 参数当成外部地址。 */
export function safeReturnQuery(value: string | null, allowedKeys?: string[]): URLSearchParams {
  const params = new URLSearchParams(value || "");
  if (!allowedKeys) return params;
  return new URLSearchParams(
    allowedKeys.flatMap(key => params.has(key) ? [[key, params.get(key) || ""]] : []),
  );
}
