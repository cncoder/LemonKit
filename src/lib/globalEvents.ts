import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { useToast } from "../components/Toast";

/** 全局挂一次，监听所有后端流式事件，自动 toast。由 App 顶层调用。 */
export function useGlobalBackendEvents() {
  const { push, update, dismiss } = useToast();

  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];

    // 深度清理流式
    let deepId: string | null = null;
    listen<{ total: number }>("deep_clean:start", (e) => {
      deepId = push({
        id: "deep_clean_scan",
        kind: "progress",
        title: "正在扫描深度清理目录",
        message: `共 ${e.payload.total} 个目录`,
        progress: 0,
        sticky: true,
      });
    }).then((u) => unlisteners.push(u));

    listen<{ index: number; total: number }>("deep_clean:item", (e) => {
      if (!deepId) return;
      const pct = Math.round(((e.payload.index + 1) / e.payload.total) * 100);
      update(deepId, { progress: pct, message: `${e.payload.index + 1}/${e.payload.total}` });
    }).then((u) => unlisteners.push(u));

    listen<{ total: number }>("deep_clean:done", () => {
      if (deepId) {
        dismiss(deepId);
        deepId = null;
      }
      push({ kind: "success", title: "深度清理扫描完成" });
    }).then((u) => unlisteners.push(u));

    // 迁移进度
    const migIds: Map<string, string> = new Map();
    listen<{ key: string; src: string; dest: string }>("migrate:start", (e) => {
      const id = push({
        kind: "progress",
        title: "正在迁移到外挂盘",
        message: (e.payload.src.split("/").pop() ?? "") + " → 外挂盘",
        progress: 0,
        sticky: true,
      });
      migIds.set(e.payload.key, id);
    }).then((u) => unlisteners.push(u));

    listen<{ key: string; percent: number; line: string }>("migrate:progress", (e) => {
      const id = migIds.get(e.payload.key);
      if (id) update(id, { progress: e.payload.percent, message: e.payload.line });
    }).then((u) => unlisteners.push(u));

    listen<{ key: string; basename: string }>("migrate:done", (e) => {
      const id = migIds.get(e.payload.key);
      if (id) dismiss(id);
      migIds.delete(e.payload.key);
      push({ kind: "success", title: "迁移完成", message: e.payload.basename });
    }).then((u) => unlisteners.push(u));

    listen<{ key: string; msg: string }>("migrate:error", (e) => {
      const id = migIds.get(e.payload.key);
      if (id) dismiss(id);
      migIds.delete(e.payload.key);
      push({ kind: "error", title: "迁移失败", message: e.payload.msg });
    }).then((u) => unlisteners.push(u));

    // AI 流式
    const aiIds: Map<string, string> = new Map();
    listen<{ requestId: string; total: number; cached: number; toQuery: number }>("ai_advice:start", (e) => {
      const id = push({
        kind: "ai",
        title: "Claude Opus 4.7 分析中",
        message: `共 ${e.payload.total} 项 · 缓存命中 ${e.payload.cached} · 新分析 ${e.payload.toQuery}`,
        progress: e.payload.toQuery === 0 ? 100 : 0,
        sticky: true,
      });
      aiIds.set(e.payload.requestId, id);
    }).then((u) => unlisteners.push(u));

    listen<{ requestId: string; batch: number; totalBatches: number }>("ai_advice:batch_start", (e) => {
      const id = aiIds.get(e.payload.requestId);
      if (!id) return;
      const pct = Math.round((e.payload.batch / Math.max(1, e.payload.totalBatches)) * 90);
      update(id, { progress: pct, message: `批次 ${e.payload.batch}/${e.payload.totalBatches}` });
    }).then((u) => unlisteners.push(u));

    listen<{ requestId: string }>("ai_advice:done", (e) => {
      const id = aiIds.get(e.payload.requestId);
      if (id) {
        update(id, { progress: 100, kind: "success", title: "AI 分析完成", sticky: false });
        setTimeout(() => dismiss(id), 2500);
      }
      aiIds.delete(e.payload.requestId);
    }).then((u) => unlisteners.push(u));

    listen<{ requestId: string; msg: string; batch: number }>("ai_advice:batch_error", (e) => {
      push({ kind: "error", title: `AI 批次 ${e.payload.batch} 失败`, message: e.payload.msg });
    }).then((u) => unlisteners.push(u));

    return () => {
      unlisteners.forEach((u) => u());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
