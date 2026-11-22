import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMockFlags, splitSpeechText, sanitizeSpeechText, voiceRoutes } from "./voice";

const originalMock = process.env.VOICE_MOCK;
const originalDelay = process.env.VOICE_MOCK_STREAM_DELAY_MS;
const originalChunkChars = process.env.VOICE_TTS_CHUNK_CHARS;

beforeAll(() => {
  process.env.VOICE_MOCK = "1";
  process.env.VOICE_MOCK_STREAM_DELAY_MS = "0";
  process.env.VOICE_TTS_CHUNK_CHARS = "48";
});

afterAll(() => {
  if (originalMock === undefined) delete process.env.VOICE_MOCK;
  else process.env.VOICE_MOCK = originalMock;
  if (originalDelay === undefined) delete process.env.VOICE_MOCK_STREAM_DELAY_MS;
  else process.env.VOICE_MOCK_STREAM_DELAY_MS = originalDelay;
  if (originalChunkChars === undefined) delete process.env.VOICE_TTS_CHUNK_CHARS;
  else process.env.VOICE_TTS_CHUNK_CHARS = originalChunkChars;
});

describe("voice speech text helpers", () => {
  it("按句读切分长文本，并让首块更短", () => {
    const text = "第一句话比较短。第二句话稍微长一些，包含逗号、顿号和分号；第三句明确结束！第四句是疑问？后面还有一段没有标点但长度足够长的内容，用来验证硬切分逻辑也能够正常保留全部文字。最后再补一句确保总长度超过多个分块上限。";
    const chunks = splitSpeechText(text, 48, 28);
    expect(chunks.length).toBeGreaterThan(2);
    expect(Array.from(chunks[0]).length).toBeLessThanOrEqual(28);
    for (const chunk of chunks) {
      expect(Array.from(chunk).length).toBeLessThanOrEqual(48);
      expect(chunk.trim().length).toBeGreaterThan(0);
    }
    expect(chunks.join("")).toContain("第一句话");
    expect(chunks.join("")).toContain("硬切分逻辑");
    expect(chunks.join("")).toContain("最后再补一句");
  });

  it("清洗 Markdown 标记、链接地址和表情，保留可读文本", () => {
    const clean = sanitizeSpeechText("**你好** [语音助手](https://example.com) 😀 `code`");
    expect(clean).toContain("你好");
    expect(clean).toContain("语音助手");
    expect(clean).not.toContain("https://");
    expect(clean).not.toContain("**");
    expect(clean).not.toContain("😀");
  });

  it("显式 VOICE_MOCK 开启时强制所有驱动为模拟", () => {
    expect(getMockFlags({
      appId: "real", secretId: "real", secretKey: "real", voiceType: 1,
      llmBaseUrl: "https://example.com", llmApiKey: "key", llmModel: "m",
      fallbackBaseUrl: "https://example.com", fallbackApiKey: "key", fallbackModel: "m",
      searchTimeoutMs: 1, ttsChunkChars: 100, streamTimeoutMs: 1,
    })).toMatchObject({ forced: true, asr: true, llm: true, tts: true });
  });
});

describe("voice mock HTTP driver", () => {
  it("返回服务状态和模拟驱动标记", async () => {
    const response = await voiceRoutes.request("/status");
    expect(response.status).toBe(200);
    const data = await response.json() as { mock: { forced: boolean; asr: boolean; llm: boolean; tts: boolean } };
    expect(data.mock.forced).toBe(true);
    expect(data.mock.asr && data.mock.llm && data.mock.tts).toBe(true);
  });

  it("ASR 签名接口在模拟模式返回浏览器模拟驱动", async () => {
    const response = await voiceRoutes.request("/asr-sign");
    expect(response.status).toBe(200);
    const data = await response.json() as { mock: boolean; url: string; driver: string };
    expect(data.mock).toBe(true);
    expect(data.url).toBe("");
    expect(data.driver).toContain("simulation");
  });

  it("非流式 LLM 接口返回模拟回答", async () => {
    const response = await voiceRoutes.request("/llm-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "响应慢怎么办？" }] }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { text: string; mock: boolean; model: string };
    expect(data.mock).toBe(true);
    expect(data.model).toContain("mock");
    expect(data.text).toContain("模拟");
  });

  it("流式 LLM 接口输出 meta/delta/done SSE 事件", async () => {
    const response = await voiceRoutes.request("/llm-stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "演示打断和首句播报" }] }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const raw = await response.text();
    const events = raw
      .split("\n\n")
      .map((block) => block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join(""))
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; text?: string; mock?: boolean });

    expect(events[0]?.type).toBe("meta");
    expect(events[0]?.mock).toBe(true);
    expect(events.some((event) => event.type === "delta" && event.text)).toBe(true);
    const done = events.find((event) => event.type === "done");
    expect(done?.text).toContain("模拟");
    const deltaText = events.filter((event) => event.type === "delta").map((event) => event.text || "").join("");
    expect(deltaText).toBe(done?.text);
  });

  it("TTS 模拟接口返回可播放的 WAV base64", async () => {
    const response = await voiceRoutes.request("/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "第一句。第二句。" }),
    });
    expect(response.status).toBe(200);
    const data = await response.json() as { audio: string; mime: string; mock: boolean };
    expect(data.mock).toBe(true);
    expect(data.mime).toBe("audio/wav");
    const binary = Buffer.from(data.audio, "base64");
    expect(binary.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(binary.subarray(8, 12).toString("ascii")).toBe("WAVE");
  });

  it("拒绝空文本和不完整消息", async () => {
    const ttsResponse = await voiceRoutes.request("/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    expect(ttsResponse.status).toBe(400);

    const chatResponse = await voiceRoutes.request("/llm-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [] }),
    });
    expect(chatResponse.status).toBe(400);
  });
});
