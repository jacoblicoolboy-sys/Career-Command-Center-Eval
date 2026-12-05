import { describe, expect, it } from "vitest";
import { validateProfileItemInput, profileFieldLabel } from "@contracts/profileLibrary";

describe("profile library field contracts", () => {
  it("validates education, body, checkup, vehicle and other records", () => {
    const education = validateProfileItemInput({ type: "education", data: { school: "示例大学", major: "产品设计", degree: "本科", startDate: "2020-09-01", endDate: "2024-06-30" } });
    expect(education.item?.title).toContain("示例大学");
    const body = validateProfileItemInput({ type: "body", data: { heightCm: "175", weightKg: "68.5", measuredAt: "2026-12-05" } });
    expect(body.item?.title).toBe("身体记录 2026-12-05");
    const checkup = validateProfileItemInput({ type: "checkup", data: { reportName: "年度体检", checkDate: "2026-12-01", institution: "示例体检中心" } });
    expect(checkup.item?.type).toBe("checkup");
    const vehicle = validateProfileItemInput({ type: "vehicle", data: { vehicleName: "示例车型", purchaseDate: "2024-03-01", insuranceDate: "2026-03-01" } });
    expect(vehicle.item?.title).toBe("示例车型");
    const other = validateProfileItemInput({ type: "other", data: { category: "证件复印件", body: "仅保存仿真说明" } });
    expect(other.item?.title).toContain("证件复印件");
  });

  it("rejects required, invalid date, invalid number and unknown-type input", () => {
    expect(validateProfileItemInput({ type: "education", data: {} }).errors.school).toBeTruthy();
    expect(validateProfileItemInput({ type: "body", data: { measuredAt: "2026/12/05" } }).errors.measuredAt).toBeTruthy();
    expect(validateProfileItemInput({ type: "body", data: { measuredAt: "2026-12-05", heightCm: "500" } }).errors.heightCm).toBeTruthy();
    expect(validateProfileItemInput({ type: "unknown" as never, data: {} }).errors.type).toBeTruthy();
    expect(validateProfileItemInput({ type: "checkup", data: { reportName: "报告", checkDate: "2026-12-05", notes: "手机号 13812345678" } }).item?.data.notes).toContain("13812345678");
    expect(profileFieldLabel("heightCm")).toContain("身高");
  });
});
