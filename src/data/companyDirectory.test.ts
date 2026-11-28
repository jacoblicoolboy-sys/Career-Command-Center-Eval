import { describe, expect, it } from "vitest";
import { CAREER_DIRECTIONS } from "@contracts/careerFlow";
import {
  COMPANY_DIRECTORY,
  DIRECTORY_SNAPSHOT_DATE,
  customCompanyId,
  findDirectoryCompany,
  findDirectoryCompanyById,
} from "@/data/companyDirectory";

describe("本地评测公司目录", () => {
  it("至少 30 条，覆盖 5 个首批方向和两类公司", () => {
    expect(COMPANY_DIRECTORY.length).toBeGreaterThanOrEqual(30);
    for (const direction of CAREER_DIRECTIONS) {
      expect(COMPANY_DIRECTORY.some(entry => entry.direction === direction)).toBe(true);
    }
    expect(COMPANY_DIRECTORY.some(entry => entry.companyType === "head")).toBe(true);
    expect(COMPANY_DIRECTORY.some(entry => entry.companyType === "growth")).toBe(true);
  });

  it("成长／潜力观察公司必须展示收录理由，且不出现投资结论措辞", () => {
    for (const entry of COMPANY_DIRECTORY.filter(item => item.companyType === "growth")) {
      expect(entry.inclusionReason?.trim().length ?? 0).toBeGreaterThan(10);
      expect(entry.inclusionReason).toContain("不构成投资或发展结论");
    }
  });

  it("缺失信息保持 null，不伪造官网/招聘页/规模/融资", () => {
    for (const entry of COMPANY_DIRECTORY) {
      for (const value of [entry.website, entry.careersUrl, entry.city, entry.size, entry.funding]) {
        expect(value === null || (typeof value === "string" && value.trim().length > 0)).toBe(true);
      }
      expect(entry.updatedAt).toBe(DIRECTORY_SNAPSHOT_DATE);
      expect(entry.sourceLabel).toContain("本地评测快照");
    }
    expect(COMPANY_DIRECTORY.some(entry => entry.size === null && entry.funding === null)).toBe(true);
    expect(COMPANY_DIRECTORY.some(entry => entry.careersUrl === null)).toBe(true);
  });

  it("ID、名称唯一，按名称/别名/ID 可查", () => {
    expect(new Set(COMPANY_DIRECTORY.map(entry => entry.id)).size).toBe(COMPANY_DIRECTORY.length);
    expect(new Set(COMPANY_DIRECTORY.map(entry => entry.name)).size).toBe(COMPANY_DIRECTORY.length);
    expect(findDirectoryCompany("腾讯")?.id).toBe("tencent");
    expect(findDirectoryCompany(" 腾讯 ")?.id).toBe("tencent");
    expect(findDirectoryCompany("米哈游")?.id).toBe("mihoyo");
    expect(findDirectoryCompanyById("deepseek")?.name).toBe("深度求索");
    expect(findDirectoryCompany("不存在的公司")).toBeNull();
  });

  it("自定义公司 ID 稳定且与目录 ID 不冲突", () => {
    const first = customCompanyId("某创业公司");
    const second = customCompanyId(" 某创业公司 ");
    expect(first).toBe(second);
    expect(COMPANY_DIRECTORY.some(entry => entry.id === first)).toBe(false);
  });
});
