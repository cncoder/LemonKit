import { invoke as rawInvoke } from "@tauri-apps/api/core";

export interface SafeInvokeOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  label?: string;
}

export class TimeoutError extends Error {
  constructor(public ms: number, public cmd: string) {
    super(`${cmd} 超时（${ms}ms）`);
    this.name = "TimeoutError";
  }
}

export class CancelledError extends Error {
  constructor(public cmd: string) {
    super(`${cmd} 已取消`);
    this.name = "CancelledError";
  }
}

const DEFAULT_TIMEOUT = 30_000;

export async function safeInvoke<T>(
  cmd: string,
  args?: Record<string, unknown>,
  opts: SafeInvokeOptions = {},
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT, signal } = opts;

  let timer: number | undefined;
  let abortHandler: (() => void) | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new TimeoutError(timeoutMs, cmd)), timeoutMs);
    if (signal) {
      abortHandler = () => reject(new CancelledError(cmd));
      if (signal.aborted) abortHandler();
      else signal.addEventListener("abort", abortHandler, { once: true });
    }
  });

  try {
    return await Promise.race([rawInvoke<T>(cmd, args), timeoutPromise]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
    if (abortHandler && signal) signal.removeEventListener("abort", abortHandler);
  }
}

export function explainError(e: unknown): string {
  if (e instanceof TimeoutError) return `${e.message}\n可能原因：系统内存紧张 / 后端卡顿，可稍后重试或减小扫描范围`;
  if (e instanceof CancelledError) return "已取消";
  if (e instanceof Error) return e.message;
  return String(e);
}
