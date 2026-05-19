import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { Check, X, AlertTriangle, Info, Sparkles, RefreshCw } from "lucide-react";

export type ToastKind = "info" | "success" | "error" | "progress" | "ai";

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  progress?: number; // 0-100
  sticky?: boolean;  // 不自动消失（进度条用）
}

interface ToastContextValue {
  toasts: Toast[];
  push: (t: Omit<Toast, "id"> & { id?: string }) => string;
  update: (id: string, patch: Partial<Omit<Toast, "id">>) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// R419: dedupe 防 polling 场景连刷同样 toast (例 SystemMonitor 每 2s 刷一次, 持续错 30s = 15 个堆叠)
// key = kind + title + message, 5s 内同 key 复用同一个 id (重复推 = 更新 + 重置过期)
const DEDUPE_WINDOW_MS = 5000;
const dedupeMap = new Map<string, { id: string; lastSeen: number; count: number }>();

function makeDedupeKey(t: Pick<Toast, "kind" | "title" | "message">): string {
  return `${t.kind}|${t.title}|${t.message ?? ""}`;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((t: Omit<Toast, "id"> & { id?: string }) => {
    // R419: progress / sticky / 显式 id 跳过 dedupe (那些是有意区分的)
    const wantDedupe = !t.sticky && t.kind !== "progress" && !t.id;

    let id: string;
    let dedupeCount = 1;
    if (wantDedupe) {
      const key = makeDedupeKey(t);
      const now = Date.now();
      const existing = dedupeMap.get(key);
      if (existing && now - existing.lastSeen < DEDUPE_WINDOW_MS) {
        // R419: 5s 内重复 → 复用 id, 累加 count
        id = existing.id;
        dedupeCount = existing.count + 1;
        dedupeMap.set(key, { id, lastSeen: now, count: dedupeCount });
      } else {
        id = `t_${now}_${Math.random().toString(36).slice(2, 6)}`;
        dedupeMap.set(key, { id, lastSeen: now, count: 1 });
      }
    } else {
      id = t.id ?? `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    }

    // R419: dedupeCount > 1 时给 message 加 (×N) 后缀让用户知道连发
    const displayMessage = dedupeCount > 1 && t.message
      ? `${t.message} (×${dedupeCount})`
      : t.message;

    setToasts((prev) => {
      const exists = prev.some((x) => x.id === id);
      if (exists) return prev.map((x) => (x.id === id ? { ...x, ...t, id, message: displayMessage } : x));
      return [...prev, { ...t, id, message: displayMessage }];
    });
    if (!t.sticky && t.kind !== "progress") {
      const life = t.kind === "error" ? 8000 : 4500;
      setTimeout(() => {
        setToasts((prev) => prev.filter((x) => x.id !== id));
        // R419: dedupe map 也清理对应 key (防内存泄漏)
        if (wantDedupe) {
          const key = makeDedupeKey(t);
          const cur = dedupeMap.get(key);
          if (cur && cur.id === id) dedupeMap.delete(key);
        }
      }, life);
    }
    return id;
  }, []);

  const update = useCallback((id: string, patch: Partial<Omit<Toast, "id">>) => {
    setToasts((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, push, update, dismiss }}>
      {children}
      <ToastViewport />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be inside ToastProvider");
  return ctx;
}

function ToastViewport() {
  const { toasts, dismiss } = useToast();
  return (
    <div className="fixed bottom-4 right-4 flex flex-col gap-2 z-50 max-w-sm pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto animate-slide-up"
          style={{ animation: "slideUp 200ms ease-out" }}
        >
          <ToastCard toast={t} onDismiss={() => dismiss(t.id)} />
        </div>
      ))}
      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const { kind, title, message, progress } = toast;
  const styles = kindStyles(kind);

  return (
    <div className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl shadow-lg border backdrop-blur-md ${styles.container} min-w-[280px]`}>
      <div className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${styles.iconBg}`}>
        {icon(kind)}
      </div>
      <div className="flex-1 min-w-0">
        <div className={`text-[12.5px] font-semibold ${styles.title}`}>{title}</div>
        {message && <div className={`text-[11px] mt-0.5 ${styles.msg}`}>{message}</div>}
        {typeof progress === "number" && (
          <div className="mt-1.5 h-1 bg-white/40 rounded-full overflow-hidden">
            <div
              className={`h-full ${styles.progress} transition-all duration-300`}
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        )}
      </div>
      {kind !== "progress" && (
        <button
          onClick={onDismiss}
          className={`shrink-0 ${styles.close} hover:opacity-80 transition-opacity`}
          aria-label="关闭"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

function kindStyles(kind: ToastKind) {
  switch (kind) {
    case "success":
      return {
        container: "bg-green-50/95 border-green-200",
        iconBg: "bg-green-500 text-white",
        title: "text-green-900",
        msg: "text-green-700",
        progress: "bg-green-500",
        close: "text-green-400",
      };
    case "error":
      return {
        container: "bg-red-50/95 border-red-200",
        iconBg: "bg-red-500 text-white",
        title: "text-red-900",
        msg: "text-red-700",
        progress: "bg-red-500",
        close: "text-red-400",
      };
    case "progress":
      return {
        container: "bg-white/95 border-blue-200",
        iconBg: "bg-blue-500 text-white",
        title: "text-gray-800",
        msg: "text-gray-500",
        progress: "bg-gradient-to-r from-blue-400 to-cyan-400",
        close: "text-gray-400",
      };
    case "ai":
      return {
        container: "bg-white/95 border-purple-200",
        iconBg: "bg-gradient-to-br from-purple-500 to-pink-500 text-white",
        title: "text-gray-800",
        msg: "text-purple-700",
        progress: "bg-gradient-to-r from-purple-400 to-pink-400",
        close: "text-gray-400",
      };
    default:
      return {
        container: "bg-white/95 border-gray-200",
        iconBg: "bg-gray-500 text-white",
        title: "text-gray-800",
        msg: "text-gray-500",
        progress: "bg-gray-400",
        close: "text-gray-400",
      };
  }
}

function icon(kind: ToastKind) {
  switch (kind) {
    case "success": return <Check size={12} strokeWidth={3} />;
    case "error": return <AlertTriangle size={12} />;
    case "progress": return <RefreshCw size={12} className="animate-spin" />;
    case "ai": return <Sparkles size={12} />;
    default: return <Info size={12} />;
  }
}

/** R418: 标准化错误 toast — 替代 silent console.error
 *  用法: const toastError = useToastError(); ... catch (e) { toastError("加载失败", e); }
 */
export function useToastError() {
  const { push } = useToast();
  return useCallback((title: string, error: unknown) => {
    const message = error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : JSON.stringify(error);
    // 仍打 console 方便开发者 debug, 但用户能看到 toast
    console.error(`[${title}]`, error);
    push({ kind: "error", title, message: message.slice(0, 200) });
  }, [push]);
}

/** R418: 标准化成功 toast (操作完成提示) */
export function useToastSuccess() {
  const { push } = useToast();
  return useCallback((title: string, message?: string) => {
    push({ kind: "success", title, message });
  }, [push]);
}

/** 监听后端任意 event，挂到全局 toast。可选 hook */
export function useEventToast(eventName: string, handler: (payload: unknown) => void) {
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    import("@tauri-apps/api/event").then(({ listen }) => {
      listen(eventName, (e) => handler(e.payload)).then((u) => {
        unlisten = u;
      });
    });
    return () => { unlisten?.(); };
  }, [eventName, handler]);
}
