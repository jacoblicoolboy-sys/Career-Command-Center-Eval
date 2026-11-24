import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  LoaderCircle,
  Sparkles,
  CircleAlert,
  Check,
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ModuleStatus, ProjectModuleDraft } from "@contracts/progressBoard";

const STATUS_OPTIONS: Array<{ value: ModuleStatus; label: string }> = [
  { value: "todo", label: "待启动" },
  { value: "developing", label: "开发中" },
  { value: "testing", label: "测试中" },
  { value: "done", label: "已完成" },
  { value: "paused", label: "暂停" },
];

type Stage = "idle" | "recording" | "transcribing" | "parsing" | "editing";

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
  const [draft, setDraft] = useState<ProjectModuleDraft | null>(null);
  const [aiNotice, setAiNotice] = useState("");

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
          setError("录音太短，请重新录制一段模块描述。");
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

  const parseModuleText = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("请先提供一段模块描述或语音转写文本。");
      return;
    }
    setError("");
    setAiNotice("");
    setStage("parsing");
    try {
      const data = await postJSON<{ moduleDraft?: ProjectModuleDraft; notice?: string; error?: string }>(
        "/api/ai",
        { text: trimmed, scene: "progress-module" },
      );
      if (!data.moduleDraft) throw new Error(data.error || "没有生成模块结构");
      setDraft(data.moduleDraft);
      setAiNotice(data.notice || "");
      setStage("editing");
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

  const handleApply = () => {
    if (!draft) return;
    const normalized: ProjectModuleDraft = {
      name: draft.name.trim() || "未命名模块",
      description: draft.description.trim(),
      status: draft.status,
      progress: draft.progress,
      currentGoal: draft.currentGoal.trim(),
      nextGoal: draft.nextGoal.trim(),
      longTermGoal: draft.longTermGoal.trim(),
      remark: draft.remark.trim(),
    };
    onApplyDraft(normalized);
    setDraft(null);
    setTranscript("");
    setError("");
    setAiNotice("");
    setStage("idle");
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) cancelRecording();
    onOpenChange(nextOpen);
  };

  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="pb-theme max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mic className="size-4 text-board-live" />
            语音录入模块
          </DialogTitle>
          <DialogDescription>
            复用记事本的 /api/stt 与 /api/ai 链路；AI 只生成单个模块草稿，确认后填入模块表单。
          </DialogDescription>
        </DialogHeader>

        {stage !== "editing" || !draft ? (
          <div className="space-y-4 py-2">
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-board-line bg-board-panel2/40 p-4">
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
                <span className="font-mono text-xs text-board-crit">● REC {mm}:{ss}</span>
              )}
              <span className="text-xs leading-5 text-board-dim">
                口述示例：「简历解析模块，开发中，进度 40%，当前在对接招聘网站的字段映射；下周做 PDF 导出，备注需要处理图片版简历。」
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
                  className="border-board-line bg-board-panel"
                  disabled={busy || !transcript.trim()}
                  onClick={() => parseModuleText(transcript)}
                >
                  <Sparkles className="mr-1.5 size-4" />
                  生成模块结构
                </Button>
              </div>
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-sm border border-board-crit/30 bg-board-crit/5 p-3 text-sm text-board-crit">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 py-2">
            {aiNotice && (
              <div className="rounded-sm border border-board-warn/30 bg-board-warn/5 p-3 text-xs leading-5 text-board-warn">
                {aiNotice}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="label-tech">模块名称</label>
                <Input
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="模块名称"
                />
              </div>
              <div className="space-y-2">
                <label className="label-tech">状态</label>
                <Select
                  value={draft.status}
                  onValueChange={(value) => setDraft({ ...draft, status: value as ModuleStatus })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="label-tech">
                进度：{String(draft.progress).padStart(3, "0")}%
              </label>
              <input
                type="range"
                min="0"
                max="100"
                value={draft.progress}
                onChange={(event) => setDraft({ ...draft, progress: Number(event.target.value) })}
                className="w-full accent-[#1b6b5a]"
              />
            </div>

            <div className="space-y-2">
              <label className="label-tech">详情（口述内容的完整整理，展开卡片时展示）</label>
              <Textarea
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                rows={3}
                placeholder="模块的详细说明、背景、做法等"
              />
            </div>

            <div className="space-y-2">
              <label className="label-tech">当前目标</label>
              <Textarea
                value={draft.currentGoal}
                onChange={(event) => setDraft({ ...draft, currentGoal: event.target.value })}
                rows={2}
                placeholder="现阶段正在做什么"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">下一阶段目标</label>
              <Textarea
                value={draft.nextGoal}
                onChange={(event) => setDraft({ ...draft, nextGoal: event.target.value })}
                rows={2}
                placeholder="完成当前后要做什么"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">长远目标</label>
              <Textarea
                value={draft.longTermGoal}
                onChange={(event) => setDraft({ ...draft, longTermGoal: event.target.value })}
                rows={2}
                placeholder="这个模块最终形态"
              />
            </div>
            <div className="space-y-2">
              <label className="label-tech">备注</label>
              <Textarea
                value={draft.remark}
                onChange={(event) => setDraft({ ...draft, remark: event.target.value })}
                rows={2}
                placeholder="其他说明、风险、依赖等"
              />
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-sm border border-board-crit/30 bg-board-crit/5 p-3 text-sm text-board-crit">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {stage === "editing" && draft && (
            <Button type="button" variant="ghost" onClick={() => setStage("idle")}>
              返回文本
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={saving}>
            取消
          </Button>
          {stage === "editing" && draft && (
            <Button type="button" onClick={handleApply} disabled={saving}>
              <Check className="mr-1.5 size-4" />
              填入模块表单
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
