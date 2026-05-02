import { useState, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { AIBadge } from "../components/AIBadge";
import { formatSize } from "../lib/format";
import { AIAdvice, getAIAdvice, isSafeAction } from "../lib/aiAdvice";
import {
  Sparkles, Zap, Check, Trash2, Copy, Image as ImageIcon, Globe, Maximize2,
  Package, Clock, AlertTriangle, ChevronRight,
} from "lucide-react";

type Phase =
  | "idle"
  | "scan_cleanup"
  | "scan_large"
  | "scan_dupes"
  | "scan_photos"
  | "scan_browsers"
  | "scan_apps"
  | "ai_analyze"
  | "done"
  | "error";

interface Module {
  id: string;
  label: string;
  icon: React.ReactNode;
  color: string;
  status: "pending" | "scanning" | "analyzing" | "done" | "error";
  scanDurationMs?: number;
  itemCount: number;
  totalSize: number;
  safeDeleteSize: number;
  safeDeleteCount: number;
  advice: AIAdvice[];
  safeItems: Array<{ path: string; size: number; reason: string }>;
  error?: string;
}

const DEFAULT_MODULES: Module[] = [
  { id: "cleanup", label: "系统清理", icon: <Trash2 size={16} />, color: "from-purple-400 to-pink-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
  { id: "large", label: "大文件", icon: <Maximize2 size={16} />, color: "from-blue-400 to-cyan-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
  { id: "dupes", label: "重复文件", icon: <Copy size={16} />, color: "from-green-400 to-emerald-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
  { id: "photos", label: "相似照片", icon: <ImageIcon size={16} />, color: "from-pink-400 to-rose-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
  { id: "browsers", label: "浏览器", icon: <Globe size={16} />, color: "from-cyan-400 to-blue-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
  { id: "apps", label: "应用分析", icon: <Package size={16} />, color: "from-orange-400 to-yellow-400", status: "pending", itemCount: 0, totalSize: 0, safeDeleteSize: 0, safeDeleteCount: 0, advice: [], safeItems: [] },
];

export function AIFullScan() {
  const [modules, setModules] = useState<Module[]>(DEFAULT_MODULES);
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [overallSummary, setOverallSummary] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const totalSafeDelete = useMemo(
    () => modules.reduce((s, m) => s + m.safeDeleteSize, 0),
    [modules],
  );
  const totalSafeCount = useMemo(
    () => modules.reduce((s, m) => s + m.safeDeleteCount, 0),
    [modules],
  );
  const totalScanned = useMemo(
    () => modules.reduce((s, m) => s + m.totalSize, 0),
    [modules],
  );
  const progress = useMemo(() => {
    const total = modules.length;
    const done = modules.filter((m) => m.status === "done" || m.status === "error").length;
    return Math.round((done / total) * 100);
  }, [modules]);

  function patchModule(id: string, patch: Partial<Module>) {
    setModules((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  async function scanAndAnalyze(
    id: string,
    scan: () => Promise<{ totalSize: number; itemCount: number; aiItems: Array<Record<string, unknown>>; pathMap: Map<string, { path: string; size: number }[]> }>,
    adviceType:
      | "system_clean"
      | "large_files"
      | "duplicates"
      | "similar_photos"
      | "browser_privacy"
      | "app_uninstall",
  ) {
    const t0 = Date.now();
    patchModule(id, { status: "scanning" });
    try {
      const { totalSize, itemCount, aiItems, pathMap } = await scan();
      patchModule(id, { totalSize, itemCount, status: "analyzing" });

      if (aiItems.length === 0) {
        patchModule(id, { status: "done", scanDurationMs: Date.now() - t0 });
        return;
      }

      const resp = await getAIAdvice(adviceType, aiItems);
      const safeItems: Module["safeItems"] = [];
      let safeCount = 0;
      let safeSize = 0;
      for (const adv of resp.advice) {
        if (!isSafeAction(adv.action)) continue;
        const targets = pathMap.get(adv.key) ?? [];
        // 如果 AI 指定了 delete 路径，过滤；否则整组都算
        const paths = adv.delete && adv.delete.length > 0 ? adv.delete : targets.map((t) => t.path);
        for (const p of paths) {
          const found = targets.find((t) => t.path === p);
          const size = found?.size ?? 0;
          safeItems.push({ path: p, size, reason: adv.reason });
          safeCount += 1;
          safeSize += size;
        }
      }
      patchModule(id, {
        status: "done",
        scanDurationMs: Date.now() - t0,
        advice: resp.advice,
        safeItems,
        safeDeleteCount: safeCount,
        safeDeleteSize: safeSize,
      });
    } catch (e) {
      patchModule(id, { status: "error", error: String(e) });
    }
  }

  async function runFullScan() {
    setModules(DEFAULT_MODULES);
    setPhase("ai_analyze");
    setError(null);
    setCleanResult(null);
    setOverallSummary(null);
    const t0 = Date.now();
    const timer = setInterval(() => setElapsedMs(Date.now() - t0), 200);

    // 并行启动所有模块
    const tasks: Promise<void>[] = [];

    // 系统清理
    tasks.push(
      scanAndAnalyze(
        "cleanup",
        async () => {
          const items = await invoke<Array<{ category: string; description: string; size_bytes: number; item_count: number; risk: string; path: string }>>("scan_cleanable");
          const totalSize = items.reduce((s, i) => s + i.size_bytes, 0);
          const aiItems = items.map((it, idx) => ({
            key: `${it.category}:${it.description}:${idx}`,
            category: it.category,
            description: it.description,
            path: it.path,
            size_bytes: it.size_bytes,
            item_count: it.item_count,
            risk: it.risk,
          }));
          const pathMap = new Map<string, { path: string; size: number }[]>();
          items.forEach((it, idx) => {
            pathMap.set(`${it.category}:${it.description}:${idx}`, [{ path: it.path, size: it.size_bytes }]);
          });
          return { totalSize, itemCount: items.length, aiItems, pathMap };
        },
        "system_clean",
      ),
    );

    // 大文件
    tasks.push(
      scanAndAnalyze(
        "large",
        async () => {
          const files = await invoke<Array<{ path: string; name: string; size_bytes: number; parent: string }>>("scan_large_files", { minSizeMb: 500 });
          const totalSize = files.reduce((s, f) => s + f.size_bytes, 0);
          const aiItems = files.map((f) => ({
            key: f.path,
            name: f.name,
            path: f.path,
            size_bytes: f.size_bytes,
            parent: f.parent,
          }));
          const pathMap = new Map<string, { path: string; size: number }[]>();
          files.forEach((f) => pathMap.set(f.path, [{ path: f.path, size: f.size_bytes }]));
          return { totalSize, itemCount: files.length, aiItems, pathMap };
        },
        "large_files",
      ),
    );

    // 重复文件
    tasks.push(
      scanAndAnalyze(
        "dupes",
        async () => {
          const groups = await invoke<Array<{ hash: string; file_size: number; files: { path: string; name: string }[]; wasted_bytes: number }>>("find_duplicates", { root: "~", minSizeMb: 10 });
          const totalSize = groups.reduce((s, g) => s + g.wasted_bytes, 0);
          const aiItems = groups.map((g) => ({
            key: g.hash,
            name: g.files[0]?.name,
            size_bytes: g.file_size,
            paths: g.files.map((f) => f.path),
            copies: g.files.length,
          }));
          const pathMap = new Map<string, { path: string; size: number }[]>();
          groups.forEach((g) => pathMap.set(g.hash, g.files.map((f) => ({ path: f.path, size: g.file_size }))));
          return { totalSize, itemCount: groups.length, aiItems, pathMap };
        },
        "duplicates",
      ),
    );

    // 相似照片
    tasks.push(
      scanAndAnalyze(
        "photos",
        async () => {
          const groups = await invoke<Array<{ group_id: number; group_type: string; photos: { path: string; size_bytes: number; modified: number; name: string }[]; total_size: number }>>("scan_similar_photos");
          const totalSize = groups.reduce((s, g) => s + g.total_size, 0);
          const aiItems = groups.map((g) => ({
            key: String(g.group_id),
            group_type: g.group_type,
            count: g.photos.length,
            photos: g.photos.map((p) => ({ path: p.path, name: p.name, size_bytes: p.size_bytes, modified: p.modified })),
          }));
          const pathMap = new Map<string, { path: string; size: number }[]>();
          groups.forEach((g) => pathMap.set(String(g.group_id), g.photos.map((p) => ({ path: p.path, size: p.size_bytes }))));
          return { totalSize, itemCount: groups.length, aiItems, pathMap };
        },
        "similar_photos",
      ),
    );

    // 浏览器
    tasks.push(
      scanAndAnalyze(
        "browsers",
        async () => {
          const browsers = await invoke<Array<{ browser: string; categories: { category_type: string; label: string; size_bytes: number; paths: string[] }[]; total_size: number }>>("scan_browsers");
          const totalSize = browsers.reduce((s, b) => s + b.total_size, 0);
          let cnt = 0;
          const aiItems: Array<Record<string, unknown>> = [];
          const pathMap = new Map<string, { path: string; size: number }[]>();
          for (const b of browsers) {
            for (const c of b.categories) {
              cnt += 1;
              const key = `${b.browser}:${c.category_type}`;
              aiItems.push({
                key,
                browser: b.browser,
                category: c.category_type,
                label: c.label,
                size_bytes: c.size_bytes,
              });
              pathMap.set(key, c.paths.map((p) => ({ path: p, size: c.size_bytes / Math.max(1, c.paths.length) })));
            }
          }
          return { totalSize, itemCount: cnt, aiItems, pathMap };
        },
        "browser_privacy",
      ),
    );

    // 应用（只分析，不自动选中可卸载项，因为卸载需要用户确认）
    tasks.push(
      scanAndAnalyze(
        "apps",
        async () => {
          const apps = await invoke<Array<{ name: string; bundle_id: string; app_size: number; remnant_size: number; remnants: { path: string; size_bytes: number }[] }>>("scan_installed_apps");
          const totalSize = apps.reduce((s, a) => s + a.remnant_size, 0);
          const aiItems = apps.map((a) => ({
            key: a.bundle_id,
            name: a.name,
            bundle_id: a.bundle_id,
            app_size: a.app_size,
            remnant_size: a.remnant_size,
            remnant_count: a.remnants.length,
          }));
          const pathMap = new Map<string, { path: string; size: number }[]>();
          // 应用卸载不直接加入一键清理（太危险），只提供建议
          apps.forEach((a) => pathMap.set(a.bundle_id, []));
          return { totalSize, itemCount: apps.length, aiItems, pathMap };
        },
        "app_uninstall",
      ),
    );

    await Promise.allSettled(tasks);
    clearInterval(timer);
    setElapsedMs(Date.now() - t0);

    // 总体摘要（再调一次 AI）
    try {
      const curModules = await new Promise<Module[]>((resolve) => {
        setModules((prev) => {
          resolve(prev);
          return prev;
        });
      });
      const summaryItems = [
        {
          key: "overall",
          scanned: curModules.map((m) => ({
            category: m.label,
            item_count: m.itemCount,
            total_size_mb: Math.round(m.totalSize / 1024 / 1024),
            ai_safe_delete_size_mb: Math.round(m.safeDeleteSize / 1024 / 1024),
            ai_safe_delete_count: m.safeDeleteCount,
          })),
        },
      ];
      // 使用一个特殊 advice_type（复用 system_clean prompt 但期望单个整体结论）
      // 直接本地拼一个总结
      const topRisks = curModules
        .filter((m) => m.totalSize > 0)
        .sort((a, b) => b.totalSize - a.totalSize)
        .slice(0, 3)
        .map((m) => `${m.label} (${formatSize(m.totalSize)})`);
      const summary = `本次 AI 扫描发现 ${formatSize(totalScanned)} 可审查数据，其中 ${formatSize(totalSafeDelete)}（共 ${totalSafeCount} 项）被 AI 判定可安全清理。占用 Top3：${topRisks.join("、")}。点击"一键清理 AI 推荐"可直接释放空间。`;
      setOverallSummary(summary);
      void summaryItems;
    } catch {
      // ignore summary errors
    }

    setPhase("done");
  }

  async function cleanAll() {
    const paths: string[] = [];
    for (const m of modules) {
      // 应用卸载单独走逻辑（不自动清理）
      if (m.id === "apps") continue;
      for (const s of m.safeItems) paths.push(s.path);
    }
    if (paths.length === 0) return;
    if (!confirm(`即将把 ${paths.length} 项（${formatSize(totalSafeDelete)}）移到 ~/Documents/trashllm/\n\n这些都是 Claude Opus 4.7 判定"可安全删除"的项目。可从 trashllm 恢复。\n\n继续？`)) return;
    setCleaning(true);
    try {
      const msg = await invoke<string>("move_to_trashllm", { paths });
      setCleanResult(msg);
      // 从 safeItems 移除已删除
      setModules((prev) => prev.map((m) => ({ ...m, safeItems: [], safeDeleteCount: 0, safeDeleteSize: 0 })));
    } catch (e) {
      setError(String(e));
    }
    setCleaning(false);
  }

  const isRunning = phase === "ai_analyze";
  const isDone = phase === "done";

  return (
    <div className="p-6 space-y-4">
      {/* Hero Header */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-purple-500 via-pink-500 to-orange-400 p-6 text-white shadow-xl">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute -top-10 -right-10 w-48 h-48 bg-white rounded-full blur-3xl" />
          <div className="absolute -bottom-10 -left-10 w-48 h-48 bg-yellow-300 rounded-full blur-3xl" />
        </div>
        <div className="relative flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Sparkles size={20} />
              <span className="text-xs font-semibold uppercase tracking-widest opacity-90">Claude Opus 4.7 Powered</span>
            </div>
            <h1 className="text-2xl font-bold mb-1">AI 全盘智能分析</h1>
            <p className="text-xs opacity-90">一次扫描六大模块，AI 给出精准清理建议，一键释放空间</p>
          </div>
          <button
            onClick={runFullScan}
            disabled={isRunning}
            className="group flex items-center gap-2 bg-white text-purple-600 font-bold px-5 py-3 rounded-full shadow-lg
                       hover:scale-105 active:scale-95 transition-all
                       disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100"
          >
            <Zap size={18} className="group-hover:rotate-12 transition-transform" />
            <span>{isRunning ? "分析中..." : isDone ? "再次扫描" : "开始 AI 分析"}</span>
          </button>
        </div>

        {/* Progress bar */}
        {phase !== "idle" && (
          <div className="relative mt-5">
            <div className="flex items-center justify-between mb-2 text-xs opacity-90">
              <span>{isDone ? "✅ 分析完成" : `分析进度 ${progress}%`}</span>
              <span className="flex items-center gap-1">
                <Clock size={11} />
                {(elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            <div className="h-2 bg-white/20 rounded-full overflow-hidden backdrop-blur">
              <div
                className="h-full bg-gradient-to-r from-yellow-300 to-white transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 px-4 py-3 bg-orange-50 rounded-xl text-sm">
          <AlertTriangle size={16} className="text-orange-500" />
          <span className="text-gray-600">{error}</span>
        </div>
      )}

      {/* Clean result */}
      {cleanResult && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">{cleanResult}</span>
        </div>
      )}

      {/* Overall summary */}
      {overallSummary && (
        <GlassCard className="bg-gradient-to-br from-purple-50 to-pink-50 border border-purple-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center text-white shrink-0">
              <Sparkles size={20} />
            </div>
            <div className="flex-1">
              <div className="text-[13px] font-semibold text-gray-800 mb-1">AI 总体建议</div>
              <p className="text-[12px] text-gray-600 leading-relaxed">{overallSummary}</p>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Summary stats */}
      {(isRunning || isDone) && (
        <div className="grid grid-cols-3 gap-3">
          <GlassCard className="!p-4">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-6 h-6 rounded-md bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white">
                <Maximize2 size={11} />
              </div>
              <span className="text-[11px] text-gray-400">已扫描</span>
            </div>
            <div className="text-xl font-bold text-gray-800">{formatSize(totalScanned)}</div>
          </GlassCard>
          <GlassCard className="!p-4">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-6 h-6 rounded-md bg-gradient-to-br from-green-400 to-emerald-400 flex items-center justify-center text-white">
                <Sparkles size={11} />
              </div>
              <span className="text-[11px] text-gray-400">AI 推荐清理</span>
            </div>
            <div className="text-xl font-bold text-green-600">{formatSize(totalSafeDelete)}</div>
          </GlassCard>
          <GlassCard className="!p-4">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-6 h-6 rounded-md bg-gradient-to-br from-orange-400 to-red-400 flex items-center justify-center text-white">
                <Trash2 size={11} />
              </div>
              <span className="text-[11px] text-gray-400">可清理文件</span>
            </div>
            <div className="text-xl font-bold text-gray-800">{totalSafeCount}</div>
          </GlassCard>
        </div>
      )}

      {/* Module cards */}
      {phase !== "idle" && (
        <div className="grid grid-cols-2 gap-3">
          {modules.map((m) => (
            <GlassCard key={m.id} className="!p-0 overflow-hidden">
              <div className="px-4 py-3">
                <div className="flex items-center gap-3 mb-2">
                  <div className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${m.color} flex items-center justify-center text-white shrink-0`}>
                    {m.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-gray-800">{m.label}</span>
                      <ModuleStatus status={m.status} />
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {m.status === "pending" && "等待中"}
                      {m.status === "scanning" && "扫描中..."}
                      {m.status === "analyzing" && `已扫 ${m.itemCount} 项，AI 分析中...`}
                      {m.status === "done" && `${m.itemCount} 项 · ${formatSize(m.totalSize)}`}
                      {m.status === "error" && (m.error ?? "出错")}
                    </div>
                  </div>
                </div>

                {m.status === "done" && m.safeDeleteSize > 0 && (
                  <div className="mt-2 flex items-center justify-between bg-green-50 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-green-700">
                      AI 推荐清理 <span className="font-bold">{m.safeDeleteCount}</span> 项
                    </div>
                    <div className="text-[12px] font-bold text-green-600">{formatSize(m.safeDeleteSize)}</div>
                  </div>
                )}
                {m.status === "done" && m.safeDeleteSize === 0 && m.totalSize > 0 && (
                  <div className="mt-2 flex items-center justify-center bg-amber-50 rounded-lg px-3 py-2">
                    <div className="text-[11px] text-amber-700">
                      AI 建议人工审查，未发现可直接清理项
                    </div>
                  </div>
                )}
                {m.advice.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                    {countByAction(m.advice).map(([action, n]) => (
                      <AIBadge key={action} action={action as AIAdvice["action"]} reason={`${n} 项`} compact />
                    ))}
                  </div>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Action bar */}
      {isDone && totalSafeDelete > 0 && (
        <div className="sticky bottom-4 flex items-center justify-end gap-3 bg-white/80 backdrop-blur-md border border-gray-200 rounded-2xl px-4 py-3 shadow-lg">
          <span className="text-xs text-gray-500">
            AI 推荐清理 <span className="font-bold text-gray-700">{totalSafeCount}</span> 项 · 共 {formatSize(totalSafeDelete)}
          </span>
          <GradientButton variant="red" onClick={cleanAll} disabled={cleaning}>
            <div className="flex items-center gap-1.5">
              <Sparkles size={14} />
              {cleaning ? "清理中..." : `一键清理 AI 推荐`}
            </div>
          </GradientButton>
        </div>
      )}

      {/* Empty state */}
      {phase === "idle" && (
        <GlassCard className="flex flex-col items-center py-10">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-400 via-pink-400 to-orange-400 flex items-center justify-center text-white mb-3 shadow-lg shadow-purple-300/40">
            <Sparkles size={28} />
          </div>
          <p className="text-sm font-semibold text-gray-800">点击右上角开始 AI 全盘分析</p>
          <p className="text-xs text-gray-400 mt-1">并行扫描 6 大模块 · AI 精准判断 · 一键清理推荐项</p>
          <div className="mt-4 flex items-center gap-1 text-[11px] text-gray-400">
            <ChevronRight size={11} />
            <span>预计耗时 2-5 分钟（取决于磁盘数据量）</span>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

function ModuleStatus({ status }: { status: Module["status"] }) {
  switch (status) {
    case "pending":
      return <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">等待</span>;
    case "scanning":
      return <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full animate-pulse">扫描中</span>;
    case "analyzing":
      return <span className="text-[10px] text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded-full animate-pulse">AI 分析</span>;
    case "done":
      return <span className="text-[10px] text-green-600 bg-green-50 px-1.5 py-0.5 rounded-full">完成</span>;
    case "error":
      return <span className="text-[10px] text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full">出错</span>;
  }
}

function countByAction(advice: AIAdvice[]): [string, number][] {
  const m = new Map<string, number>();
  for (const a of advice) {
    m.set(a.action, (m.get(a.action) ?? 0) + 1);
  }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
}
