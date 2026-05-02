import { useState, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge, AIAdviceBox } from "../components/AIBadge";
import { AIAnalyzeButton } from "../components/AIAnalyzeButton";
import { formatSize } from "../lib/format";
import { AIAdvice, getAIAdvice, isSafeAction } from "../lib/aiAdvice";
import {
  Search, Copy, AlertTriangle, Trash2, ChevronDown, ChevronUp, FolderOpen, Shield, Check,
} from "lucide-react";

interface DuplicateFile {
  path: string;
  name: string;
  short_path: string;
  is_keep: boolean;
}

interface DuplicateGroup {
  hash: string;
  file_size: number;
  size_display: string;
  files: DuplicateFile[];
  wasted_bytes: number;
  wasted_display: string;
}

export function Duplicates() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [minSizeMB, setMinSizeMB] = useState(1);

  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ total: number; fromCache: number; fromAI: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  const totalWasted = groups.reduce((s, g) => s + g.wasted_bytes, 0);
  const totalGroups = groups.length;
  const totalFiles = groups.reduce((s, g) => s + g.files.length, 0);

  const aiRecommendedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const g of groups) {
      const adv = aiMap.get(g.hash);
      if (adv && isSafeAction(adv.action) && adv.delete) {
        adv.delete.forEach((p) => set.add(p));
      }
    }
    return set;
  }, [groups, aiMap]);

  const aiRecommendedSize = useMemo(() => {
    let bytes = 0;
    for (const g of groups) {
      const adv = aiMap.get(g.hash);
      if (adv && isSafeAction(adv.action) && adv.delete) {
        bytes += g.file_size * adv.delete.length;
      }
    }
    return bytes;
  }, [groups, aiMap]);

  const selectedSize = useMemo(() => {
    let bytes = 0;
    for (const g of groups) {
      for (const f of g.files) {
        if (selectedPaths.has(f.path)) bytes += g.file_size;
      }
    }
    return bytes;
  }, [groups, selectedPaths]);

  async function scan() {
    setScanning(true);
    setError(null);
    setAiMap(new Map());
    setAiStats(null);
    setSelectedPaths(new Set());
    setCleanResult(null);
    try {
      const home = "~";
      const result = await invoke<DuplicateGroup[]>("find_duplicates", {
        root: home,
        minSizeMb: minSizeMB,
      });
      setGroups(result);
    } catch (e) {
      setError(String(e));
    }
    setScanning(false);
  }

  async function analyzeWithAI() {
    if (groups.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const items = groups.map((g) => ({
        key: g.hash,
        name: g.files[0]?.name,
        size_bytes: g.file_size,
        paths: g.files.map((f) => f.path),
        copies: g.files.length,
      }));
      const resp = await getAIAdvice("duplicates", items);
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

  function toggleSelectPath(path: string) {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function selectAIRecommended() {
    setSelectedPaths(new Set(aiRecommendedPaths));
  }

  async function cleanSelected() {
    if (selectedPaths.size === 0) return;
    if (!confirm(`确定将 ${selectedPaths.size} 个文件移到 trashllm 回收目录？\n\n可从 ~/Documents/trashllm 恢复。`)) return;
    setCleaning(true);
    try {
      const msg = await invoke<string>("move_to_trashllm", { paths: Array.from(selectedPaths) });
      setCleanResult(msg);
      // 从 groups 里移除被删的文件
      setGroups((prev) =>
        prev
          .map((g) => ({
            ...g,
            files: g.files.filter((f) => !selectedPaths.has(f.path)),
          }))
          .map((g) => ({
            ...g,
            wasted_bytes: g.file_size * Math.max(0, g.files.length - 1),
          }))
          .filter((g) => g.files.length >= 2),
      );
      setSelectedPaths(new Set());
    } catch (e) {
      setError(String(e));
    }
    setCleaning(false);
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">重复文件</h1>
          <p className="text-sm text-gray-400">查找并清理重复的文件副本</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={minSizeMB}
            onChange={(e) => setMinSizeMB(Number(e.target.value))}
            className="text-xs bg-white/60 border border-gray-200 rounded-lg px-2 py-1.5 text-gray-600"
          >
            <option value={0.1}>100 KB+</option>
            <option value={1}>1 MB+</option>
            <option value={10}>10 MB+</option>
            <option value={50}>50 MB+</option>
            <option value={100}>100 MB+</option>
          </select>
          <GradientButton onClick={scan} disabled={scanning} variant="green">
            <div className="flex items-center gap-1.5">
              <Search size={14} />
              {scanning ? "扫描中..." : "开始扫描"}
            </div>
          </GradientButton>
        </div>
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

      {/* Stats */}
      {groups.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="浪费空间"
            value={formatSize(totalWasted)}
            icon={<Copy size={11} />}
            gradient="from-orange-500 to-red-500"
          />
          <StatCard
            title="重复组"
            value={`${totalGroups}`}
            subtitle="组"
            icon={<Copy size={11} />}
            gradient="from-green-500 to-emerald-500"
          />
          <StatCard
            title="重复文件"
            value={`${totalFiles}`}
            subtitle="个"
            icon={<Trash2 size={11} />}
            gradient="from-blue-500 to-indigo-500"
          />
        </div>
      )}

      {/* AI Analyze Bar */}
      {groups.length > 0 && (
        <GlassCard className="!py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <span className="font-medium text-gray-700">🤖 AI 智能分析</span>
              <span className="ml-2 text-gray-400">
                {aiStats
                  ? `已为 ${aiStats.total} 组给出建议`
                  : "判断每组的安全等级（venv / 模型缓存 / 用户数据 等）"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              {aiRecommendedPaths.size > 0 && (
                <button
                  onClick={selectAIRecommended}
                  className="text-[11px] text-purple-500 hover:text-purple-700 font-medium"
                >
                  选中 AI 推荐（{formatSize(aiRecommendedSize)}）
                </button>
              )}
              <AIAnalyzeButton
                onClick={analyzeWithAI}
                loading={aiLoading}
                hasResults={aiMap.size > 0}
                stats={aiStats ?? undefined}
              />
            </div>
          </div>
          {aiError && (
            <div className="mt-2 text-[11px] text-orange-500">{aiError}</div>
          )}
        </GlassCard>
      )}

      {/* Scanning */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描重复文件（可能需要几分钟）...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty */}
      {!scanning && groups.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Copy size={36} className="text-green-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">没有发现重复文件</p>
          <p className="text-xs text-gray-400 mt-1">点击「开始扫描」查找重复文件</p>
        </GlassCard>
      )}

      {/* Groups list */}
      {groups.map((group) => {
        const isExpanded = expandedHash === group.hash;
        const advice = aiMap.get(group.hash);
        const aiDeleteSet = new Set(advice?.delete ?? []);
        const aiKeep = advice?.keep;
        return (
          <GlassCard key={group.hash} className="!p-0 overflow-hidden">
            {/* Group header */}
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() => setExpandedHash(isExpanded ? null : group.hash)}
            >
              <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-green-400 to-emerald-400 flex items-center justify-center text-white mr-3 shrink-0">
                <Copy size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800 flex items-center gap-2 flex-wrap">
                  <span>{group.files[0]?.name}</span>
                  <span className="text-[11px] text-gray-400 font-normal">{group.files.length} 个副本</span>
                  {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} />}
                </div>
                <div className="text-[11px] text-gray-400">
                  每个 {group.size_display} · 浪费 {group.wasted_display}
                </div>
              </div>
              <div className="text-[13px] font-bold text-orange-500 mr-3">
                {group.wasted_display}
              </div>
              {isExpanded ? (
                <ChevronUp size={16} className="text-gray-400" />
              ) : (
                <ChevronDown size={16} className="text-gray-400" />
              )}
            </button>

            {/* Expanded file list */}
            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {advice && (
                  <div className="px-4 pt-3 pb-1">
                    <AIAdviceBox reason={advice.reason} />
                  </div>
                )}
                {group.files.map((file, idx) => {
                  const aiSaysDelete = aiDeleteSet.has(file.path);
                  const aiSaysKeep = aiKeep === file.path;
                  const isKeep = file.is_keep;
                  const isSelected = selectedPaths.has(file.path);
                  return (
                    <div
                      key={idx}
                      className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]"
                    >
                      {isKeep ? (
                        <Shield size={14} className="text-green-500 mr-2 shrink-0" />
                      ) : (
                        <Trash2 size={14} className="text-gray-300 mr-2 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] text-gray-700 truncate">{file.name}</div>
                        <div className="text-[11px] text-gray-400 truncate">{file.short_path}</div>
                      </div>
                      {aiSaysKeep && (
                        <span className="text-[10px] text-red-600 bg-red-50 px-2 py-0.5 rounded-full font-medium mr-1">
                          AI: 保留
                        </span>
                      )}
                      {aiSaysDelete && (
                        <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium mr-1">
                          AI: 可删
                        </span>
                      )}
                      {isKeep && !advice && (
                        <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium mr-1">
                          保留
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          invoke("plugin:opener|open_path", {
                            path: file.path.replace(/\/[^/]+$/, ""),
                          });
                        }}
                        className="mr-2 p-1 text-gray-400 hover:text-gray-600"
                        title="在 Finder 中显示"
                      >
                        <FolderOpen size={14} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectPath(file.path);
                        }}
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? "bg-gradient-to-br from-red-400 to-orange-400"
                            : "border-2 border-gray-200"
                        }`}
                        title={isSelected ? "取消选中" : "标记删除"}
                      >
                        {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        );
      })}

      {/* Action bar */}
      {selectedPaths.size > 0 && (
        <div className="sticky bottom-4 flex items-center justify-end gap-3 bg-white/80 backdrop-blur-md border border-gray-200 rounded-2xl px-4 py-3 shadow-lg">
          <span className="text-xs text-gray-500">
            已选 {selectedPaths.size} 个 · 释放 {formatSize(selectedSize)}
          </span>
          <button onClick={() => setSelectedPaths(new Set())} className="text-xs text-gray-400 hover:text-gray-600">
            取消全选
          </button>
          <GradientButton variant="red" onClick={cleanSelected} disabled={cleaning}>
            <div className="flex items-center gap-1.5">
              <Trash2 size={14} />
              {cleaning ? "清理中..." : `清理 ${formatSize(selectedSize)}`}
            </div>
          </GradientButton>
        </div>
      )}
    </div>
  );
}
