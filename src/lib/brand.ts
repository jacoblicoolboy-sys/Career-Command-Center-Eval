export const ASSISTANT_DISPLAY_NAME = "求职助手";
export const RECENT_ASSISTANT_DISPLAY_NAME = "职引助手";
export const LEGACY_ASSISTANT_DISPLAY_NAME = "职引求职助手";
export const ASSISTANT_SECTION_ID = "careerCopilot";

export const LEGACY_ASSISTANT_SECTION_IDS = [
  "careerCopilot",
  "career-copilot",
  "careerJobAssistant",
  "career-job-assistant",
  "zhiyinAssistant",
] as const;

export function displayAssistantText(value: unknown): string {
  return String(value ?? "")
    .replaceAll(LEGACY_ASSISTANT_DISPLAY_NAME, ASSISTANT_DISPLAY_NAME)
    .replaceAll(RECENT_ASSISTANT_DISPLAY_NAME, ASSISTANT_DISPLAY_NAME);
}

export function normalizeAssistantSection(section: string | null | undefined): string {
  const raw = String(section ?? "").trim();
  return (LEGACY_ASSISTANT_SECTION_IDS as readonly string[]).includes(raw) ? ASSISTANT_SECTION_ID : raw;
}

export function isAssistantDeepLink(search: URLSearchParams | string): boolean {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const values = [params.get("section"), params.get("module"), params.get("tab"), params.get("assistant"), params.get("from")]
    .filter(Boolean)
    .join(" ");
  return values.includes(ASSISTANT_SECTION_ID)
    || values.includes(LEGACY_ASSISTANT_DISPLAY_NAME)
    || values.includes(RECENT_ASSISTANT_DISPLAY_NAME)
    || values.includes("career-copilot");
}
