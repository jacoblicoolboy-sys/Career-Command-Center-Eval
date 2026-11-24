import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  LoaderCircle,
  Sparkles,
  CircleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ProjectModuleDraft } from "@contracts/progressBoard";

type Stage = "idle" | "recording" | "transcribing" | "parsing";

interface VoiceModuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyDraft: (draft: ProjectModuleDraft) => void;
  saving: boolean;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) ?? "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("读取录音文件失败"));
    reader.readAsDataURL(blob);
  });
}

async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `请求失败（${response.status}）`);
  }
  return data;
}

export default function VoiceModuleDialog({
  open,
  onOpenChange,
  onApplyDraft,
  saving,
}: VoiceModuleDialogProps) {
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);

  const busy = stage === "transcribing" || stage === "parsing" || saving;

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const resetRecordingState = () => {
    clearTimer();
    recorderRef.current = null;
    chunksRef.current = [];
    setSeconds(0);
  };

  const cancelRecording = () => {
    cancelledRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // 忽略重复 stop
      }
    } else {
      releaseStream();
      resetRecordingState();
      setStage((current) => (current === "recording" ? "idle" : current));
    }
  };

  useEffect(() => {
    if (!open) {
      cancelledRef.current = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // 关闭弹窗时尽力停止
        }
      }
      clearTimer();
      releaseStream();
    }
  }, [open]);

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("当前浏览器不支持录音，可直接在下方粘贴模块描述后生成。");
      return;
    }
    setError("");
    cancelledRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 16000 })
        : new MediaRecorder(stream, { audioBitsPerSecond: 16000 });
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        releaseStream();
        resetRecordingState();
        if (wasCancelled) {
          setStage("idle");
          return;
        }
        if (blob.size < 800) {
          setError("录音太短，请重新录制模块描述。");
          setStage("idle");
          return;
        }
        await transcribeAndParse(blob);
      };

      recorder.start();
      setSeconds(0);
      setStage("recording");
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch (err) {
      releaseStream();
      resetRecordingState();
      const message = err instanceof Error ? err.message : String(err);
      setError(/denied|NotAllowed/i.test(message)
        ? "麦克风权限被拒绝。可在浏览器地址栏允许麦克风，或直接粘贴模块描述。"
        : `无法启动录音：${message}。也可以直接粘贴模块描述。`);
      setStage("idle");
    }
  };

  const stopRecording = () => {
    cancelledRef.current = false;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  const resetTranscript = () => {
    setTranscript("");
    setError("");
  };

  // AI 整理成功后不再展示结构化预览：直接回填模块表单，由负责人在模块弹窗里决定是否保存。
  const applyResult = (moduleDraft: ProjectModuleDraft) => {
    const normalized: ProjectModuleDraft = {
      name: moduleDraft.name.trim() || "未命名模块",
      description: moduleDraft.description.trim(),
      status: moduleDraft.status,
      progress: moduleDraft.progress,
      remark: moduleDraft.remark.trim(),
    };
    resetTranscript();
    setStage("idle");
    onApplyDraft(normalized);
  };

  const parseModuleText = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("请先提供一段模块描述或语音转写文本。");
      return;
    }
    setError("");
    setStage("parsing");
    try {
      const data = await postJSON<{ moduleDraft?: ProjectModuleDraft; error?: string }>(
        "/api/ai",
        { text: trimmed, scene: "progress-module" },
      );
      if (!data.moduleDraft) throw new Error(data.error || "没有生成模块结构");
      applyResult(data.moduleDraft);
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 模块解析失败");
      setStage("idle");
    }
  };

  const transcribeAndParse = async (blob: Blob) => {
    setStage("transcribing");
    setError("");
    try {
      const audioBase64 = await blobToBase64(blob);
      const stt = await postJSON<{ text?: string; error?: string }>("/api/stt", {
        audio_base64: audioBase64,
        mime: blob.type || "audio/webm",
      });
      const text = (stt.text || "").trim();
      if (!text) throw new Error(stt.error || "没有识别到有效语音");
      setTranscript(text);
      await parseModuleText(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "语音转写失败");
      setStage("idle");
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) cancelRecording();
    onOpenChange(nextOpen);
  };

  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mic className="size-4 text-live" />
            语音录入模块
          </DialogTitle>
          <DialogDescription>
            复用记事本的 /api/stt 与 /api/ai 链路；AI 整理后直接填入模块表单，由你决定是否保存。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-panel2/40 p-4">
            {stage === "recording" ? (
              <Button type="button" variant="destructive" onClick={stopRecording}>
                <Square className="mr-1.5 size-4" />
                停止并识别 {mm}:{ss}
              </Button>
            ) : (
              <Button type="button" onClick={startRecording} disabled={busy}>
                {stage === "transcribing" || stage === "parsing" ? (
                  <LoaderCircle className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <Mic className="mr-1.5 size-4" />
                )}
                {stage === "transcribing"
                  ? "语音转写中…"
                  : stage === "parsing"
                    ? "AI 整理结构中…"
                    : "开始录音"}
              </Button>
            )}
            {stage === "recording" && (
              <span className="font-mono text-xs text-crit">● REC {mm}:{ss}</span>
            )}
            <span className="text-xs leading-5 text-dim">
              口述示例：「简历解析模块，开发中，进度 40%，现在对接招聘网站的字段映射，备注需要处理图片版简历。」
            </span>
          </div>

          <div className="space-y-2">
            <label className="label-tech">转写文本（可编辑后再生成结构）</label>
            <Textarea
              value={transcript}
              onChange={(event) => setTranscript(event.target.value)}
              rows={5}
              placeholder="录音转写会出现在这里；没有麦克风或 Key 时，也可以直接粘贴模块描述。"
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                className="border-line bg-panel"
                disabled={busy || !transcript.trim()}
                onClick={() => parseModuleText(transcript)}
              >
                <Sparkles className="mr-1.5 size-4" />
                生成模块结构
              </Button>
            </div>
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-sm border border-crit/30 bg-crit/5 p-3 text-sm text-crit">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={saving}>
            取消
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
