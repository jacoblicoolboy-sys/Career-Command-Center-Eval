import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildFfmpegWavArgs, shouldTranscodeForFunasr, transcodeAudioToWav16k } from "./notepadAudio";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

describe("R7 FunASR 本地音频转码", () => {
  it("生成 16kHz 单声道 WAV 的 FFmpeg 参数", () => {
    const args = buildFfmpegWavArgs("/tmp/input.webm", "/tmp/output.wav");
    expect(args).toContain("-i");
    expect(args).toContain("/tmp/input.webm");
    expect(args).toEqual(expect.arrayContaining(["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "/tmp/output.wav"]));
  });

  it("只对解码/格式类 400 或 415 触发转码", () => {
    expect(shouldTranscodeForFunasr(415, "unsupported media type")).toBe(true);
    expect(shouldTranscodeForFunasr(400, "could not decode codec")).toBe(true);
    expect(shouldTranscodeForFunasr(400, "missing model field")).toBe(false);
    expect(shouldTranscodeForFunasr(500, "decode failed")).toBe(false);
  });

  it.runIf(hasFfmpeg)("可用 FFmpeg 时把 WebM 转为 16kHz 单声道 WAV", async () => {
    const fixtureDir = mkdtempSync(path.join(tmpdir(), "notepad-audio-fixture-"));
    const inputPath = path.join(fixtureDir, "tone.webm");
    const generated = spawnSync("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
      "-c:a", "libopus", inputPath,
    ]);
    expect(generated.status).toBe(0);

    const webm = new Uint8Array(readFileSync(inputPath));
    const wav = await transcodeAudioToWav16k(webm, "webm");
    expect(Buffer.from(wav.slice(0, 4)).toString("ascii")).toBe("RIFF");
    expect(Buffer.from(wav.slice(8, 12)).toString("ascii")).toBe("WAVE");

    rmSync(fixtureDir, { recursive: true, force: true });
  });
});
