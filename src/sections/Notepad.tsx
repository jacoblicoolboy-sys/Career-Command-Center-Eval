import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Edit3,
  FilePlus2,
  LoaderCircle,
  Mic,
  MicOff,
  NotebookPen,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { SectionHeader, Tag } from "@/components/chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Board = "todo" | "note";
type ItemSource = "manual" | "ai" | "local";
type ItemKind = "todo" | "note";
type BusyState = "ai" | "stt" | "";

type NoteItem = {
  id: string;
  title: string;
  brief: string;
  detail: string;
  due: string;
  done: boolean;
  doneAt: string;
  created: string;
  source: ItemSource;
  kind: ItemKind;
};

type ParsedItem = Pick<NoteItem, "title" | "brief" | "detail" | "due">;

type ModelOption = {
  id: string;
  name: string;
  provider: string;
  cost: "free" | "credits";
  costLabel: string;
  description: string;
  configured: boolean;
};

type NotesStatus = {
  ai: { configured: boolean; defaultModel: string; models: ModelOption[] };
  stt: { configured: boolean; model: string };
};

const ITEM_STORAGE_KEY = "career-ops-notepad-items-v1";
const BOARD_STORAGE_KEY = "career-ops-notepad-board-v1";
const AI_PREF_STORAGE_KEY = "career-ops-notepad-ai-enabled-v1";
const AUTO_SEND_STORAGE_KEY = "career-ops-notepad-auto-send-v1";
const MODEL_STORAGE_KEY = "career-ops-notepad-model-v1";

const TODO_FILTERS = [
  { id: "all", name: "全部" },
  { id: "active", name: "待办" },
  { id: "today", name: "今天" },
  { id: "done", name: "已完成" },
] as const;

type TodoFilter = (typeof TODO_FILTERS)[number]["id"];
const NOTE_FILTERS = [
  { id: "all", name: "全部" },
  { id: "week", name: "最近 7 天" },
] as const;
type NoteFilter = (typeof NOTE_FILTERS)[number]["id"];

const CN_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};
const WEEKDAY_CN: Record<string, number> = {
  一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6,
  1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6,
};
const PERIOD_HOUR: Record<string, number> = {
  凌晨: 6, 清晨: 7, 早上: 8, 早晨: 8, 上午: 9, 中午: 12,
  午后: 14, 下午: 14, 傍晚: 18, 晚上: 20, 夜里: 21, 晚: 20,
};
const PM_WORDS = new Set(["午后", "下午", "傍晚", "晚上", "夜里", "晚"]);
const FILLER_PREFIX = /^(?:帮我|请|请你|麻烦|烦请|给我|提醒我|记住|记得|别忘了|别忘记|记一下|记下|记个|记一记|记录一下|添加|新增|新建|创建|要|我得|我需要|我想)+/;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toLocalMinute(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatMinute(value: string) {
  if (!value) return "";
  const [date, time] = value.split("T");
  const [, month, day] = date.split("-");
  return `${Number(month)}月${Number(day)}日 ${time || ""}`.trim();
}

function formatCreated(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().slice(0, 8);
  return Math.random().toString(16).slice(2, 10);
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 私密模式或存储满时静默降级；列表仍保留在当前页面状态里。
  }
}

function normalizeStoredItems(value: unknown): NoteItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const kind: ItemKind = raw.kind === "note" ? "note" : "todo";
    const source: ItemSource = raw.source === "ai" ? "ai" : raw.source === "local" ? "local" : "manual";
    return [{
      id: String(raw.id || makeId()),
      title: String(raw.title || "未命名事项").slice(0, 60),
      brief: String(raw.brief || "").slice(0, 120),
      detail: String(raw.detail || "").slice(0, 3000),
      due: String(raw.due || ""),
      done: Boolean(raw.done),
      doneAt: String(raw.doneAt || ""),
      created: String(raw.created || new Date().toISOString()),
      source,
      kind,
    }];
  });
}

function cnToInt(value: string) {
  const source = value.trim();
  if (!source) return null;
  if (/^\d+$/.test(source)) return Number(source);
  if (source === "十") return 10;
  if (source.startsWith("十")) return 10 + (CN_DIGITS[source.slice(1)] || 0);
  if (source.includes("十")) {
    const [head, tail] = source.split("十");
    return (CN_DIGITS[head] || 1) * 10 + (tail ? (CN_DIGITS[tail] || 0) : 0);
  }
  return CN_DIGITS[source] ?? null;
}

