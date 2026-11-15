/**
 * 记事本本地兜底解析（与原版 app.py 的 local_parse / extract_due 对应）。
 *
 * 服务器时区不一定是 Asia/Shanghai，这里把所有"墙钟"计算统一位移到上海时区：
 * 返回的 Date 其 getFullYear()/getHours() 等本地字段即上海时间，最终只格式化为
 * "YYYY-MM-DDTHH:MM" 字符串，不会再转回 UTC，因此全程自洽。
 */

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

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** 当前上海墙钟（本地字段已位移）。 */
export function shanghaiNow(): Date {
  const now = new Date();
  return new Date(now.getTime() + (8 * 60 + now.getTimezoneOffset()) * 60_000);
}

export function toLocalMinute(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function nowMinute(): string {
  return toLocalMinute(shanghaiNow());
}

function formatMinute(value: string): string {
  if (!value) return "";
  const [date, time] = value.split("T");
  const [, month, day] = date.split("-");
  return `${Number(month)}月${Number(day)}日 ${time || ""}`.trim();
}

function cnToInt(value: string): number | null {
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
  const now = shanghaiNow();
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
        // WEEKDAY_CN 沿用原版 Python 约定：周一 = 0 … 周日 = 6。
        // JS getDay() 是周日 = 0，先换算成"本周一"，再按周偏移 + 星期偏移定位。
        const mondayOffset = (now.getDay() + 6) % 7;
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
        date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + weeks * 7 + weekdayIndex);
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

function stripEdgePunctuation(value: string): string {
  return value.replace(/^[\s，,、。:：]+|[\s，,、。:：]+$/g, "");
}

export type LocalParseResult = {
  reply: string;
  item: { title: string; brief: string; detail: string; due: string };
};

export function localParse(text: string): LocalParseResult {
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
