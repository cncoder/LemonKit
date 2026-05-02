import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge } from "../components/AIBadge";
import { AIAnalyzeButton } from "../components/AIAnalyzeButton";
import { AIAdvice, getAIAdvice } from "../lib/aiAdvice";
import { formatSize } from "../lib/format";
import {
  Search, Trash2, Folder, FileText, Globe, Hammer, Cloud, Check, AlertTriangle, Sparkles,
  ChevronDown, ChevronUp, FolderOpen, File,
} from "lucide-react";

interface CleanupFile {
  path: string;
  short_path: string;
  name: string;
  size_bytes: number;
  size_display: string;
  is_dir: boolean;
}

interface CleanupItem {
  category: string;
  description: string;
  size_display: string;
  size_bytes: number;
  item_count: number;
  risk: string;
  selected: boolean;
  path: string;
  files: CleanupFile[];
}

interface CleanResult {
  freed_space: string;
  items_cleaned: number;
  free_now: string;
}

const categoryIcons: Record<string, { icon: React.ReactNode; colors: string }> = {
  "User essentials": { icon: <Folder size={16} />, colors: "from-yellow-400 to-orange-400" },
  "App caches": { icon: <FileText size={16} />, colors: "from-blue-400 to-blue-500" },
  "Browsers": { icon: <Globe size={16} />, colors: "from-cyan-400 to-blue-400" },
  "Developer tools": { icon: <Hammer size={16} />, colors: "from-purple-400 to-indigo-400" },
  "Cloud & Office": { icon: <Cloud size={16} />, colors: "from-sky-400 to-blue-400" },
  "Applications": { icon: <Folder size={16} />, colors: "from-green-400 to-emerald-400" },
};

function getCategoryStyle(cat: string) {
  for (const [key, val] of Object.entries(categoryIcons)) {
    if (cat.toLowerCase().includes(key.toLowerCase())) return val;
  }
  return { icon: <Folder size={16} />, colors: "from-gray-400 to-gray-500" };
}