type DueResult = { due: string | null; spans: Array<[number, number]> };

function matchSpan(match: RegExpMatchArray): [number, number] {
  const start = match.index ?? 0;
  return [start, start + match[0].length];
}

function parseDue(text: string): DueResult {
  const now = new Date();
  const spans: Array<[number, number]> = [];
  let date: Date | null = null;
  let hour: number | null = null;
  let minute = 0;
  let period = "";

  const relativeHour = text.match(/(\d{1,3}|[一二两三四五六七八九十]+)\s*个?\s*小时\s*(?:后|以后|之后)/);
  const relativeMinute = text.match(/(\d{1,3}|[一二两三四五六七八九十]+)\s*分钟\s*(?:后|以后|之后)/);
  const halfHour = text.match(/半\s*个?\s*小时\s*(?:后|以后|之后)/);
  if (halfHour) {
    return { due: toLocalMinute(new Date(now.getTime() + 30 * 60_000)), spans: [matchSpan(halfHour)] };
  }
  if (relativeHour) {
    const count = cnToInt(relativeHour[1]) || 1;
    return { due: toLocalMinute(new Date(now.getTime() + count * 60 * 60_000)), spans: [matchSpan(relativeHour)] };
  }
  if (relativeMinute) {
    const count = cnToInt(relativeMinute[1]) || 10;
    return { due: toLocalMinute(new Date(now.getTime() + count * 60_000)), spans: [matchSpan(relativeMinute)] };
  }

  const absoluteDate = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/);
  const monthDate = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (absoluteDate) {
    const candidate = new Date(Number(absoluteDate[1]), Number(absoluteDate[2]) - 1, Number(absoluteDate[3]));
    if (!Number.isNaN(candidate.getTime())) {
      date = candidate;
      spans.push(matchSpan(absoluteDate));
    }
  } else if (monthDate) {
    let candidate = new Date(now.getFullYear(), Number(monthDate[1]) - 1, Number(monthDate[2]));
    if (candidate.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
      candidate = new Date(now.getFullYear() + 1, Number(monthDate[1]) - 1, Number(monthDate[2]));
    }
    if (!Number.isNaN(candidate.getTime())) {
      date = candidate;
      spans.push(matchSpan(monthDate));
    }
  }

  if (!date) {
    const relativeDays: Array<[string, number]> = [["大后天", 3], ["后天", 2], ["明天", 1], ["明日", 1], ["今天", 0], ["今日", 0]];
    for (const [word, delta] of relativeDays) {
      const match = text.match(word);
      if (match) {
        date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
        spans.push(matchSpan(match));
        break;
      }
    }
  }

  if (!date) {
    const weekday = text.match(/(下下|下|本|这|这个)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/);
    if (weekday) {
      const weekdayIndex = WEEKDAY_CN[weekday[2]];
      if (typeof weekdayIndex === "number") {
        const weeks = weekday[1] === "下下" ? 2 : weekday[1] === "下" ? 1 : 0;
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
        date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + weeks * 7 + (weekdayIndex === 0 ? 6 : weekdayIndex - 1));
        if (!weekday[1] && date.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
          date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7);
        }
        spans.push(matchSpan(weekday));
      }
    }
  }

  const mergedDayPeriod = text.match(/(今|明|昨|后)(晚|早)/);
  if (mergedDayPeriod) {
    const delta = { 今: 0, 明: 1, 昨: -1, 后: 2 }[mergedDayPeriod[1]] || 0;
    if (!date) date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
    period = mergedDayPeriod[2] === "晚" ? "晚上" : "早上";
    spans.push(matchSpan(mergedDayPeriod));
  }

  if (!period) {
    const periodMatch = text.match(/(凌晨|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里)/);
    if (periodMatch) {
      period = periodMatch[1];
      spans.push(matchSpan(periodMatch));
    }
  }

  const colonTime = text.match(/(\d{1,2}|[一二两三四五六七八九十]+)\s*[:：]\s*(\d{1,2})/);
  const hourTime = text.match(/(\d{1,2}|[一二两三四五六七八九十]+)\s*[点時时]\s*(半|[1-5]?\d|[一二三四五六七八九十]+)?\s*分?/);
  if (colonTime) {
    hour = cnToInt(colonTime[1]);
    minute = cnToInt(colonTime[2]) || 0;
    spans.push(matchSpan(colonTime));
  } else if (hourTime) {
    hour = cnToInt(hourTime[1]);
    if (hourTime[2] === "半") minute = 30;
    else if (hourTime[2]) minute = cnToInt(hourTime[2]) || 0;
    else minute = 0;
    spans.push(matchSpan(hourTime));
  }

  if (hour === null && period) hour = PERIOD_HOUR[period];
  if (hour !== null && period) {
    if (PM_WORDS.has(period) && hour < 12 && hour !== 0) hour += 12;
    else if (period === "凌晨" && hour === 12) hour = 0;
    else if (period === "中午" && hour < 6) hour += 12;
  }
  if (hour === null) {
    if (!date) return { due: null, spans };
    hour = 9;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return { due: null, spans };

  const base = date || now;
  let due = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);
  if (!date && due.getTime() <= now.getTime()) due = new Date(due.getTime() + 24 * 60 * 60_000);
  return { due: toLocalMinute(due), spans };
}

