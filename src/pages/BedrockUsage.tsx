import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { useToastError } from "../components/Toast";
import { RefreshCw, DollarSign, TrendingUp, Layers } from "lucide-react";

interface DailyCost { date: string; cost_usd: number; }
interface CostBreakdown { usage_kind: string; cost_usd: number; }
interface ModelUsage { model_id: string; cost_usd: number; cost_breakdown: CostBreakdown[]; }

const KIND_LABELS: Record<string, string> = {
  "cache-read": "Cache 读",
  "cache-write": "Cache 写 (5min)",
  "cache-write-extended": "Cache 写 (扩展 TTL)",
  "output": "输出",
  "input": "输入",
};
const KIND_COLORS: Record<string, string> = {
  "cache-read": "bg-emerald-400",
  "cache-write": "bg-amber-400",
  "cache-write-extended": "bg-orange-500",
  "output": "bg-pink-500",
  "input": "bg-blue-400",
};
// R412: other:<原始 key> 透传, 显示前缀 "其它" + 原始 key 后缀
function kindLabel(kind: string): string {
  if (KIND_LABELS[kind]) return KIND_LABELS[kind];
  if (kind.startsWith("other:")) return `其它 (${kind.slice(6)})`;
  return kind;
}
function kindColor(kind: string): string {
  return KIND_COLORS[kind] ?? "bg-gray-300";
}
interface LocalCall { timestamp: string; model_id: string; advice_type: string; duration_ms: number; }
interface Usage {
  available: boolean;
  error: string | null;
  month_to_date_usd: number;
  last_month_usd: number;
  projected_month_end_usd: number;
  last_7_days: DailyCost[];
  by_model: ModelUsage[];
  recent_local_calls: LocalCall[];
}