export function SystemClean() {
  const [items, setItems] = useState<CleanupItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<CleanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ total: number; fromCache: number; fromAI: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  async function analyzeWithAI() {
    if (items.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const payload = items.map((it, idx) => ({
        key: `${it.category}:${it.description}:${idx}`,
        category: it.category,
        description: it.description,
        path: it.path,
        size_bytes: it.size_bytes,
        item_count: it.item_count,
        risk: it.risk,
      }));
      const resp = await getAIAdvice("system_clean", payload);
      const map = new Map<string, AIAdvice>();
      resp.advice.forEach((a) => map.set(a.key, a));
      setAiMap(map);
      setAiStats({ total: resp.advice.length, fromCache: resp.from_cache, fromAI: resp.from_ai });
      if (resp.error) setAiError(resp.error);
    } catch (e) {
      setAiError(String(e));
    }
    setAiLoading(false);
  }

  const selectedItems = items.filter((i) => i.selected);
  const totalSelected = selectedItems.reduce((s, i) => s + i.size_bytes, 0);

  async function scan() {
    setScanning(true);
    setError(null);
    setCleanResult(null);
    try {
      const result = await invoke<CleanupItem[]>("scan_cleanable");
      setItems(result);
    } catch (e: any) {
      setError(String(e));
    }
    setScanning(false);
  }

  async function clean() {
    setCleaning(true);
    setError(null);
    try {
      const result = await invoke<CleanResult>("execute_clean");
      setCleanResult(result);
      setItems([]);
    } catch (e: any) {
      setError(String(e));
    }
    setCleaning(false);
  }

  function toggleItem(idx: number) {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, selected: !item.selected } : item)),
    );
  }

  function toggleAll(selected: boolean) {
    setItems((prev) => prev.map((item) => ({ ...item, selected })));
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">系统清理</h1>
          <p className="text-sm text-gray-400">扫描并清理系统垃圾文件，释放磁盘空间</p>
        </div>
        <GradientButton onClick={scan} disabled={scanning}>
          <div className="flex items-center gap-1.5">
            <Search size={14} />
            {scanning ? "扫描中..." : "开始扫描"}
          </div>
        </GradientButton>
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
          <span className="text-gray-700 font-medium">
            清理完成！释放了 {cleanResult.freed_space}，清理了 {cleanResult.items_cleaned} 项
          </span>
        </div>
      )}

      {/* Stats */}
      {items.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="可清理"
            value={formatSize(totalSelected)}
            icon={<Trash2 size={11} />}
            gradient="from-orange-500 to-red-500"
          />
          <StatCard
            title="已扫描"
            value={`${items.length}`}
            subtitle="个类别"
            icon={<FileText size={11} />}
            gradient="from-blue-500 to-indigo-500"
          />
          <StatCard
            title="已选择"
            value={`${selectedItems.length} 项`}
            icon={<Check size={11} />}
            gradient="from-purple-500 to-pink-500"
          />
        </div>
      )}

      {/* AI bar */}
      {items.length > 0 && (
        <GlassCard className="!py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <span className="font-medium text-gray-700">🤖 AI 智能分析</span>
              <span className="ml-2 text-gray-400">
                {aiStats ? `已为 ${aiStats.total} 类给出建议` : "判断哪些清理安全、哪些会影响工作"}
              </span>
            </div>
            <AIAnalyzeButton onClick={analyzeWithAI} loading={aiLoading} hasResults={aiMap.size > 0} stats={aiStats ?? undefined} />
          </div>
          {aiError && <div className="mt-2 text-[11px] text-orange-500">{aiError}</div>}
        </GlassCard>
      )}

      {/* Scanning indicator */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描系统文件...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {!scanning && items.length === 0 && !cleanResult && (
        <GlassCard className="flex flex-col items-center py-8">
          <Sparkles size={36} className="text-green-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">系统很干净！</p>
          <p className="text-xs text-gray-400 mt-1">点击「开始扫描」检查可清理的文件</p>
        </GlassCard>
      )}

      {/* Item list */}
      {items.length > 0 && (
        <div className="space-y-2">
          {items.map((item, idx) => {
            const style = getCategoryStyle(item.category);
            const isExpanded = expandedIdx === idx;
            const hasFiles = item.files && item.files.length > 0;
            const advice = aiMap.get(`${item.category}:${item.description}:${idx}`);
            return (
              <GlassCard key={idx} className="!p-0 overflow-hidden">
                <div
                  className="flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors cursor-pointer"
                  onClick={() => hasFiles && setExpandedIdx(isExpanded ? null : idx)}
                >
                  {/* Category icon */}
                  <div
                    className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${style.colors} flex items-center justify-center text-white mr-3 shrink-0`}
                  >
                    {style.icon}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-gray-800 flex items-center gap-2 flex-wrap">
                      <span className="truncate">{item.description}</span>
                      {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} compact />}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {item.category}
                      {item.path && (
                        <span className="ml-1 text-gray-300">· {item.path.replace(/^\/Users\/[^/]+/, "~")}</span>
                      )}
                      {advice && <span className="ml-2 text-purple-400">· {advice.reason}</span>}
                    </div>
                  </div>

                  {/* Size */}
                  <div className="text-right mr-3 shrink-0">
                    <div
                      className={`text-[13px] font-bold ${
                        item.size_bytes > 1_073_741_824
                          ? "text-red-500"
                          : item.size_bytes > 104_857_600
                            ? "text-orange-500"
                            : "text-green-500"
                      }`}
                    >
                      {item.size_display}
                    </div>
                    {item.item_count > 0 && (
                      <div className="text-[11px] text-gray-400">{item.item_count} 项</div>
                    )}
                  </div>

                  {/* Expand arrow */}
                  {hasFiles && (
                    <div className="mr-2 text-gray-300">
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </div>
                  )}

                  {/* Checkbox */}
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleItem(idx); }}
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                      item.selected
                        ? "bg-gradient-to-br from-purple-400 to-purple-500"
                        : "border-2 border-gray-200"
                    }`}
                  >
                    {item.selected && <Check size={12} className="text-white" strokeWidth={3} />}
                  </button>
                </div>

                {/* Expanded file list */}
                {isExpanded && hasFiles && (
                  <div className="border-t border-black/[0.04]">
                    {item.files.map((file, fIdx) => (
                      <div
                        key={fIdx}
                        className="flex items-center px-4 py-2 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01] transition-colors"
                      >
                        {file.is_dir ? (
                          <FolderOpen size={14} className="text-amber-400 mr-2 shrink-0" />
                        ) : (
                          <File size={14} className="text-gray-300 mr-2 shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-[12px] text-gray-700 truncate">{file.name}</div>
                          <div className="text-[10px] text-gray-400 truncate">{file.short_path}</div>
                        </div>
                        <div className="text-[11px] text-gray-500 shrink-0">{file.size_display}</div>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Action bar */}
      {items.length > 0 && (
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-gray-400">已选择 {selectedItems.length} 项</span>
          <button
            onClick={() => toggleAll(false)}
            className="text-xs text-gray-400 hover:text-gray-600"
          >
            取消全选
          </button>
          <button
            onClick={() => toggleAll(true)}
            className="text-xs text-gray-400 hover:text-gray-600"
          >
            全选
          </button>
          <GradientButton
            onClick={clean}
            disabled={cleaning || selectedItems.length === 0}
          >
            <div className="flex items-center gap-1.5">
              <Trash2 size={14} />
              {cleaning ? "清理中..." : `清理 ${formatSize(totalSelected)}`}
            </div>
          </GradientButton>
        </div>
      )}
    </div>
  );
}
