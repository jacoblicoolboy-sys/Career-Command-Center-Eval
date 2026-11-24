import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  LoaderCircle,
  Sparkles,
  Plus,
  Trash2,
  ArrowLeft,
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ModuleStatus, ProjectDraft, ProjectModuleDraft } from "@contracts/progressBoard";

const STATUS_OPTIONS: Array<{ value: ModuleStatus; label: string }> = [
  { value: "todo", label: "待启动" },
  { value: "developing", label: "开发中" },
  { value: "testing", label: "测试中" },
  { value: "done", label: "已完成" },
  { value: "paused", label: "暂停" },
];

type Stage = "idle" | "recording" | "transcribing" | "parsing" | "editing";

interface VoiceProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveDraft: (draft: ProjectDraft) => Promise<boolean>;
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

function emptyModule(): ProjectModuleDraft {
  return {
    name: "",
    description: "",
    status: "todo",
    progress: 0,
    currentGoal: "",
    nextGoal: "",
    longTermGoal: "",
    remark: "",
  };
}

export default function VoiceProjectDialog({
  open,
  onOpenChange,
  onSaveDraft,
  saving,
}: VoiceProjectDialogProps) {
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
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
      setError("当前浏览器不支持录音，可直接在下方粘贴项目描述后生成结构。");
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
          setError("录音太短，请重新按住/点击录制一段项目描述。");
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
        ? "麦克风权限被拒绝。可在浏览器地址栏允许麦克风，或直接粘贴项目描述。"
        : `无法启动录音：${message}。也可以直接粘贴项目描述。`);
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

  const parseProjectText = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("请先提供一段项目描述或语音转写文本。");
      return;
    }
    setError("");
    setAiNotice("");
    setStage("parsing");
    try {
      const data = await postJSON<{ projectDraft?: ProjectDraft; notice?: string; error?: string }>(
        "/api/ai",
        { text: trimmed, scene: "progress-project" },
      );
      if (!data.projectDraft) throw new Error(data.error || "没有生成项目结构");
      setDraft(data.projectDraft);
      setAiNotice(data.notice || "");
      setStage("editing");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 项目解析失败");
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
      await parseProjectText(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "语音转写失败");
      setStage("idle");
    }
  };

  const updateModule = (index: number, patch: Partial<ProjectModuleDraft>) => {
    setDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        modules: current.modules.map((module, moduleIndex) =>
          moduleIndex === index ? { ...module, ...patch } : module
        ),
      };
    });
  };

  const addModule = () => {
    setDraft((current) => current
      ? { ...current, modules: [...current.modules, emptyModule()] }
      : current);
  };

  const removeModule = (index: number) => {
    setDraft((current) => current
      ? { ...current, modules: current.modules.filter((_, moduleIndex) => moduleIndex !== index) }
      : current);
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    if (!draft.projectName.trim()) {
      setError("请填写项目名称");
      return;
    }
    const normalized: ProjectDraft = {
      ...draft,
      projectName: draft.projectName.trim(),
      description: draft.description.trim(),
      modules: draft.modules
        .map((module) => ({
          ...module,
          name: module.name.trim() || "未命名模块",
          description: module.description.trim(),
          currentGoal: module.currentGoal.trim(),
          nextGoal: module.nextGoal.trim(),
          longTermGoal: module.longTermGoal.trim(),
          remark: module.remark.trim(),
        })),
    };
    const ok = await onSaveDraft(normalized);
    if (ok) {
      setDraft(null);
      setTranscript("");
      setError("");
      setAiNotice("");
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
      <DialogContent className="pb-theme max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mic className="size-4 text-board-live" />
            语音录入项目
          </DialogTitle>
          <DialogDescription>
            复用记事本的 /api/stt 与 /api/ai 链路；AI 只生成草稿，确认或修改后才会保存到看板。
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
                口述示例：「新增一个求职助手项目，目前岗位聚合模块开发中，进度 40%，正在对接招聘网站；测试模块下周开始，备注需要处理动态页面。」
              </span>
            </div>

            <div className="space-y-2">
              <label className="label-tech">转写文本（可编辑后再生成结构）</label>
              <Textarea
                value={transcript}
                onChange={(event) => setTranscript(event.target.value)}
                rows={6}
                placeholder="录音转写会出现在这里；没有麦克风或 Key 时，也可以直接粘贴项目描述。"
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  className="border-board-line bg-board-panel"
                  disabled={busy || !transcript.trim()}
                  onClick={() => parseProjectText(transcript)}
                >
                  <Sparkles className="mr-1.5 size-4" />
                  生成项目结构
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
          <div className="space-y-5 py-2">
            {aiNotice && (
              <div className="rounded-sm border border-board-warn/30 bg-board-warn/5 p-3 text-xs leading-5 text-board-warn">
                {aiNotice}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="label-tech">项目名称</label>
                <Input
                  value={draft.projectName}
                  onChange={(event) => setDraft({ ...draft, projectName: event.target.value })}
                  placeholder="项目名称"
                />
              </div>
              <div className="space-y-2">
                <label className="label-tech">项目描述</label>
                <Input
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  placeholder="一句话描述"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="label-tech">模块 / 进展条目（可修改）</div>
                <Button type="button" size="sm" variant="outline" className="border-board-line bg-board-panel" onClick={addModule}>
                  <Plus className="mr-1 size-3.5" />
                  添加模块
                </Button>
              </div>

              {draft.modules.length === 0 && (
                <div className="rounded-md border border-dashed border-board-line p-4 text-center text-xs text-board-dim">
                  暂无模块，可点击「添加模块」补充状态、进度和备注。
                </div>
              )}

              {draft.modules.map((module, index) => (
                <div key={index} className="space-y-3 rounded-md border border-board-line bg-board-panel2/30 p-4">
                  <div className="flex items-start gap-3">
                    <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_150px_130px]">
                      <Input
                        value={module.name}
                        onChange={(event) => updateModule(index, { name: event.target.value })}
                        placeholder="模块名称"
                      />
                      <Select
                        value={module.status}
                        onValueChange={(value) => updateModule(index, { status: value as ModuleStatus })}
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
                      <div className="flex items-center gap-2 px-1 font-mono text-xs text-board-dim">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={module.progress}
                          onChange={(event) => updateModule(index, { progress: Number(event.target.value) })}
                          className="w-full accent-[#1b6b5a]"
                          aria-label={`${module.name || "模块"}进度`}
                        />
                        <span className="w-9 text-right text-board-strong">{module.progress}%</span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 shrink-0 hover:bg-board-crit/10"
                      onClick={() => removeModule(index)}
                      aria-label="删除模块"
                    >
                      <Trash2 className="size-3.5 text-board-crit" />
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Textarea
                      rows={2}
                      value={module.description}
                      onChange={(event) => updateModule(index, { description: event.target.value })}
                      placeholder="详情：模块的详细说明、背景、做法等"
                    />
                    <Textarea
                      rows={2}
                      value={module.currentGoal}
                      onChange={(event) => updateModule(index, { currentGoal: event.target.value })}
                      placeholder="当前目标"
                    />
                    <Textarea
                      rows={2}
                      value={module.nextGoal}
                      onChange={(event) => updateModule(index, { nextGoal: event.target.value })}
                      placeholder="下一阶段目标"
                    />
                    <Textarea
                      rows={2}
                      value={module.longTermGoal}
                      onChange={(event) => updateModule(index, { longTermGoal: event.target.value })}
                      placeholder="长期目标"
                    />
                    <Textarea
                      rows={2}
                      value={module.remark}
                      onChange={(event) => updateModule(index, { remark: event.target.value })}
                      placeholder="备注、风险、依赖"
                    />
                  </div>
                </div>
              ))}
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
            <Button type="button" variant="ghost" onClick={() => setStage(transcript ? "idle" : "idle")}>
              <ArrowLeft className="mr-1.5 size-4" />
              返回文本
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={saving}>
            取消
          </Button>
          {stage === "editing" && draft && (
            <Button type="button" onClick={handleSave} disabled={saving}>
              {saving && <LoaderCircle className="mr-1.5 size-4 animate-spin" />}
              {saving ? "保存中…" : "确认并保存到看板"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
