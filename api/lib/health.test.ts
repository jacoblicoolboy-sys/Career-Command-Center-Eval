import { describe, expect, it } from "vitest";
import { healthTagsForText, normalizeTags } from "./health";

describe("notepad health tags", () => {
  it("normalizes new and legacy tag values", () => {
    expect(normalizeTags(undefined)).toEqual([]);
    expect(normalizeTags("健康")).toEqual(["健康"]);
    expect(normalizeTags(["工作", "健康", "健康"])).toEqual(["健康"]);
    expect(normalizeTags(["工作"])).toEqual([]);
  });

  it("recognizes common health-related items", () => {
    expect(healthTagsForText("明早九点去医院复查血压")).toEqual(["健康"]);
    expect(healthTagsForText("晚上跑步五公里")).toEqual(["健康"]);
    expect(healthTagsForText("预约心理咨询")).toEqual(["健康"]);
    expect(healthTagsForText("提醒我晚上十一点睡觉")).toEqual(["健康"]);
  });

  it("does not tag unrelated work merely because it contains a generic word", () => {
    expect(healthTagsForText("明天下午检查接口并提交周报")).toEqual([]);
    expect(healthTagsForText("周五和张工联调")).toEqual([]);
  });
});
