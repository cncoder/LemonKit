import { useState, useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { useToast } from "../components/Toast";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge, AIAdviceBox } from "../components/AIBadge";
import { formatSize } from "../lib/format";
import { AIAdvice } from "../lib/aiAdvice";
import {
  Sparkles, Search, Trash2, Check, AlertTriangle, HardDrive, Clock,
  FolderOpen, Code, Box, Database, Mail, RefreshCw, Link2, ArrowRight,
} from "lucide-react";

interface DeepItem {
  key: string;
  category: string;
  label: string;
  path: string;
  exists: boolean;
  is_symlink: boolean;
  size_bytes: number;
  size_display: string;
  description: string;
  deletable: boolean;
  movable: boolean;
  risk: string;
}

interface LocalSnapshot {
  name: string;
  date: string;
}

interface ExtVolume {
  path: string;
  name: string;
  total_bytes: number;
  free_bytes: number;
  total_display: string;
  free_display: string;
}

const categoryIcons: Record<string, { icon: React.ReactNode; color: string }> = {
  dev: { icon: <Code size={14} />, color: "from-purple-400 to-indigo-400" },
  cache: { icon: <Database size={14} />, color: "from-blue-400 to-cyan-400" },
  vm: { icon: <Box size={14} />, color: "from-orange-400 to-red-400" },
  system: { icon: <HardDrive size={14} />, color: "from-gray-400 to-gray-500" },
  media: { icon: <FolderOpen size={14} />, color: "from-green-400 to-emerald-400" },
  message: { icon: <Mail size={14} />, color: "from-pink-400 to-rose-400" },
};

