import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/i;

export function buildFfmpegWavArgs(inputPath: string, outputPath: string): string[] {
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ];
}

export function shouldTranscodeForFunasr(status: number, detail: string): boolean {
  if (status === 415) return true;
  if (status !== 400) return false;
  return /(decode|codec|format|audio|ffmpeg|invalid|unsupported|cannot|could not)/i.test(String(detail || ""));
}

export async function transcodeAudioToWav16k(data: Uint8Array, sourceExtension = "bin"): Promise<Uint8Array> {
  const extension = SAFE_EXTENSION.test(sourceExtension) ? sourceExtension.toLowerCase() : "bin";
  const directory = await mkdtemp(path.join(tmpdir(), "notepad-audio-"));
  const inputPath = path.join(directory, `input.${extension}`);
  const outputPath = path.join(directory, "output-16k-mono.wav");

  try {
    await writeFile(inputPath, data);
    await new Promise<void>((resolve, reject) => {
      const child = spawn("ffmpeg", buildFfmpegWavArgs(inputPath, outputPath), {
        stdio: ["ignore", "ignore", "pipe"],
      });
      let stderr = "";
      child.stderr?.on("data", chunk => {
        stderr += chunk.toString("utf8");
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      child.on("error", error => reject(error));
      child.on("close", code => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg 转码失败（exit ${code ?? "unknown"}）：${stderr.slice(-500)}`));
      });
    });
    return new Uint8Array(await readFile(outputPath));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
