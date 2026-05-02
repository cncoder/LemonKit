import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge } from "../components/AIBadge";
import { AIAnalyzeButton } from "../components/AIAnalyzeButton";
import { AIAdvice, getAIAdvice } from "../lib/aiAdvice";
import { formatSize } from "../lib/format";
import {
  Globe, Shield, Check, AlertTriangle, Trash2, ChevronDown, ChevronUp, Cookie, Clock, Cog,
} from "lucide-react";

interface BrowserCategory {
  category_type: string;
  label: string;
  size_bytes: number;
  size_display: string;
  paths: string[];
  selected: boolean;
}

interface BrowserProfile {
  browser: string;
  icon: string;
  categories: BrowserCategory[];
  total_size: number;
  total_size_display: string;
}

const browserColors: Record<string, string> = {
  Safari: "from-blue-400 to-blue-500",
  Chrome: "from-green-400 to-yellow-400",
  Firefox: "from-orange-400 to-red-400",
  Arc: "from-violet-400 to-blue-400",
  Brave: "from-orange-400 to-orange-500",
  Edge: "from-blue-400 to-cyan-400",
};

const categoryIcons: Record<string, React.ReactNode> = {
  cache: <Cog size={14} />,
  cookies: <Cookie size={14} />,
  history: <Clock size={14} />,
  service_worker: <Globe size={14} />,
};

