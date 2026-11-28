import type { Company, TargetCompany } from "@contracts/careerFlow";

export type TargetSearchRange = "all" | "never" | "today" | "7d" | "30d";

export interface TargetFilterState {
  query: string;
  industry: string;
  priority: string;
  status: string;
  tag: string;
  searchRange: TargetSearchRange;
}

export const EMPTY_TARGET_FILTERS: TargetFilterState = {
  query: "",
  industry: "",
  priority: "",
  status: "",
  tag: "",
  searchRange: "all",
};

function searchTime(value: string | undefined): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

export function filterTargetCompanies(
  targets: TargetCompany[],
  companies: Company[],
  filters: TargetFilterState,
  now = Date.now(),
): TargetCompany[] {
  const companyMap = new Map(companies.map(company => [company.id, company]));
  const query = filters.query.trim().toLocaleLowerCase("zh-CN");
  const tag = filters.tag.trim().toLocaleLowerCase("zh-CN");
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const cutoffs: Partial<Record<TargetSearchRange, number>> = {
    today: todayStart.getTime(),
    "7d": now - 7 * 24 * 60 * 60 * 1000,
    "30d": now - 30 * 24 * 60 * 60 * 1000,
  };

  return targets.filter(target => {
    const company = companyMap.get(target.companyId);
    const haystack = `${company?.name || ""} ${target.notes} ${target.tags.join(" ")}`
      .toLocaleLowerCase("zh-CN");
    const targetTags = target.tags.map(value => value.toLocaleLowerCase("zh-CN"));
    const lastSearch = searchTime(target.lastSearchedAt);

    if (query && !haystack.includes(query)) return false;
    if (filters.industry && company?.industry !== filters.industry) return false;
    if (filters.priority && target.priority !== filters.priority) return false;
    if (filters.status && target.status !== filters.status) return false;
    if (tag && !targetTags.some(value => value.includes(tag))) return false;

    if (filters.searchRange === "never" && lastSearch !== null) return false;
    if (filters.searchRange !== "all" && filters.searchRange !== "never") {
      const cutoff = cutoffs[filters.searchRange];
      if (lastSearch === null || cutoff === undefined || lastSearch < cutoff) return false;
    }
    return true;
  });
}

export function dateTimeToLocalInput(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (input: number) => String(input).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