export function BedrockUsagePage() {
  const [data, setData] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(false);
  const toastError = useToastError();
  const run = useCallback(async (force = false) => {
    setLoading(true);
    try {
      // R415: 用户点 "刷新" 强制 refetch, 首次渲染走 cache
      const cmd = force ? "scan_bedrock_usage_force" : "scan_bedrock_usage";
      setData(await invoke<Usage>(cmd));
    } catch (e) {
      // R418: 替换 silent console.error → toast 用户能看到
      toastError("Bedrock 用量加载失败", e);
    }
    setLoading(false);
  }, [toastError]);
  useEffect(() => { run(false); }, [run]);

  // R415: 月初 <3 天用 elapsed=1 推算误差极大, 显示"数据不足"
  const dayOfMonth = new Date().getDate();
  const projectionLowConfidence = dayOfMonth < 3;

  const maxCost = Math.max(...(data?.last_7_days.map((d) => d.cost_usd) || [0]));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><DollarSign size={20} /> Bedrock 用量</h1>
          <p className="text-sm text-gray-500">AWS Cost Explorer 近 7 天 Bedrock 费用（有 24h 延迟）</p>
        </div>
        <GradientButton onClick={() => run(true)} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {data && !data.available && (
        <GlassCard>
          <div className="text-sm text-amber-600 py-4">{data.error}</div>
        </GlassCard>
      )}

      {/* R415: loading skeleton — 首次加载 + 强制刷新都显示 */}
      {!data && loading && (
        <>
          <div className="grid grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <GlassCard key={i}>
                <div className="h-4 bg-gray-200 rounded animate-pulse w-20 mb-2" />
                <div className="h-8 bg-gray-200 rounded animate-pulse w-32" />
                <div className="h-3 bg-gray-100 rounded animate-pulse w-24 mt-2" />
              </GlassCard>
            ))}
          </div>
          <GlassCard>
            <div className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-2">
                  <div className="h-4 bg-gray-200 rounded animate-pulse w-24" />
                  <div className="flex-1 h-5 bg-gray-100 rounded animate-pulse" />
                  <div className="h-4 bg-gray-200 rounded animate-pulse w-16" />
                </div>
              ))}
            </div>
          </GlassCard>
        </>
      )}

      {data && data.available && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <GlassCard>
              <div className="text-sm text-gray-500">本月至今</div>
              <div className="text-3xl font-bold">${data.month_to_date_usd.toFixed(2)}</div>
              {data.last_month_usd > 0 && (() => {
                const delta = data.month_to_date_usd - data.last_month_usd;
                const pct = (delta / data.last_month_usd) * 100;
                const tone = pct > 50 ? "text-red-500" : pct > 0 ? "text-amber-500" : "text-emerald-500";
                const arrow = pct > 0 ? "↑" : pct < 0 ? "↓" : "→";
                return (
                  <div className={`text-[11px] font-medium mt-1 ${tone}`}>
                    {arrow} {Math.abs(pct).toFixed(0)}% vs 上月
                  </div>
                );
              })()}
            </GlassCard>
            <GlassCard>
              <div className="text-sm text-gray-500">月底预计</div>
              {projectionLowConfidence ? (
                <>
                  <div className="text-3xl font-bold text-gray-400">—</div>
                  <div className="text-[11px] text-gray-400 mt-1">数据不足 (月初 &lt;3 天)</div>
                </>
              ) : (
                <>
                  <div className="text-3xl font-bold text-amber-600">
                    ${data.projected_month_end_usd.toFixed(0)}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-1">按当前 daily 平均推算</div>
                </>
              )}
            </GlassCard>
            <GlassCard>
              <div className="text-sm text-gray-500">上月共计</div>
              <div className="text-3xl font-bold text-gray-700">
                ${data.last_month_usd.toFixed(2)}
              </div>
              <div className="text-[11px] text-gray-400 mt-1">完整自然月</div>
            </GlassCard>
          </div>

          {data.by_model && data.by_model.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
                <Layers size={14} /> 本月按模型分组
              </h2>
              <GlassCard>
                <div className="space-y-3">
                  {(() => {
                    const totalByModel = data.by_model.reduce((s, m) => s + m.cost_usd, 0);
                    return data.by_model.map((m) => (
                      <details key={m.model_id} className="group">
                        <summary className="flex items-center gap-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                          <div className="w-24 text-xs font-medium text-gray-700 shrink-0" title={m.model_id}>
                            {m.model_id}
                          </div>
                          <div className="flex-1 bg-black/5 rounded h-5 overflow-hidden flex">
                            {m.cost_breakdown.map((b) => {
                              const widthPct = m.cost_usd > 0 ? (b.cost_usd / m.cost_usd) * (totalByModel > 0 ? (m.cost_usd / totalByModel) : 0) * 100 : 0;
                              return (
                                <div
                                  key={b.usage_kind}
                                  className={`h-full ${kindColor(b.usage_kind)}`}
                                  style={{ width: `${widthPct}%` }}
                                  title={`${kindLabel(b.usage_kind)}: $${b.cost_usd.toFixed(2)}`}
                                />
                              );
                            })}
                          </div>
                          <div className="w-24 text-xs font-mono text-right">${m.cost_usd.toFixed(2)}</div>
                          <div className="w-12 text-[11px] text-gray-400 text-right shrink-0">
                            {totalByModel > 0 ? `${((m.cost_usd / totalByModel) * 100).toFixed(0)}%` : "0%"}
                          </div>
                        </summary>
                        <div className="ml-26 mt-2 space-y-1 pl-2 border-l-2 border-gray-100">
                          {m.cost_breakdown.map((b) => (
                            <div key={b.usage_kind} className="flex items-center gap-2 text-[11px]">
                              <div className={`w-2 h-2 rounded-sm ${kindColor(b.usage_kind)}`} />
                              <div className="w-28 text-gray-600 truncate" title={b.usage_kind}>{kindLabel(b.usage_kind)}</div>
                              <div className="flex-1 text-right text-gray-500 font-mono">${b.cost_usd.toFixed(2)}</div>
                              <div className="w-10 text-right text-gray-400">
                                {m.cost_usd > 0 ? `${((b.cost_usd / m.cost_usd) * 100).toFixed(0)}%` : "0%"}
                              </div>
                            </div>
                          ))}
                        </div>
                      </details>
                    ));
                  })()}
                </div>
                {/* 颜色图例 */}
                <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-gray-400">
                  {Object.entries(KIND_LABELS).map(([k, label]) => (
                    <div key={k} className="flex items-center gap-1">
                      <div className={`w-2 h-2 rounded-sm ${KIND_COLORS[k]}`} />
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </GlassCard>
            </section>
          )}

          <section>
            <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
              <TrendingUp size={14} /> 近 7 天
            </h2>
            <GlassCard>
              <div className="space-y-2">
                {data.last_7_days.map((d) => (
                  <div key={d.date} className="flex items-center gap-2">
                    <div className="w-20 text-xs text-gray-500 font-mono">{d.date}</div>
                    <div className="flex-1 bg-black/5 rounded h-5 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 to-orange-500"
                        style={{ width: maxCost > 0 ? `${(d.cost_usd / maxCost) * 100}%` : "0%" }}
                      />
                    </div>
                    <div className="w-20 text-xs font-mono text-right">${d.cost_usd.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            </GlassCard>
          </section>
        </>
      )}

      {data && data.recent_local_calls.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">最近本地调用</h2>
          <div className="space-y-1">
            {data.recent_local_calls.slice().reverse().map((c, i) => (
              <GlassCard key={i} className="py-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-gray-500 font-mono">{c.timestamp}</span>
                  <span className="font-mono">{c.model_id}</span>
                  <span className="text-gray-400">· {c.advice_type}</span>
                  <span className="ml-auto text-gray-500">{c.duration_ms}ms</span>
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
