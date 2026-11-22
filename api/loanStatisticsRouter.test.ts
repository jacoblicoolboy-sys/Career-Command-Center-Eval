import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./queries/loanStatistics", () => ({
  findLoanStatisticsState: vi.fn(),
  saveLoanStatisticsState: vi.fn(),
}));

import { loanStatisticsRoutes } from "./loanStatisticsRouter";
import { saveLoanStatisticsState } from "./queries/loanStatistics";

describe("loan statistics state validation", () => {
  beforeEach(() => {
    vi.mocked(saveLoanStatisticsState).mockReset();
  });

  it("只接受 loan- 前缀的本地状态键", async () => {
    const response = await loanStatisticsRoutes.request("/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storage: { "not-allowed": "value" } }),
    });
    expect(response.status).toBe(400);
    const data = await response.json() as { error?: string };
    expect(data.error).toContain("loan-");
    expect(saveLoanStatisticsState).not.toHaveBeenCalled();
  });

  it("拒绝格式错误的 JSON", async () => {
    const response = await loanStatisticsRoutes.request("/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    expect(response.status).toBe(400);
  });

  it("拒绝超大的单键状态值", async () => {
    const response = await loanStatisticsRoutes.request("/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ storage: { "loan-ledger-prefs-v1": "x".repeat(20_001) } }),
    });
    expect(response.status).toBe(400);
    expect(saveLoanStatisticsState).not.toHaveBeenCalled();
  });
});