export function DeepClean() {
  const [items, setItems] = useState<DeepItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState<string | null>(null);
  const [cleanResult, setCleanResult] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [extVolumes, setExtVolumes] = useState<ExtVolume[]>([]);
  const [selectedVolume, setSelectedVolume] = useState<string | null>(null);
  const [migrating, setMigrating] = useState<string | null>(null);
  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const toast = useToast();

  const streamingRef = useRef<DeepItem[]>([]);

  async function scan() {
    setScanning(true);
    setError(null);
    setCleanResult(null);
    setAiMap(new Map());
    setItems([]);
    streamingRef.current = [];

    // 订阅流式事件
    const unlisteners: UnlistenFn[] = [];
    const itemUn = await listen<{ index: number; total: number; item: DeepItem }>("deep_clean:item", (e) => {
      const it = e.payload.item;
      if (!it.exists || it.size_bytes <= 0) return;
      streamingRef.current = [...streamingRef.current, it].sort((a, b) => b.size_bytes - a.size_bytes);
      setItems(streamingRef.current);
    });
    unlisteners.push(itemUn);

    const doneUn = await listen("deep_clean:done", () => {
      unlisteners.forEach((u) => u());
      setScanning(false);
      if (streamingRef.current.length > 0) autoAnalyze(streamingRef.current);
    });
    unlisteners.push(doneUn);

    try {
      const [snaps, vols] = await Promise.all([
        invoke<LocalSnapshot[]>("list_time_machine_snapshots"),
        invoke<ExtVolume[]>("list_external_volumes"),
      ]);
      setSnapshots(snaps);
      setExtVolumes(vols);
      if (vols.length > 0) setSelectedVolume(vols[0].path);

      // 启动流式扫描
      invoke("scan_deep_items_stream").catch((e) => {
        setError(String(e));
        setScanning(false);
      });
    } catch (e) {
      setError(String(e));
      setScanning(false);
    }
  }

  async function autoAnalyze(deep: DeepItem[]) {
    setAiLoading(true);
    const aiItems = deep.filter((d) => d.exists && d.size_bytes > 10_000_000).map((d) => ({
      key: d.key,
      label: d.label,
      category: d.category,
      path: d.path,
      size_bytes: d.size_bytes,
      is_symlink: d.is_symlink,
    }));
    if (aiItems.length === 0) {
      setAiLoading(false);
      return;
    }

    const reqId = `deep_${Date.now()}`;
    const unlisteners: UnlistenFn[] = [];
    const batchUn = await listen<{ requestId: string; advice: AIAdvice[] }>("ai_advice:batch", (e) => {
      if (e.payload.requestId !== reqId) return;
      setAiMap((prev) => {
        const next = new Map(prev);
        e.payload.advice.forEach((a) => next.set(a.key, a));
        return next;
      });
    });
    unlisteners.push(batchUn);

    const doneUn = await listen<{ requestId: string }>("ai_advice:done", (e) => {
      if (e.payload.requestId !== reqId) return;
      setAiLoading(false);
      unlisteners.forEach((u) => u());
    });
    unlisteners.push(doneUn);

    invoke("get_ai_advice_stream", {
      requestId: reqId,
      adviceType: "deep_clean",
      items: aiItems,
    }).catch((e) => {
      console.error(e);
      setAiLoading(false);
      unlisteners.forEach((u) => u());
    });
  }

  useEffect(() => {
    scan();
  }, []);

  const totalSize = items.reduce((s, i) => s + i.size_bytes, 0);
  const moveRecommendSize = useMemo(() => {
    let bytes = 0;
    for (const it of items) {
      const adv = aiMap.get(it.key);
      if (adv?.action === "movable" || adv?.action === ("archive" as AIAdvice["action"])) bytes += it.size_bytes;
    }
    return bytes;
  }, [items, aiMap]);

  const deleteRecommendSize = useMemo(() => {
    let bytes = 0;
    for (const it of items) {
      const adv = aiMap.get(it.key);
      if (adv?.action === "safe_delete") bytes += it.size_bytes;
    }
    return bytes;
  }, [items, aiMap]);

  async function cleanItem(item: DeepItem) {
    if (!item.deletable) return;
    if (!confirm(`清理 ${item.label}？\n\n${item.description}\n\n路径：${item.path}\n\n内容会移到 ~/Documents/trashllm/（可恢复）。`)) return;
    setCleaning(item.key);
    setError(null);
    try {
      const msg = await invoke<string>("clean_deep_path", { path: item.path });
      setCleanResult(msg);
      // 重扫
      scan();
    } catch (e) {
      setError(String(e));
    }
    setCleaning(null);
  }

  async function deleteAllSnapshots() {
    if (!confirm(`删除 ${snapshots.length} 个 Time Machine 本地快照？\n\n这些是 macOS 自动创建的本地备份点，占用空间但不影响你的文件。删除后可以释放磁盘空间。`)) return;
    setCleaning("snapshots");
    try {
      const msg = await invoke<string>("delete_all_time_machine_snapshots");
      setCleanResult(msg);
      setSnapshots([]);
    } catch (e) {
      setError(String(e));
    }
    setCleaning(null);
  }

  const [migrateProgress, setMigrateProgress] = useState<Map<string, number>>(new Map());

  async function migrateItem(item: DeepItem) {
    if (!selectedVolume) {
      alert("请先选择外挂盘");
      return;
    }
    if (!confirm(`迁移 ${item.label} 到 ${selectedVolume}？\n\n操作：\n1. rsync 复制到外挂盘\n2. 原目录备份到 ~/Documents/trashllm/\n3. 建立 symlink 指向外挂盘\n\n大目录可能耗时数分钟，进度会实时显示。`)) return;
    setMigrating(item.key);
    setError(null);

    // 订阅迁移进度事件
    const unlisteners: UnlistenFn[] = [];
    const progUn = await listen<{ key: string; percent: number }>("migrate:progress", (e) => {
      if (e.payload.key === item.path) {
        setMigrateProgress((prev) => new Map(prev).set(item.key, e.payload.percent));
      }
    });
    unlisteners.push(progUn);

    try {
      const msg = await invoke<string>("migrate_to_external_stream", { src: item.path, extDir: selectedVolume });
      setCleanResult(msg);
      scan();
    } catch (e) {
      setError(String(e));
    }
    setMigrating(null);
    setMigrateProgress((prev) => {
      const next = new Map(prev);
      next.delete(item.key);
      return next;
    });
    unlisteners.forEach((u) => u());
  }

  async function restoreFromExternal(item: DeepItem) {
    if (!confirm(`把 ${item.label} 从外挂盘回迁到本地？`)) return;
    setMigrating(item.key);
    setError(null);
    try {
      const msg = await invoke<string>("migrate_from_external", { src: item.path });
      setCleanResult(msg);
      scan();
    } catch (e) {
      setError(String(e));
    }
    setMigrating(null);
  }

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">深度清理 / 外挂迁移</h1>
          <p className="text-sm text-gray-400">挖掘 macOS 隐藏大户目录 · AI 智能分级 · 外挂盘 Symlink 迁移</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              await invoke("clear_ai_cache");
              toast.push({ kind: "success", title: "已清除 AI 缓存" });
              scan();
            }}
            className="text-[11px] text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-full hover:bg-gray-50"
            title="清除本地 AI 建议缓存后重新分析"
          >
            清缓存重分析
          </button>
          <GradientButton onClick={scan} disabled={scanning} variant="purple">
            <div className="flex items-center gap-1.5">
              {scanning ? <RefreshCw size={14} className="animate-spin" /> : <Search size={14} />}
              {scanning ? "扫描中..." : "重新扫描"}
            </div>
          </GradientButton>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 bg-orange-50 rounded-xl text-sm">
          <AlertTriangle size={16} className="text-orange-500" />
          <span className="text-gray-600">{error}</span>
        </div>
      )}

      {cleanResult && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">{cleanResult}</span>
        </div>
      )}

      {/* Stats */}
      {items.length > 0 && (
        <div className="flex gap-3">
          <StatCard title="可清理总量" value={formatSize(totalSize)} icon={<HardDrive size={11} />} gradient="from-orange-500 to-red-500" />
          <StatCard title="AI 建议外挂" value={formatSize(moveRecommendSize)} icon={<Link2 size={11} />} gradient="from-blue-500 to-cyan-500" />
          <StatCard title="AI 建议清理" value={formatSize(deleteRecommendSize)} icon={<Trash2 size={11} />} gradient="from-green-500 to-emerald-500" />
        </div>
      )}

      {/* Time Machine Snapshots */}
      {snapshots.length > 0 && (
        <GlassCard>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-amber-400 to-orange-400 flex items-center justify-center text-white">
                <Clock size={16} />
              </div>
              <div>
                <div className="text-[13px] font-semibold text-gray-800">Time Machine 本地快照</div>
                <div className="text-[11px] text-gray-400">{snapshots.length} 个快照 · 占用磁盘空间（苹果官方允许删除）</div>
              </div>
            </div>
            <GradientButton variant="orange" onClick={deleteAllSnapshots} disabled={cleaning === "snapshots"} size="sm">
              <div className="flex items-center gap-1.5">
                <Trash2 size={12} />
                {cleaning === "snapshots" ? "删除中..." : "一键删除全部"}
              </div>
            </GradientButton>
          </div>
        </GlassCard>
      )}

      {/* External Volume Selector */}
      {extVolumes.length > 0 ? (
        <GlassCard className="!py-3 bg-gradient-to-r from-blue-50 to-cyan-50 border border-blue-100">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[13px] text-gray-700">
              <Link2 size={14} className="text-blue-500" />
              <span className="font-medium">外挂盘</span>
            </div>
            <select
              value={selectedVolume ?? ""}
              onChange={(e) => setSelectedVolume(e.target.value)}
              className="text-xs bg-white border border-gray-200 rounded-lg px-2 py-1 text-gray-700"
            >
              {extVolumes.map((v) => (
                <option key={v.path} value={v.path}>
                  {v.name} — 可用 {v.free_display} / {v.total_display}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-gray-400">选中后可一键把大目录迁移到外挂盘</span>
          </div>
        </GlassCard>
      ) : (
        <GlassCard className="!py-3 bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200">
          <div className="flex items-start gap-3">
            <Link2 size={16} className="text-amber-500 mt-0.5" />
            <div className="text-[12px] text-gray-700 leading-relaxed">
              <div className="font-medium text-amber-800 mb-1">没有可用的外挂盘</div>
              <div className="text-gray-600">
                LemonKit 自动过滤了：read-only DMG（如 Claude installer）、Time Machine 备份盘（ACL 禁写）、容量&lt;5GB 的盘。
              </div>
              <div className="text-gray-600 mt-1">
                若你确认某外挂盘可用：①确认它不是 Time Machine 备份盘；②前往 <span className="font-medium">系统设置 → 隐私与安全 → 文件与文件夹</span>，给 LemonKit 勾选"可移动卷"；③重新插拔后点击"重新扫描"。
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      {aiLoading && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-purple-50 rounded-xl text-[12px] text-purple-700">
          <Sparkles size={14} className="text-purple-500 animate-pulse" />
          <span>Claude Opus 4.7 正在分析每一项的安全等级...</span>
        </div>
      )}

      {/* Items list */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描系统隐藏大户目录（1-2 分钟）...</span>
          </div>
        </GlassCard>
      )}

      {items.map((item) => {
        const advice = aiMap.get(item.key);
        const style = categoryIcons[item.category] ?? categoryIcons.system;
        return (
          <GlassCard key={item.key} className="!p-0 overflow-hidden">
            <div className="px-4 py-3 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${style.color} flex items-center justify-center text-white shrink-0`}>
                {style.icon}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-gray-800">{item.label}</span>
                  {item.is_symlink && (
                    <span className="text-[10px] bg-cyan-50 text-cyan-700 border border-cyan-200 px-1.5 py-0.5 rounded-full">
                      已外挂
                    </span>
                  )}
                  {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} />}
                </div>
                <div className="text-[11px] text-gray-400 truncate mt-0.5">
                  {item.path.replace(/^\/Users\/[^/]+/, "~")}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">{item.description}</div>
              </div>
              <div className="text-right shrink-0">
                <div className={`text-[14px] font-bold ${item.size_bytes > 5_000_000_000 ? "text-red-500" : item.size_bytes > 1_000_000_000 ? "text-orange-500" : "text-gray-700"}`}>
                  {item.size_display}
                </div>
                <div className="mt-1.5 flex gap-1.5 items-center justify-end">
                  {item.is_symlink ? (
                    <button
                      onClick={() => restoreFromExternal(item)}
                      disabled={migrating === item.key}
                      className="text-[11px] text-blue-600 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full hover:bg-blue-100 disabled:opacity-50"
                    >
                      回迁本地
                    </button>
                  ) : (
                    <>
                      {item.movable && selectedVolume && (
                        <div className="flex items-center gap-1">
                          {migrating === item.key && migrateProgress.has(item.key) && (
                            <div className="w-16 h-1.5 bg-blue-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-blue-400 to-cyan-400 transition-all"
                                style={{ width: `${migrateProgress.get(item.key) ?? 0}%` }}
                              />
                            </div>
                          )}
                          <button
                            onClick={() => migrateItem(item)}
                            disabled={migrating === item.key}
                            className="text-[11px] text-blue-600 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full hover:bg-blue-100 disabled:opacity-50 flex items-center gap-1"
                            title="迁移到外挂盘"
                          >
                            {migrating === item.key ? (
                              <>
                                <RefreshCw size={10} className="animate-spin" />
                                {migrateProgress.get(item.key) ?? 0}%
                              </>
                            ) : (
                              <><ArrowRight size={10} />外挂</>
                            )}
                          </button>
                        </div>
                      )}
                      {item.deletable && (
                        <button
                          onClick={() => cleanItem(item)}
                          disabled={cleaning === item.key}
                          className="text-[11px] text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full hover:bg-red-100 disabled:opacity-50 flex items-center gap-1"
                        >
                          {cleaning === item.key ? <RefreshCw size={10} className="animate-spin" /> : <Trash2 size={10} />}
                          清理
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
            {advice && (
              <div className="px-4 pb-3">
                <AIAdviceBox reason={advice.reason} />
              </div>
            )}
          </GlassCard>
        );
      })}

      {!scanning && items.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Sparkles size={36} className="text-purple-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">正在首次扫描...</p>
        </GlassCard>
      )}
    </div>
  );
}
