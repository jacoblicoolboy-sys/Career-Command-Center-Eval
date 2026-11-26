import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/modelSettingsStore", () => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => ({
    apiKey: "test-key",
    baseUrl: "https://models.example/v1",
    model: "flagship-model",
  })),
}));

import { aiRoutes } from "./ai";

function modelResponse(content: string, finishReason = "stop", totalTokens = 30) {
  return new Response(JSON.stringify({
    choices: [{ finish_reason: finishReason, message: { content } }],
    usage: { prompt_tokens: 10, completion_tokens: totalTokens - 10, total_tokens: totalTokens },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

const validJson = JSON.stringify({
  analysis: { score: 88, label: "高度匹配", headline: "建议优先投递" },
  rewrite: { summary: "基于真实经历生成的岗位简介。", skills: ["RAG", "Agent"] },
});

function input(marker: string) {
  return {
    resumeText: `${marker}${"真实项目经历与量化结果。".repeat(20)}`,
    jobText: `${marker}${"负责 AI 产品规划与模型评测。".repeat(10)}`,
  };
}

async function submit(body: Record<string, string>) {
  return aiRoutes.request("/resume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function completedJob(jobId: string) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await aiRoutes.request(`/resume-jobs/${jobId}`);
    const payload = await response.json() as Record<string, unknown>;
    if (payload.status !== "processing") return payload;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error("job did not finish");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("resume flagship model jobs", () => {
  it("立即返回任务号，并为推理与正式 JSON 预留 16000 tokens", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelResponse(validJson));
    const response = await submit(input("任务一"));
    expect(response.status).toBe(202);
    const created = await response.json() as { jobId: string };
    expect(created.jobId).toBeTruthy();

    const completed = await completedJob(created.jobId) as {
      status: string;
      result: { attempts: number; model: string; usage: { totalTokens: number } };
    };
    expect(completed.status).toBe("succeeded");
    expect(completed.result.attempts).toBe(1);
    expect(completed.result.model).toBe("flagship-model");
    expect(completed.result.usage.totalTokens).toBe(30);

    const request = fetchMock.mock.calls[0]?.[1];
    const requestBody = JSON.parse(String(request?.body));
    expect(requestBody.max_tokens).toBe(16_000);
    expect(requestBody.model).toBe("flagship-model");
  });

  it("识别输出截断，不交付残缺 JSON，也不盲目重试", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(modelResponse('{"analysis":', "length"));
    const response = await submit(input("任务二"));
    const created = await response.json() as { jobId: string };
    const completed = await completedJob(created.jobId) as { status: string; error: string; result?: unknown };

    expect(completed.status).toBe("failed");
    expect(completed.error).toContain("截断");
    expect(completed.result).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("非法 JSON 只使用同一模型重试一次，并累计两次用量", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(modelResponse("not-json", "stop", 30))
      .mockResolvedValueOnce(modelResponse(validJson, "stop", 40));
    const response = await submit(input("任务三"));
    const created = await response.json() as { jobId: string };
    const completed = await completedJob(created.jobId) as {
      status: string;
      result: { attempts: number; usage: { totalTokens: number } };
    };

    expect(completed.status).toBe("succeeded");
    expect(completed.result.attempts).toBe(2);
    expect(completed.result.usage.totalTokens).toBe(70);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of fetchMock.mock.calls) {
      expect(JSON.parse(String(call[1]?.body)).model).toBe("flagship-model");
    }
  });

  it("相同内容的进行中任务会复用，避免重复模型计费", async () => {
    let resolveModel: ((value: Response) => void) | undefined;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise<Response>(resolve => {
      resolveModel = resolve;
    }));
    const body = input("任务四");
    const first = await submit(body);
    const second = await submit(body);
    const firstJob = await first.json() as { jobId: string };
    const secondJob = await second.json() as { jobId: string };

    expect(second.status).toBe(202);
    expect(secondJob.jobId).toBe(firstJob.jobId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveModel?.(modelResponse(validJson));
    expect((await completedJob(firstJob.jobId)).status).toBe("succeeded");
  });
});
