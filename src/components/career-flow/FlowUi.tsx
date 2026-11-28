import { useState } from "react";
import { AlertCircle, HardDrive, ShieldCheck } from "lucide-react";
import { storageNotice, type StorageStatus } from "@/features/career-flow/storage";
import { cn } from "@/lib/utils";

export function LocalDataBanner({ className }: { className?: string }) {
  return (
    <div className={cn("mb-4 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs leading-5 text-sky-900", className)}>
      <HardDrive className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <strong>本地评测数据：</strong>名单、个人备注、匹配报告和跟进任务只保存在当前浏览器，
        不是跨设备同步，也不是实时企业数据库。清理浏览器数据会删除这些记录。
      </p>
    </div>
  );
}

export function StorageWarning({
  status,
  dropped = 0,
  writeError = false,
  onRepair,
  onReset,
}: {
  status: StorageStatus;
  dropped?: number;
  writeError?: boolean;
  onRepair?: () => boolean;
  onReset?: () => boolean;
}) {
  const [confirmReset, setConfirmReset] = useState(false);
  const message = writeError
    ? "本次修改未能写入浏览器本地存储，当前仅在页面内存中保留；请检查隐私模式或存储空间。"
    : storageNotice(status, dropped);
  if (!message) return null;

  const canRepair = status === "partial" && onRepair;
  const canReset = (status === "corrupt" || status === "unsupported-version") && onReset;

  return (
    <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{message}</span>
      </div>
      {(canRepair || canReset || writeError) && (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
          {canRepair && (
            <button
              type="button"
              onClick={() => onRepair()}
              className="min-h-9 rounded border border-amber-400 bg-white px-2.5 font-medium text-amber-950 hover:bg-amber-100"
            >
              保留有效记录并清除坏条目
            </button>
          )}
          {canReset && !confirmReset && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-9 rounded border border-amber-400 bg-white px-2.5 font-medium text-amber-950 hover:bg-amber-100"
            >
              安全重置本模块数据
            </button>
          )}
          {canReset && confirmReset && (
            <>
              <button
                type="button"
                onClick={() => {
                  onReset();
                  setConfirmReset(false);
                }}
                className="min-h-9 rounded border border-red-400 bg-red-600 px-2.5 font-medium text-white hover:bg-red-700"
              >
                确认仅清空本模块
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-9 rounded px-2.5 font-medium text-amber-950 underline-offset-2 hover:underline"
              >
                取消
              </button>
            </>
          )}
          {writeError && onRepair && (
            <button
              type="button"
              onClick={() => onRepair()}
              className="min-h-9 rounded border border-amber-400 bg-white px-2.5 font-medium text-amber-950 hover:bg-amber-100"
            >
              重试写入
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function DeterministicBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
      <ShieldCheck className="size-3.5" />
      本地规则 · 非模型分析
    </span>
  );
}
