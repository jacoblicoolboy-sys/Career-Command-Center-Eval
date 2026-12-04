import { describe, expect, it } from "vitest";
import {
  assessmentFingerprint,
  buildAssessmentMessages,
  isAssessmentStale,
  parseAssessmentResult,
  selectAssessmentInput,
} from "./notepadAssessment";

const todos = [{ id: "t1", title: "提交周报", done: false, due: "2026-12-05T09:00", priority: "P1" }];
const records = [{ id: "r1", title: "面试复盘", content: "项目细节需要补充数据" }];

describe("R4 notepad assessment contract", () => {
  it("selects the requested data scope", () => {
    expect(selectAssessmentInput("overview", todos, records).todos).toHaveLength(1);
    expect(selectAssessmentInput("todos", todos, records).records).toHaveLength(0);
    expect(selectAssessmentInput("records", todos, records).todos).toHaveLength(0);
  });

  it("builds grounded prompt and parses bounded read-only result", () => {
    const input = selectAssessmentInput("overview", todos, records);
    const messages = buildAssessmentMessages(input);
    expect(messages.user).toContain("提交周报");
    const result = parseAssessmentResult({ summary: "整体集中在求职执行", highlights: ["a", "b"], suggestions: ["1", "2", "3", "4"] }, input);
    expect(result.suggestions).toHaveLength(3);
    expect(result.readOnly).toBe(true);
    expect(result.disclaimer).toBe("AI 建议，供参考");
    expect(result.rangeLabel).toContain("总览");
  });

  it("rejects empty model summary and detects changed data", () => {
    const input = selectAssessmentInput("todos", todos, []);
    expect(() => parseAssessmentResult({}, input)).toThrow(/总结/);
    const result = parseAssessmentResult({ summary: "s", suggestions: ["a"] }, input);
    expect(isAssessmentStale(result, input)).toBe(false);
    const changed = selectAssessmentInput("todos", [{ ...todos[0], title: "已变化" }], []);
    expect(isAssessmentStale(result, changed)).toBe(true);
    expect(assessmentFingerprint(input)).not.toBe(assessmentFingerprint(changed));
  });
});
