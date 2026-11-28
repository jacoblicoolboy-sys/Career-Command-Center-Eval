import type { SectionRoute } from "./types";

const FLOW_SECTIONS = new Set(["companies", "jobs", "resumes", "careerCopilot", "actions"]);

export function parseHash(hash: string): SectionRoute {
  const raw = hash.replace(/^#/, "");
  const separator = raw.indexOf("?");
  const section = separator >= 0 ? raw.slice(0, separator) : raw;
  const query = separator >= 0 ? raw.slice(separator + 1) : "";
  return { section, params: new URLSearchParams(query), raw };
}

export function buildHash(
  section: string,
  params: Record<string, string | null | undefined> | URLSearchParams = {},
): string {
  const search = params instanceof URLSearchParams ? new URLSearchParams(params) : new URLSearchParams();
  if (!(params instanceof URLSearchParams)) {
    Object.entries(params).forEach(([key, value]) => {
      if (value) search.set(key, value);
    });
  }
  const query = search.toString();
  return `#${section}${query ? `?${query}` : ""}`;
}

export function safeReturnTo(value: string | null, fallback = "#companies?view=list"): string {
  if (!value || value.length > 1500 || !value.startsWith("#")) return fallback;
  const route = parseHash(value);
  if (!FLOW_SECTIONS.has(route.section)) return fallback;
  return buildHash(route.section, route.params);
}

export function hasReportContext(route: SectionRoute): boolean {
  return ["jobId", "resumeId", "reportId"].some(key => route.params.has(key));
}