function stripEdgePunctuation(value: string) {
  return value.replace(/^[\s，,、。:：]+|[\s，,、。:：]+$/g, "");
}

function localParse(text: string) {
  const source = text.trim();
  const { due, spans } = parseDue(source);
  let rest = source.split("").map((char, index) => (spans.some(([start, end]) => index >= start && index < end) ? " " : char)).join("");
  rest = rest.replace(/\s+/g, " ").trim();
  let next = rest;
  do {
    rest = next;
    next = stripEdgePunctuation(rest.replace(FILLER_PREFIX, ""));
  } while (next !== rest);
  rest = stripEdgePunctuation(rest.replace(/^(?:之前|以前|前|之后|以后|后|当天|截止|在)+/, ""));
  rest = rest.replace(/^[\s，,。；;！!？?、]+|[\s，,。；;！!？?、]+$/g, "");
  if (!rest) rest = source.replace(/\s+/g, " ").trim();

  const segments = rest.split(/[，,。；;！!？?\n]/).map((segment) => segment.trim()).filter(Boolean);
  const titleSource = segments[0] || rest;
  const title = titleSource.slice(0, 16) || "未命名事项";
  const extras: string[] = [];
  if (titleSource.length > 16) extras.push(titleSource.slice(16));
  extras.push(...segments.slice(1));
  return {
    item: {
      title,
      brief: extras.join("，").trim().slice(0, 50),
      detail: source,
      due: due || "",
    },
    reply: `记下了：${title}${due ? `（${formatMinute(due)}）` : ""}`,
  };
}

function dueChip(item: NoteItem) {
  if (item.kind === "note") return null;
  if (!item.due) return <Tag tone="dim">未设时间</Tag>;
  const dueDate = new Date(item.due);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
  if (item.done) return <Tag tone="dim">{formatMinute(item.due)}</Tag>;
  if (target < today) return <Tag tone="crit">逾期 · {formatMinute(item.due)}</Tag>;
  if (target === today) return <Tag tone="live">今天 · {formatMinute(item.due).split(" ").pop()}</Tag>;
  return <Tag tone="dim">{formatMinute(item.due)}</Tag>;
}

function sourceLabel(source: ItemSource) {
  if (source === "ai") return "AI 解析";
  if (source === "local") return "本地规则";
  return "手动";
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("读取录音失败。"));
    reader.readAsDataURL(blob);
  });
}

