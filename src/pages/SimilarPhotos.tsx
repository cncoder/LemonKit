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
  Image, Camera, Copy, Trash2, ChevronDown, ChevronUp, Shield, AlertTriangle, Check,
} from "lucide-react";

interface PhotoItem {
  path: string;
  name: string;
  short_path: string;
  size_bytes: number;
  size_display: string;
  modified: number;
  is_keep: boolean;
}

interface PhotoGroup {
  group_id: number;
  group_type: "screenshot" | "similar_size";
  photos: PhotoItem[];
  total_size: number;
  total_size_display: string;
}

export function SimilarPhotos() {
  const [groups, setGroups] = useState<PhotoGroup[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<string | null>(null);

  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ total: number; fromCache: number; fromAI: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const screenshotGroups = groups.filter((g) => g.group_type === "screenshot");
  const totalWasted = groups.reduce((s, g) => s + g.total_size, 0);
  const totalPhotos = groups.reduce((s, g) => s + g.photos.length, 0);

  const aiRecommendedPaths = useMemo(() => {
    const set = new Set<string>();
    for (const g of groups) {
      const adv = aiMap.get(String(g.group_id));
      if (adv && isSafeAction(adv.action) && adv.delete) {
        adv.delete.forEach((p) => set.add(p));
      }
    }
    return set;
  }, [groups, aiMap]);

  const selectedSize = useMemo(() => {
    let bytes = 0;
    for (const g of groups) {
      for (const p of g.photos) {
        if (selectedPaths.has(p.path)) bytes += p.size_bytes;
      }
    }
    return bytes;
  }, [groups, selectedPaths]);
  const aiRecommendedSize = useMemo(() => {
    let bytes = 0;
    for (const g of groups) {
      for (const p of g.photos) {
        if (aiRecommendedPaths.has(p.path)) bytes += p.size_bytes;
      }
    }
    return bytes;
  }, [groups, aiRecommendedPaths]);

  async function scan() {
    setScanning(true);
    setError(null);
    setAiMap(new Map());
    setAiStats(null);
    setSelectedPaths(new Set());
    setCleanResult(null);
    try {
      const result = await invoke<PhotoGroup[]>("scan_similar_photos");
      setGroups(result);
    } catch (e: unknown) {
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
        key: String(g.group_id),
        group_type: g.group_type,
        count: g.photos.length,
        photos: g.photos.map((p) => ({
          path: p.path,
          name: p.name,
          size_bytes: p.size_bytes,
          modified: p.modified,
        })),
      }));
      const resp = await getAIAdvice("similar_photos", items);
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
    if (!confirm(`确定删除 ${selectedPaths.size} 张照片？\n\n将移到 trashllm（可恢复）。`)) return;
    setCleaning(true);
    try {
      const msg = await invoke<string>("move_to_trashllm", { paths: Array.from(selectedPaths) });
      setCleanResult(msg);
      setGroups((prev) =>
        prev
          .map((g) => ({
            ...g,
            photos: g.photos.filter((p) => !selectedPaths.has(p.path)),
          }))
          .filter((g) => g.photos.length >= 2)
          .map((g) => ({
            ...g,
            total_size: g.photos.reduce((s, p) => s + p.size_bytes, 0),
          })),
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
          <h1 className="text-xl font-bold text-gray-800">相似图片</h1>
          <p className="text-sm text-gray-400">扫描截图和相似尺寸图片，清理冗余文件</p>
        </div>
        <GradientButton onClick={scan} disabled={scanning} variant="green">
          <div className="flex items-center gap-1.5">
            <Image size={14} />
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

      {cleanResult && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">{cleanResult}</span>
        </div>
      )}

      {/* Stats */}
      {groups.length > 0 && (
        <div className="flex gap-3">
          <StatCard title="可释放空间" value={formatSize(totalWasted)} icon={<Image size={11} />} gradient="from-orange-500 to-red-500" />
          <StatCard title="截图组" value={`${screenshotGroups.length}`} subtitle="组" icon={<Camera size={11} />} gradient="from-purple-500 to-pink-500" />
          <StatCard title="相似图片" value={`${totalPhotos}`} subtitle="张" icon={<Copy size={11} />} gradient="from-blue-500 to-indigo-500" />
        </div>
      )}

      {/* AI bar */}
      {groups.length > 0 && (
        <GlassCard className="!py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <span className="font-medium text-gray-700">🤖 AI 智能分析</span>
              <span className="ml-2 text-gray-400">
                {aiStats ? `已为 ${aiStats.total} 组给出建议` : "判断每组保留哪张、删哪些"}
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
              <AIAnalyzeButton onClick={analyzeWithAI} loading={aiLoading} hasResults={aiMap.size > 0} stats={aiStats ?? undefined} />
            </div>
          </div>
          {aiError && <div className="mt-2 text-[11px] text-orange-500">{aiError}</div>}
        </GlassCard>
      )}

      {/* Scanning */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描桌面、下载、图片目录...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty */}
      {!scanning && groups.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Image size={36} className="text-green-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">尚未扫描</p>
          <p className="text-xs text-gray-400 mt-1">点击「开始扫描」查找截图和相似图片</p>
        </GlassCard>
      )}

      {/* Groups */}
      {groups.map((group) => {
        const isExpanded = expandedId === group.group_id;
        const isScreenshot = group.group_type === "screenshot";
        const iconBg = isScreenshot ? "from-purple-400 to-pink-400" : "from-blue-400 to-indigo-400";
        const GroupIcon = isScreenshot ? Camera : Copy;
        const advice = aiMap.get(String(group.group_id));
        const aiDeleteSet = new Set(advice?.delete ?? []);
        const aiKeep = advice?.keep;

        return (
          <GlassCard key={group.group_id} className="!p-0 overflow-hidden">
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() => setExpandedId(isExpanded ? null : group.group_id)}
            >
              <div className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${iconBg} flex items-center justify-center text-white mr-3 shrink-0`}>
                <GroupIcon size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800 flex items-center gap-2 flex-wrap">
                  <span>{group.photos[0]?.name}</span>
                  <span className="text-[11px] text-gray-400 font-normal">{group.photos.length} 张</span>
                  {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} />}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${isScreenshot ? "bg-purple-50 text-purple-600" : "bg-blue-50 text-blue-600"}`}>
                    {isScreenshot ? "截图" : "相似尺寸"}
                  </span>
                  <span className="text-[11px] text-gray-400">共 {group.total_size_display}</span>
                </div>
              </div>
              <div className="text-[13px] font-bold text-orange-500 mr-3">{group.total_size_display}</div>
              {isExpanded ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
            </button>

            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {advice && (
                  <div className="px-4 pt-3 pb-1">
                    <AIAdviceBox reason={advice.reason} />
                  </div>
                )}
                {group.photos.map((photo, idx) => {
                  const isSelected = selectedPaths.has(photo.path);
                  const aiSaysDelete = aiDeleteSet.has(photo.path);
                  const aiSaysKeep = aiKeep === photo.path;
                  return (
                    <div key={idx} className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]">
                      {photo.is_keep ? (
                        <Shield size={14} className="text-green-500 mr-2 shrink-0" />
                      ) : (
                        <Trash2 size={14} className="text-gray-300 mr-2 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] text-gray-700 truncate">{photo.name}</div>
                        <div className="text-[11px] text-gray-400 truncate">{photo.short_path}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-gray-400">{photo.size_display}</span>
                        {aiSaysKeep && <span className="text-[10px] text-red-600 bg-red-50 px-2 py-0.5 rounded-full font-medium">AI: 保留</span>}
                        {aiSaysDelete && <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium">AI: 可删</span>}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectPath(photo.path);
                          }}
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            isSelected ? "bg-gradient-to-br from-red-400 to-orange-400" : "border-2 border-gray-200"
                          }`}
                        >
                          {isSelected && <Check size={12} className="text-white" strokeWidth={3} />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        );
      })}

      {selectedPaths.size > 0 && (
        <div className="sticky bottom-4 flex items-center justify-end gap-3 bg-white/80 backdrop-blur-md border border-gray-200 rounded-2xl px-4 py-3 shadow-lg">
          <span className="text-xs text-gray-500">
            已选 {selectedPaths.size} 张 · {formatSize(selectedSize)}
          </span>
          <button onClick={() => setSelectedPaths(new Set())} className="text-xs text-gray-400 hover:text-gray-600">
            取消全选
          </button>
          <GradientButton variant="red" onClick={cleanSelected} disabled={cleaning}>
            <div className="flex items-center gap-1.5">
              <Trash2 size={14} />
              {cleaning ? "删除中..." : `删除 ${formatSize(selectedSize)}`}
            </div>
          </GradientButton>
        </div>
      )}
    </div>
  );
}
