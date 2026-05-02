import { Sparkles, RefreshCw } from "lucide-react";

interface Props {
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  hasResults?: boolean;
  stats?: { total: number; fromCache: number; fromAI: number };
}

export function AIAnalyzeButton({ onClick, loading, disabled, hasResults, stats }: Props) {
  return (
    <div className="flex items-center gap-3">
      {stats && (
        <div className="text-[11px] text-gray-400">
          AI 分析 {stats.total} 项
          {stats.fromCache > 0 && <span className="text-gray-300"> · 缓存 {stats.fromCache}</span>}
          {stats.fromAI > 0 && <span className="text-purple-500"> · 新分析 {stats.fromAI}</span>}
        </div>
      )}
      <button
        onClick={onClick}
        disabled={loading || disabled}
        className={`group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold
          bg-gradient-to-r from-purple-500 via-pink-500 to-orange-400 text-white shadow-md shadow-purple-400/30
          hover:scale-[1.02] active:scale-[0.98] transition-all
          disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100`}
        title="调用 Claude Opus 4.7 分析扫描结果，给出清理建议"
      >
        {loading ? (
          <RefreshCw size={12} className="animate-spin" />
        ) : (
          <Sparkles size={12} />
        )}
        <span>{loading ? "AI 分析中..." : hasResults ? "重新分析" : "AI 智能分析"}</span>
      </button>
    </div>
  );
}