export function BrowserPrivacy() {
  const [browsers, setBrowsers] = useState<BrowserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [cleanedBytes, setCleanedBytes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [aiStats, setAiStats] = useState<{ total: number; fromCache: number; fromAI: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  async function analyzeWithAI() {
    if (browsers.length === 0) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const items: Array<Record<string, unknown>> = [];
      for (const b of browsers) {
        for (const c of b.categories) {
          items.push({
            key: `${b.browser}:${c.category_type}`,
            browser: b.browser,
            category: c.category_type,
            label: c.label,
            size_bytes: c.size_bytes,
          });
        }
      }
      const resp = await getAIAdvice("browser_privacy", items);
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

  const totalSize = browsers.reduce((s, b) => s + b.total_size, 0);
  const selectedPaths = browsers.flatMap((b) =>
    b.categories.filter((c) => c.selected).flatMap((c) => c.paths),
  );
  const selectedSize = browsers.reduce(
    (s, b) => s + b.categories.filter((c) => c.selected).reduce((ss, c) => ss + c.size_bytes, 0),
    0,
  );

  useEffect(() => {
    scanBrowsers();
  }, []);

  async function scanBrowsers() {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<BrowserProfile[]>("scan_browsers");
      setBrowsers(result);
    } catch (e: any) {
      setError(String(e));
    }
    setLoading(false);
  }

  function toggleCategory(browserIdx: number, catIdx: number) {
    setBrowsers((prev) =>
      prev.map((b, bi) =>
        bi === browserIdx
          ? {
              ...b,
              categories: b.categories.map((c, ci) =>
                ci === catIdx ? { ...c, selected: !c.selected } : c,
              ),
            }
          : b,
      ),
    );
  }

  async function clean() {
    if (selectedPaths.length === 0) return;
    setCleaning(true);
    setError(null);
    setCleanedBytes(null);
    try {
      const freed = await invoke<number>("clean_browser_data", { paths: selectedPaths });
      setCleanedBytes(freed);
      await scanBrowsers();
    } catch (e: any) {
      setError(String(e));
    }
    setCleaning(false);
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">浏览器隐私</h1>
          <p className="text-sm text-gray-400">清理浏览器缓存、Cookie 和历史记录</p>
        </div>
        <GradientButton onClick={scanBrowsers} disabled={loading} variant="blue">
          <div className="flex items-center gap-1.5">
            <Shield size={14} />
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

      {/* Cleaned result */}
      {cleanedBytes !== null && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">
            清理完成！释放了 {formatSize(cleanedBytes)}
          </span>
        </div>
      )}

      {/* Stats */}
      {browsers.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="浏览器数据"
            value={formatSize(totalSize)}
            icon={<Globe size={11} />}
            gradient="from-blue-500 to-cyan-500"
          />
          <StatCard
            title="已安装浏览器"
            value={`${browsers.length}`}
            subtitle="个"
            icon={<Globe size={11} />}
            gradient="from-purple-500 to-pink-500"
          />
          <StatCard
            title="已选清理"
            value={formatSize(selectedSize)}
            icon={<Trash2 size={11} />}
            gradient="from-orange-500 to-red-500"
          />
        </div>
      )}

      {/* AI bar */}
      {browsers.length > 0 && (
        <GlassCard className="!py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12px] text-gray-500">
              <span className="font-medium text-gray-700">🤖 AI 智能分析</span>
              <span className="ml-2 text-gray-400">
                {aiStats ? `已为 ${aiStats.total} 项给出建议` : "判断每类数据清理风险"}
              </span>
            </div>
            <AIAnalyzeButton onClick={analyzeWithAI} loading={aiLoading} hasResults={aiMap.size > 0} stats={aiStats ?? undefined} />
          </div>
          {aiError && <div className="mt-2 text-[11px] text-orange-500">{aiError}</div>}
        </GlassCard>
      )}

      {/* Loading */}
      {loading && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描浏览器数据...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {!loading && browsers.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Globe size={36} className="text-blue-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">未发现可清理的浏览器数据</p>
        </GlassCard>
      )}

      {/* Browser list */}
      {browsers.map((browser, bIdx) => {
        const isExpanded = expanded === browser.browser;
        const colors = browserColors[browser.browser] || "from-gray-400 to-gray-500";
        return (
          <GlassCard key={browser.browser} className="!p-0 overflow-hidden">
            {/* Browser header */}
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() => setExpanded(isExpanded ? null : browser.browser)}
            >
              <div
                className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${colors} flex items-center justify-center text-white mr-3 shrink-0`}
              >
                <Globe size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800">
                  {browser.browser}
                </div>
                <div className="text-[11px] text-gray-400">
                  {browser.categories.length} 个清理项
                </div>
              </div>
              <div className="text-[13px] font-bold text-blue-500 mr-3">
                {browser.total_size_display}
              </div>
              {isExpanded ? (
                <ChevronUp size={16} className="text-gray-400" />
              ) : (
                <ChevronDown size={16} className="text-gray-400" />
              )}
            </button>

            {/* Expanded categories */}
            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {browser.categories.map((cat, cIdx) => {
                  const advice = aiMap.get(`${browser.browser}:${cat.category_type}`);
                  return (
                  <div
                    key={cat.category_type}
                    className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]"
                  >
                    <span className="text-gray-400 mr-2">
                      {categoryIcons[cat.category_type] || <Cog size={14} />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] text-gray-700 flex items-center gap-2 flex-wrap">
                        <span>{cat.label}</span>
                        {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} compact />}
                      </div>
                      {advice ? (
                        <div className="text-[10px] text-purple-400 truncate">{advice.reason}</div>
                      ) : cat.category_type === "cookies" ? (
                        <div className="text-[10px] text-orange-400">清理后需重新登录网站</div>
                      ) : null}
                    </div>
                    <div className="text-[12px] text-gray-500 mr-3">{cat.size_display}</div>
                    <button
                      onClick={() => toggleCategory(bIdx, cIdx)}
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                        cat.selected
                          ? "bg-gradient-to-br from-blue-400 to-blue-500"
                          : "border-2 border-gray-200"
                      }`}
                    >
                      {cat.selected && <Check size={12} className="text-white" strokeWidth={3} />}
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
      {browsers.length > 0 && (
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-gray-400">
            已选 {selectedPaths.length} 项 · {formatSize(selectedSize)}
          </span>
          <GradientButton
            onClick={clean}
            disabled={cleaning || selectedPaths.length === 0}
            variant="red"
          >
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
