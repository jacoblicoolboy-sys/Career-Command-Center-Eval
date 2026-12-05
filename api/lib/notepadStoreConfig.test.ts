import { afterEach, describe, expect, it } from "vitest";
import { defaultConfig } from "./notepadStore";

const saved = {
  NOTEPAD_STT_PROVIDER: process.env.NOTEPAD_STT_PROVIDER,
  NOTEPAD_STT_BASE_URL: process.env.NOTEPAD_STT_BASE_URL,
  NOTEPAD_STT_MODEL: process.env.NOTEPAD_STT_MODEL,
  NOTEPAD_STT_API_KEY: process.env.NOTEPAD_STT_API_KEY,
  NOTEPAD_STT_LOCAL_TOKEN: process.env.NOTEPAD_STT_LOCAL_TOKEN,
  AI_BASE_URL: process.env.AI_BASE_URL,
  SILICONFLOW_API_KEY: process.env.SILICONFLOW_API_KEY,
  AI_API_KEY: process.env.AI_API_KEY,
};

function restore() {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(restore);

describe("R7 notepad STT default config", () => {
  it("keeps SiliconFlow defaults when new variables are absent", () => {
    delete process.env.NOTEPAD_STT_PROVIDER;
    delete process.env.NOTEPAD_STT_BASE_URL;
    delete process.env.NOTEPAD_STT_MODEL;
    delete process.env.NOTEPAD_STT_API_KEY;
    delete process.env.NOTEPAD_STT_LOCAL_TOKEN;
    process.env.AI_BASE_URL = "https://api.siliconflow.cn/v1";
    process.env.SILICONFLOW_API_KEY = "server-key";
    delete process.env.AI_API_KEY;

    const config = defaultConfig();
    expect(config.stt_provider).toBe("siliconflow");
    expect(config.stt_base_url).toBe("https://api.siliconflow.cn/v1");
    expect(config.stt_model).toBe("FunAudioLLM/SenseVoiceSmall");
    expect(config.stt_api_key).toBe("server-key");
    expect(config.stt_local_token).toBe("");
  });

  it("supports explicit funasr-local defaults without reusing the LLM URL or key", () => {
    process.env.NOTEPAD_STT_PROVIDER = "funasr-local";
    delete process.env.NOTEPAD_STT_BASE_URL;
    delete process.env.NOTEPAD_STT_MODEL;
    delete process.env.NOTEPAD_STT_API_KEY;
    delete process.env.NOTEPAD_STT_LOCAL_TOKEN;
    process.env.AI_BASE_URL = "https://llm.example/v1";
    process.env.SILICONFLOW_API_KEY = "llm-key";

    const config = defaultConfig();
    expect(config.stt_provider).toBe("funasr-local");
    expect(config.stt_base_url).toBe("http://127.0.0.1:8000/v1");
    expect(config.stt_model).toBe("sensevoice");
    expect(config.stt_api_key).toBe("");
    expect(config.stt_local_token).toBe("");
  });

  it("honors explicit local base URL/model/token", () => {
    process.env.NOTEPAD_STT_PROVIDER = "funasr-local";
    process.env.NOTEPAD_STT_BASE_URL = "https://funasr.internal.example/v1";
    process.env.NOTEPAD_STT_MODEL = "sensevoice";
    process.env.NOTEPAD_STT_LOCAL_TOKEN = "proxy-token";
    const config = defaultConfig();
    expect(config.stt_base_url).toBe("https://funasr.internal.example/v1");
    expect(config.stt_model).toBe("sensevoice");
    expect(config.stt_local_token).toBe("proxy-token");
  });
});