export default function Notepad() {
  const [items, setItems] = useState<NoteItem[]>(() => normalizeStoredItems(readStorage(ITEM_STORAGE_KEY, [])));
  const [board, setBoard] = useState<Board>(() => readStorage<Board>(BOARD_STORAGE_KEY, "todo"));
  const [aiEnabled, setAiEnabled] = useState<boolean>(() => readStorage<boolean>(AI_PREF_STORAGE_KEY, true));
  const [autoSend, setAutoSend] = useState<boolean>(() => readStorage<boolean>(AUTO_SEND_STORAGE_KEY, false));
  const [selectedModel, setSelectedModel] = useState<string>(() => readStorage<string>(MODEL_STORAGE_KEY, ""));
  const [status, setStatus] = useState<NotesStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<BusyState>("");
  const [todoFilter, setTodoFilter] = useState<TodoFilter>("all");
  const [noteFilter, setNoteFilter] = useState<NoteFilter>("all");
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualBrief, setManualBrief] = useState("");
  const [manualDetail, setManualDetail] = useState("");
  const [manualDue, setManualDue] = useState("");
  const [expandedId, setExpandedId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editBrief, setEditBrief] = useState("");
  const [editDetail, setEditDetail] = useState("");
  const [editDue, setEditDue] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderMimeRef = useRef("audio/webm");
  const submitTextRef = useRef<(value: string) => Promise<void>>(async () => {});

  useEffect(() => writeStorage(ITEM_STORAGE_KEY, items), [items]);
  useEffect(() => writeStorage(BOARD_STORAGE_KEY, board), [board]);
  useEffect(() => writeStorage(AI_PREF_STORAGE_KEY, aiEnabled), [aiEnabled]);
  useEffect(() => writeStorage(AUTO_SEND_STORAGE_KEY, autoSend), [autoSend]);
  useEffect(() => writeStorage(MODEL_STORAGE_KEY, selectedModel), [selectedModel]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/notes/status")
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as NotesStatus | { error?: string } | null;
        const isStatus = Boolean(payload && typeof payload === "object" && "ai" in payload && "stt" in payload);
        if (!response.ok || !isStatus) {
          const errorPayload = payload && typeof payload === "object" && "error" in payload ? payload.error : "";
          throw new Error(errorPayload || "状态读取失败");
        }
        if (cancelled) return;
        setStatus(payload as NotesStatus);
        setStatusError("");
      })
      .catch((reason) => {
        if (cancelled) return;
        setStatus(null);
        setStatusError(reason instanceof Error ? reason.message : "状态读取失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const models = useMemo(() => status?.ai.models || [], [status]);
  const selectedOption = useMemo(
    () => models.find((model) => model.id === selectedModel) || models.find((model) => model.id === status?.ai.defaultModel) || models[0] || null,
    [models, selectedModel, status?.ai.defaultModel],
  );
  const aiReady = Boolean(status?.ai.configured && selectedOption?.configured);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const addEntries = useCallback((entries: ParsedItem[], source: ItemSource, kind: ItemKind) => {
    const created = new Date().toISOString();
    const nextItems = entries.map((entry) => ({
      id: makeId(),
      title: entry.title.slice(0, 60) || "未命名事项",
      brief: entry.brief.slice(0, 120),
      detail: entry.detail.slice(0, 3000),
      due: kind === "todo" ? entry.due : "",
      done: false,
      doneAt: "",
      created,
      source,
      kind,
    }));
    setItems((current) => [...nextItems, ...current]);
    return nextItems;
  }, []);

  const submitText = useCallback(async (value: string) => {
    const text = value.trim();
    if (!text || busy) return;

    if (board === "note") {
      const title = text.split(/[，,。；;\n]/)[0]?.trim().slice(0, 16) || "未命名记录";
      addEntries([{ title, brief: "", detail: text, due: "" }], "manual", "note");
      setDraft("");
      setNotice("已记录。");
      return;
    }

    if (!aiEnabled || !aiReady) {
      const parsed = localParse(text);
      addEntries([parsed.item], "local", "todo");
      setDraft("");
      setNotice(aiEnabled ? "AI 模型未配置，已用本地规则记下。" : parsed.reply);
      return;
    }

    setBusy("ai");
    setNotice("");
    try {
      const response = await fetch("/api/notes/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, model: selectedOption?.id }),
      });
      const payload = await response.json().catch(() => null) as
        | { reply: string; items: ParsedItem[]; model: string; mode: string }
        | { error?: string }
        | null;
      if (!response.ok || !payload || !("items" in payload)) {
        const detail = payload && "error" in payload ? payload.error : "AI 解析失败";
        throw new Error(detail || "AI 解析失败");
      }
      const createdItems = addEntries(payload.items, "ai", "todo");
      setDraft("");
      setNotice(`${payload.reply}${createdItems.length > 1 ? `（拆成 ${createdItems.length} 条）` : ""} · ${selectedOption?.name || payload.model}`);
    } catch (reason) {
      const parsed = localParse(text);
      addEntries([parsed.item], "local", "todo");
      setDraft("");
      setNotice(`AI 解析失败（${reason instanceof Error ? reason.message : "未知错误"}），已用本地规则记下。`);
    } finally {
      setBusy("");
    }
  }, [addEntries, aiEnabled, aiReady, board, busy, selectedOption]);

  useEffect(() => {
    submitTextRef.current = submitText;
  }, [submitText]);

  const transcribeAudio = useCallback(async (blob: Blob) => {
    setBusy("stt");
    setNotice("");
    try {
      const audioBase64 = await blobToBase64(blob);
      const response = await fetch("/api/notes/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio_base64: audioBase64, mime: blob.type || recorderMimeRef.current }),
      });
      const payload = await response.json().catch(() => null) as { text?: string; error?: string; model?: string } | null;
      if (!response.ok || !payload?.text) {
        throw new Error(payload?.error || "语音转写失败");
      }
      setDraft(payload.text);
      setNotice(`语音已转写 · ${payload.model || status?.stt.model || ""}`);
      if (autoSend) await submitTextRef.current(payload.text);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "语音转写失败");
    } finally {
      setBusy("");
    }
  }, [autoSend, status?.stt.model]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recorder.stop();
  }, []);

  const startRecording = useCallback(async () => {
    if (recording || busy === "stt") return;
    setNotice("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error("当前浏览器不支持录音，请直接输入文字。");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, sampleRate: 16000 } });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
      const mime = candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) || "";
      const recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: 16000,
      });
      recorderMimeRef.current = mime || "audio/webm";
      recorderChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) recorderChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const chunks = recorderChunksRef.current;
        recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        setRecordSeconds(0);
        if (chunks.length) void transcribeAudio(new Blob(chunks, { type: recorderMimeRef.current }));
      };
      recorder.onerror = () => {
        recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        setRecordSeconds(0);
        setNotice("录音失败，请检查麦克风权限。");
      };
      recorderRef.current = recorder;
      recorderStreamRef.current = stream;
      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "录音失败，请检查麦克风权限。");
    }
  }, [busy, recording, transcribeAudio]);

  const submitManual = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (board === "note") {
      const detail = manualDetail.trim();
      if (!manualTitle.trim() && !detail) return;
      const title = manualTitle.trim().slice(0, 60) || detail.split(/[，,。；;\n]/)[0]?.trim().slice(0, 16) || "未命名记录";
      addEntries([{ title, brief: manualBrief.trim().slice(0, 120), detail: detail || title, due: "" }], "manual", "note");
    } else {
      if (!manualTitle.trim()) return;
      addEntries([{
        title: manualTitle.trim(),
        brief: manualBrief.trim(),
        detail: manualDetail.trim(),
        due: manualDue,
      }], "manual", "todo");
    }
    setManualTitle("");
    setManualBrief("");
    setManualDetail("");
    setManualDue("");
    setManualOpen(false);
    setNotice(board === "note" ? "已记录。" : "已手动添加。");
  }, [addEntries, board, manualBrief, manualDetail, manualDue, manualTitle]);

  const visibleItems = useMemo(() => {
    const boardItems = items.filter((item) => item.kind === board);
    if (board === "note") {
      if (noteFilter === "week") {
        const boundary = Date.now() - 7 * 24 * 60 * 60_000;
        return boardItems.filter((item) => new Date(item.created).getTime() >= boundary);
      }
      return [...boardItems].sort((a, b) => b.created.localeCompare(a.created));
    }

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60_000);
    let filtered = boardItems;
    if (todoFilter === "active") filtered = filtered.filter((item) => !item.done);
    if (todoFilter === "done") filtered = filtered.filter((item) => item.done);
    if (todoFilter === "today") {
      filtered = filtered.filter((item) => {
        if (!item.due) return false;
        const due = new Date(item.due);
        return due >= today && due < tomorrow;
      });
    }
    return filtered.sort((a, b) => {
      if (a.done !== b.done) return Number(a.done) - Number(b.done);
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return b.created.localeCompare(a.created);
    });
  }, [board, items, noteFilter, todoFilter]);

  const activeTodoCount = useMemo(() => items.filter((item) => item.kind === "todo" && !item.done).length, [items]);
  const noteCount = useMemo(() => items.filter((item) => item.kind === "note").length, [items]);

  const toggleDone = useCallback((id: string) => {
    setItems((current) => current.map((item) => {
      if (item.id !== id || item.kind !== "todo") return item;
      const done = !item.done;
      return { ...item, done, doneAt: done ? new Date().toISOString() : "" };
    }));
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
    setExpandedId((current) => (current === id ? "" : current));
    setEditingId((current) => (current === id ? "" : current));
  }, []);

  const clearDone = useCallback(() => {
    const doneCount = items.filter((item) => item.kind === "todo" && item.done).length;
    if (!doneCount) return;
    setItems((current) => current.filter((item) => !(item.kind === "todo" && item.done)));
    setNotice(`已清理 ${doneCount} 条完成项。`);
  }, [items]);

  const startEdit = useCallback((item: NoteItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditBrief(item.brief);
    setEditDetail(item.detail);
    setEditDue(item.due);
  }, []);

  const saveEdit = useCallback(() => {
    const title = editTitle.trim();
    if (!title) return;
    setItems((current) => current.map((item) => (item.id === editingId ? {
      ...item,
      title: title.slice(0, 60),
      brief: editBrief.trim().slice(0, 120),
      detail: editDetail.trim().slice(0, 3000),
      due: item.kind === "todo" ? editDue : "",
    } : item)));
    setEditingId("");
    setNotice("已保存修改。");
  }, [editBrief, editDetail, editDue, editTitle, editingId]);

  const micSupported = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof window !== "undefined" && Boolean(window.MediaRecorder);

  return (
    <div>
      <SectionHeader
        code="NOTEPAD"
        title="记事本"
        desc="说一句自动拆成待办，也能随手记录。内容保存在本机浏览器；AI 解析和语音转写只调用服务端配置，密钥不进页面。"
      />

      <div className="panel-card mb-5 overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-line p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex rounded-md border border-line bg-panel2 p-1">
            {([
              { id: "todo" as Board, name: "待办", count: activeTodoCount },
              { id: "note" as Board, name: "记录", count: noteCount },
            ]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBoard(tab.id)}
                aria-pressed={board === tab.id}
                className={cn(
                  "min-h-10 cursor-pointer rounded-sm px-4 text-sm transition-colors",
                  board === tab.id ? "bg-live font-semibold text-white" : "text-dim hover:text-slate-100",
                )}
              >
                {tab.name} <span className="ml-1 font-mono text-xs">{tab.count}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3 lg:items-end">
            <label className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <Sparkles className={cn("size-4", aiReady ? "text-live" : "text-dim")} />
              <span className="font-mono text-[11px] uppercase tracking-widest text-dim">AI 模型</span>
              <select
                value={selectedOption?.id || ""}
                onChange={(event) => setSelectedModel(event.target.value)}
                className="h-10 min-w-56 rounded-md border border-line bg-panel2 px-3 text-sm text-slate-100 outline-none transition-colors focus:border-live"
                aria-label="选择 AI 模型"
              >
                {models.length === 0 && <option value="">服务端未返回模型</option>}
                {models.map((model) => (
                  <option key={model.id} value={model.id} disabled={!model.configured}>
                    {model.name} · {model.costLabel}{!model.configured ? " · 未配置" : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {selectedOption && <Tag tone={selectedOption.cost === "free" ? "safe" : "warn"}>{selectedOption.costLabel}</Tag>}
              <Tag tone={status?.stt.configured ? "safe" : "warn"}>语音转写{status?.stt.configured ? "可用" : "未配置"}</Tag>
              {statusError && <Tag tone="crit">状态读取失败</Tag>}
            </div>
          </div>
        </div>

        <div className="grid gap-3 border-b border-line p-4 text-sm sm:grid-cols-2 sm:p-5">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-line bg-panel2 px-3 py-2.5 text-slate-300">
            <span className="flex items-center gap-2"><Sparkles className="size-4 text-live" />大模型解析</span>
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(event) => setAiEnabled(event.target.checked)}
              className="size-4 accent-cyan-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-line bg-panel2 px-3 py-2.5 text-slate-300">
            <span className="flex items-center gap-2"><Mic className="size-4 text-live" />语音后自动记</span>
            <input
              type="checkbox"
              checked={autoSend}
              onChange={(event) => setAutoSend(event.target.checked)}
              className="size-4 accent-cyan-500"
            />
          </label>
        </div>

        <div className="p-4 sm:p-5">
          <div className="rounded-md border border-line bg-panel2/60 p-3">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={board === "note" ? 3 : 2}
              placeholder={board === "note" ? "随手记点小事，不用设时间…" : "跟 AI 说一句，自动排进待办，例如：明天下午三点提醒我交周报"}
              className="min-h-20 resize-y border-transparent bg-transparent p-2 text-[15px] text-slate-100 placeholder:text-dim focus-visible:ring-0"
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {recording ? (
                <Button type="button" variant="destructive" onClick={stopRecording} className="min-h-11">
                  <MicOff />停止 {recordSeconds}s
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void startRecording()}
                  disabled={busy === "stt" || !micSupported}
                  className="min-h-11"
                >
                  {busy === "stt" ? <LoaderCircle className="animate-spin" /> : <Mic />}
                  {busy === "stt" ? "转写中" : "语音输入"}
                </Button>
              )}
              {draft && (
                <Button type="button" variant="ghost" onClick={() => setDraft("")} className="min-h-11">
                  <X />清空
                </Button>
              )}
              <div className="ml-auto flex items-center gap-2">
                {busy === "ai" && <span className="flex items-center gap-1 text-xs text-dim"><LoaderCircle className="size-4 animate-spin" />AI 解析中</span>}
                <Button
                  type="button"
                  onClick={() => void submitText(draft)}
                  disabled={!draft.trim() || Boolean(busy)}
                  className="min-h-11"
                >
                  <Plus />{board === "note" ? "记录" : "记下"}
                </Button>
              </div>
            </div>
          </div>

          {notice && (
            <div className={cn(
              "mt-3 flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
              notice.includes("失败") || notice.includes("未配置") ? "border-warn/40 bg-warn/10 text-warn" : "border-safe/40 bg-safe/10 text-safe",
            )} role="status">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="mt-4">
            <button
              type="button"
              onClick={() => setManualOpen((value) => !value)}
              className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-live hover:underline"
            >
              <FilePlus2 className="size-4" />手动{board === "note" ? "记录" : "新建事项"}
              <ChevronDown className={cn("size-4 transition-transform", manualOpen && "rotate-180")} />
            </button>

            {manualOpen && (
              <form onSubmit={submitManual} className="mt-3 rounded-md border border-line bg-panel2/60 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm text-slate-300">
                    <span className="label-tech mb-1.5 block">标题</span>
                    <Input value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} placeholder={board === "note" ? "可留空，取第一句" : "要做什么"} className="h-11 bg-white" />
                  </label>
                  {board === "todo" && (
                    <label className="block text-sm text-slate-300">
                      <span className="label-tech mb-1.5 block">时间</span>
                      <Input type="datetime-local" value={manualDue} onChange={(event) => setManualDue(event.target.value)} className="h-11 bg-white" />
                    </label>
                  )}
                </div>
                <label className="mt-3 block text-sm text-slate-300">
                  <span className="label-tech mb-1.5 block">一句话简介</span>
                  <Input value={manualBrief} onChange={(event) => setManualBrief(event.target.value)} placeholder="对象、地点、关键信息（可留空）" className="h-11 bg-white" />
                </label>
                <label className="mt-3 block text-sm text-slate-300">
                  <span className="label-tech mb-1.5 block">详情</span>
                  <Textarea value={manualDetail} onChange={(event) => setManualDetail(event.target.value)} rows={3} placeholder="补充细节（可留空）" className="min-h-20 bg-white" />
                </label>
                <div className="mt-4 flex justify-end gap-2">
                  <Button type="button" variant="ghost" onClick={() => setManualOpen(false)} className="min-h-11">收起</Button>
                  <Button type="submit" className="min-h-11"><Plus />保存</Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(board === "todo" ? TODO_FILTERS : NOTE_FILTERS).map((filter) => {
          const active = board === "todo" ? todoFilter === filter.id : noteFilter === filter.id;
          return (
            <button
              key={filter.id}
              type="button"
              onClick={() => (board === "todo" ? setTodoFilter(filter.id as TodoFilter) : setNoteFilter(filter.id as NoteFilter))}
              aria-pressed={active}
              className={cn(
                "min-h-11 cursor-pointer rounded-md border px-4 text-sm transition-colors",
                active ? "border-live/40 bg-live/10 font-semibold text-live" : "border-line bg-panel text-dim hover:border-live/30 hover:text-live",
              )}
            >
              {filter.name}
            </button>
          );
        })}
        {board === "todo" && (
          <button type="button" onClick={clearDone} className="ml-auto min-h-11 cursor-pointer px-3 text-sm text-dim hover:text-crit">
            清理已完成
          </button>
        )}
      </div>

      <div className="space-y-2.5">
        {visibleItems.map((item) => {
          const open = expandedId === item.id;
          const editing = editingId === item.id;
          return (
            <article key={item.id} className={cn("panel-card overflow-hidden transition-colors", open && "border-live/40")}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setExpandedId(open ? "" : item.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setExpandedId(open ? "" : item.id);
                  }
                }}
                className="flex cursor-pointer items-start gap-3 p-4"
              >
                {item.kind === "todo" ? (
                  <button
                    type="button"
                    aria-label={item.done ? "标记为未完成" : "标记为完成"}
                    onClick={(event) => { event.stopPropagation(); toggleDone(item.id); }}
                    className={cn(
                      "mt-0.5 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border transition-colors",
                      item.done ? "border-safe bg-safe text-white" : "border-line bg-panel2 text-transparent hover:border-safe hover:text-safe",
                    )}
                  >
                    <Check className="size-4" />
                  </button>
                ) : (
                  <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-md border border-line bg-panel2 text-live"><NotebookPen className="size-4" /></span>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <h3 className={cn("text-[15px] font-semibold", item.done ? "text-dim line-through" : "text-slate-100")}>{item.title}</h3>
                    {item.source === "ai" && <Sparkles className="size-4 text-live" aria-label="AI 生成" />}
                    {dueChip(item)}
                  </div>
                  {item.brief && <p className={cn("mt-1 truncate text-sm", item.done ? "text-dim" : "text-slate-400")}>{item.brief}</p>}
                </div>
                <ChevronDown className={cn("mt-1 size-4 shrink-0 text-dim transition-transform", open && "rotate-180")} />
              </div>

              {open && (
                <div className="hairline-t px-4 pb-4 pt-3 sm:pl-14">
                  {editing ? (
                    <div className="space-y-3">
                      <Input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} className="h-11 bg-white" aria-label="编辑标题" />
                      <Input value={editBrief} onChange={(event) => setEditBrief(event.target.value)} placeholder="一句话简介" className="h-11 bg-white" />
                      <Textarea value={editDetail} onChange={(event) => setEditDetail(event.target.value)} rows={4} className="min-h-24 bg-white" />
                      {item.kind === "todo" && <Input type="datetime-local" value={editDue} onChange={(event) => setEditDue(event.target.value)} className="h-11 bg-white" />}
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEditingId("")} className="min-h-11">取消</Button>
                        <Button type="button" size="sm" onClick={saveEdit} className="min-h-11"><Check />保存</Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {item.detail && <p className="mb-3 whitespace-pre-wrap border-l-2 border-line pl-3 text-sm leading-6 text-slate-300">{item.detail}</p>}
                      <div className="mb-3 flex flex-wrap gap-2 font-mono text-[11px] text-dim">
                        <span>来源：{sourceLabel(item.source)}</span>
                        <span>创建：{formatCreated(item.created)}</span>
                        {item.doneAt && <span>完成：{formatCreated(item.doneAt)}</span>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => startEdit(item)} className="min-h-10"><Edit3 />编辑</Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => removeItem(item.id)} className="min-h-10 text-crit hover:text-crit"><Trash2 />删除</Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {!visibleItems.length && (
        <div className="panel-card p-10 text-center">
          <NotebookPen className="mx-auto mb-3 size-8 text-dim" />
          <p className="text-sm font-medium text-slate-300">{board === "todo" ? "暂无匹配的待办" : "暂无匹配的记录"}</p>
          <p className="mt-1 text-xs text-dim">{board === "todo" ? "直接说一句，AI 会拆成标题、时间和详情。" : "随手写一句，先记下来再说。"}</p>
        </div>
      )}

      <div className="mt-5 rounded-md border border-line bg-panel2/50 px-4 py-3 font-mono text-[11px] leading-5 text-dim">
        LOCAL: 记事内容保存在当前浏览器本机存储，清理浏览器数据会清空。
        <br />
        AI: 解析与语音密钥只保存在服务端，页面不显示、不下载、不写入浏览器。
      </div>
    </div>
  );
}
