import { describe, expect, it } from "vitest";
import {
  filterPresetRecommendationItems,
  isPresetRecommendationContent,
} from "./notepadPresets";

describe("notepad preset recommendation fingerprint", () => {
  it("识别三条历史推荐示例（允许标点/空格差异）", () => {
    expect(isPresetRecommendationContent("明早九点提醒我去银行办业务")).toBe(true);
    expect(isPresetRecommendationContent("周五晚上八点跟张工对一下接口联调的事")).toBe(true);
    expect(isPresetRecommendationContent("帮我记住：11月20日之前把合同寄出去，顺丰到付")).toBe(true);
  });

  it("不会仅凭银行/合同/接口等宽泛词误判真实记录", () => {
    expect(isPresetRecommendationContent("下午去银行打印工资流水")).toBe(false);
    expect(isPresetRecommendationContent("把合同第三章的违约条款再看一遍")).toBe(false);
    expect(isPresetRecommendationContent("和设计同学对一下新页面的视觉稿")).toBe(false);
  });

  it("从条目数组中精确过滤预置内容并保留其他数据", () => {
    const result = filterPresetRecommendationItems([
      { id: "1", title: "明早九点去银行", detail: "明早九点提醒我去银行办业务" },
      { id: "2", title: "体检报告复查", detail: "周五去医院取报告" },
      { id: "3", title: "周五晚上对接口", brief: "跟张工对接口联调" },
    ]);
    expect(result.removed).toBe(2);
    expect(result.items.map((item) => item.id)).toEqual(["2"]);
  });
});
