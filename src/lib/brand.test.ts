import { describe, expect, it } from "vitest";
import {
  ASSISTANT_SECTION_ID,
  displayAssistantText,
  isAssistantDeepLink,
  normalizeAssistantSection,
} from "./brand";

describe("R6 assistant brand compatibility", () => {
  it("renames visible copy without changing internal id", () => {
    expect(displayAssistantText("欢迎使用职引求职助手")).toBe("欢迎使用求职助手");
    expect(displayAssistantText("欢迎使用职引助手")).toBe("欢迎使用求职助手");
    expect(displayAssistantText("欢迎使用求职助手")).toBe("欢迎使用求职助手");
    expect(ASSISTANT_SECTION_ID).toBe("careerCopilot");
  });

  it("keeps legacy deep links and section aliases working", () => {
    expect(normalizeAssistantSection("career-job-assistant")).toBe(ASSISTANT_SECTION_ID);
    expect(normalizeAssistantSection("careerCopilot")).toBe(ASSISTANT_SECTION_ID);
    expect(isAssistantDeepLink("?module=careerCopilot&view=match")).toBe(true);
    expect(isAssistantDeepLink(new URLSearchParams("from=职引求职助手"))).toBe(true);
    expect(isAssistantDeepLink(new URLSearchParams("from=职引助手"))).toBe(true);
  });
});
