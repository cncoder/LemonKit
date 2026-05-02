import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge, AIAdviceBox } from "../components/AIBadge";
import { AIAnalyzeButton } from "../components/AIAnalyzeButton";
import { AIAdvice, getAIAdvice } from "../lib/aiAdvice";
import { formatSize } from "../lib/format";
import {
  Search, Package, Check, AlertTriangle, Trash2, ChevronDown, ChevronUp, FolderOpen,
} from "lucide-react";

interface AppRemnant {
  path: string;
  name: string;
  size_bytes: number;
  size_display: string;
  remnant_type: string;
}

interface InstalledApp {
  name: string;
  bundle_id: string;
  path: string;
  app_size: number;
  app_size_display: string;
  remnants: AppRemnant[];
  remnant_size: number;
  total_size: number;
  total_size_display: string;
}

export function AppUninstall() {
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [uninstalling, setUninstalling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ total: number; fromCache: number; fromAI: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  async function analyzeWithAI() {
    if (apps.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const items = apps.map((a) => ({
        key: a.bundle_id,
        name: a.name,
        bundle_id: a.bundle_id,
        app_size: a.app_size,
        remnant_size: a.remnant_size,
        remnant_count: a.remnants.length,
      }));
      const resp = await getAIAdvice("app_uninstall", items);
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

  const filteredApps = apps.filter(
    (a) =>
      a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.bundle_id.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const totalSize = apps.reduce((s, a) => s + a.total_size, 0);
  const totalRemnants = apps.reduce((s, a) => s + a.remnant_size, 0);

  async function scan() {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<InstalledApp[]>("scan_installed_apps");
      setApps(result);
    } catch (e: any) {
      setError(String(e));
    }
    setLoading(false);
  }

  async function uninstall(app: InstalledApp) {
    if (!confirm(`确定要卸载 ${app.name} 吗？\n\n将移动到 trashllm 回收目录（可恢复）。`)) return;
    setUninstalling(app.bundle_id);
    setError(null);
    setResult(null);
    try {
      const msg = await invoke<string>("uninstall_app", {
        appPath: app.path,
        remnantPaths: app.remnants.map((r) => r.path),
      });
      setResult(msg);
      setApps((prev) => prev.filter((a) => a.bundle_id !== app.bundle_id));
    } catch (e: any) {
      setError(String(e));
    }
    setUninstalling(null);
  }

  useEffect(() => {
    scan();
  }, []);

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">应用卸载</h1>
          <p className="text-sm text-gray-400">完整卸载应用及其残留文件</p>
        </div>
        <GradientButton onClick={scan} disabled={loading} variant="orange">
          <div className="flex items-center gap-1.5">
            <Search size={14} />
            {loading ? "扫描中..." : "重新扫描"}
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

      {/* Result */}
      {result && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">{result}</span>
        </div>
      )}

      {/* Stats */}
      {apps.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="已安装应用"
            value={`${apps.length}`}
            subtitle="个"
            icon={<Package size={11} />}
            gradient="from-orange-500 to-yellow-500"
          />
          <StatCard
            title="总占用"
            value={formatSize(totalSize)}
            icon={<Package size={11} />}
            gradient="from-blue-500 to-indigo-500"
          />
          <StatCard
            title="残留数据"
            value={formatSize(totalRemnants)}
            icon={<Trash2 size={11} />}
            gradient="from-red-500 to-orange-500"
          />
        </div>
      )}

      {/* AI bar */}
      {apps.length > 0 && (
        <GlassCard className="!py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <span className="font-medium text-gray-700">🤖 AI 智能分析</span>
              <span className="ml-2 text-gray-400">
                {aiStats ? `已为 ${aiStats.total} 个应用给出建议` : "判断哪些应用适合卸载"}
              </span>
            </div>
            <AIAnalyzeButton onClick={analyzeWithAI} loading={aiLoading} hasResults={aiMap.size > 0} stats={aiStats ?? undefined} />
          </div>
          {aiError && <div className="mt-2 text-[11px] text-orange-500">{aiError}</div>}
        </GlassCard>
      )}

      {/* Search */}
      {apps.length > 0 && (
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="搜索应用名称..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white/60 backdrop-blur-sm border border-gray-200 rounded-xl text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-200"
          />
        </div>
      )}

      {/* Loading */}
      {loading && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-orange-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描已安装应用（可能需要一些时间）...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {!loading && apps.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Package size={36} className="text-orange-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">点击「重新扫描」获取应用列表</p>
        </GlassCard>
      )}

      {/* App list */}
      {filteredApps.map((app) => {
        const isExpanded = expanded === app.bundle_id;
        const hasRemnants = app.remnants.length > 0;
        const advice = aiMap.get(app.bundle_id);
        return (
          <GlassCard key={app.bundle_id} className="!p-0 overflow-hidden">
            {/* App header */}
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() => setExpanded(isExpanded ? null : app.bundle_id)}
            >
              <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-orange-400 to-yellow-400 flex items-center justify-center text-white mr-3 shrink-0">
                <Package size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800 flex items-center gap-2 flex-wrap">
                  <span>{app.name}</span>
                  {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} />}
                </div>
                <div className="text-[11px] text-gray-400">{app.bundle_id}</div>
              </div>
              <div className="text-right mr-3 shrink-0">
                <div className="text-[13px] font-bold text-gray-700">
                  {app.total_size_display}
                </div>
                {hasRemnants && (
                  <div className="text-[10px] text-orange-500">
                    残留 {formatSize(app.remnant_size)}
                  </div>
                )}
              </div>
              {isExpanded ? (
                <ChevronUp size={16} className="text-gray-400" />
              ) : (
                <ChevronDown size={16} className="text-gray-400" />
              )}
            </button>

            {/* Expanded details */}
            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {advice && (
                  <div className="px-4 pt-3 pb-1">
                    <AIAdviceBox reason={advice.reason} />
                  </div>
                )}
                {/* App itself */}
                <div className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] hover:bg-black/[0.01]">
                  <Package size={14} className="text-gray-400 mr-2" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] text-gray-700">应用本体</div>
                    <div className="text-[11px] text-gray-400 truncate">{app.path}</div>
                  </div>
                  <div className="text-[12px] text-gray-500">{app.app_size_display}</div>
                </div>

                {/* Remnants */}
                {app.remnants.map((rem) => (
                  <div
                    key={rem.path}
                    className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]"
                  >
                    <FolderOpen size={14} className="text-orange-400 mr-2" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] text-gray-700">{rem.name}</div>
                      <div className="text-[11px] text-gray-400">{rem.remnant_type}</div>
                    </div>
                    <div className="text-[12px] text-gray-500">{rem.size_display}</div>
                  </div>
                ))}

                {/* Uninstall button */}
                <div className="px-4 py-3 flex justify-end border-t border-black/[0.03]">
                  <GradientButton
                    onClick={() => uninstall(app)}
                    disabled={uninstalling === app.bundle_id}
                    variant="red"
                    size="sm"
                  >
                    <div className="flex items-center gap-1.5">
                      <Trash2 size={12} />
                      {uninstalling === app.bundle_id ? "卸载中..." : "完全卸载"}
                    </div>
                  </GradientButton>
                </div>
              </div>
            )}
          </GlassCard>
        );
      })}
    </div>
  );
}
