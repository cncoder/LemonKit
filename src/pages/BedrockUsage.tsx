import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, DollarSign, TrendingUp, Layers } from "lucide-react";

interface DailyCost { date: string; cost_usd: number; }
interface ModelUsage { model_id: string; calls: number; input_tokens: number; output_tokens: number; cost_usd: number; }
interface LocalCall { timestamp: string; model_id: string; advice_type: string; duration_ms: number; }
interface Usage {
  available: boolean;
  error: string | null;
  month_to_date_usd: number;
  last_7_days: DailyCost[];
  by_model: ModelUsage[];
  recent_local_calls: LocalCall[];
}

export function BedrockUsagePage() {
  const [data, setData] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await invoke<Usage>("scan_bedrock_usage")); } catch (e) { console.error(e); }
    setLoading(false);
  }, []);
  useEffect(() => { run(); }, [run]);

  const maxCost = Math.max(...(data?.last_7_days.map((d) => d.cost_usd) || [0]));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><DollarSign size={20} /> Bedrock 用量</h1>
          <p className="text-sm text-gray-500">AWS Cost Explorer 近 7 天 Bedrock 费用（有 24h 延迟）</p>
        </div>
        <GradientButton onClick={run} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {data && !data.available && (
        <GlassCard>
          <div className="text-sm text-amber-600 py-4">{data.error}</div>
        </GlassCard>
      )}

      {data && data.available && (
        <>
          <GlassCard>
            <div className="text-sm text-gray-500">本月至今</div>
            <div className="text-3xl font-bold">${data.month_to_date_usd.toFixed(2)}</div>
          </GlassCard>

          {data.by_model && data.by_model.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
                <Layers size={14} /> 本月按模型分组
              </h2>
              <GlassCard>
                <div className="space-y-2">
                  {(() => {
                    const totalByModel = data.by_model.reduce((s, m) => s + m.cost_usd, 0);
                    return data.by_model.map((m) => (
                      <div key={m.model_id} className="flex items-center gap-2">
                        <div className="w-24 text-xs font-medium text-gray-700 shrink-0" title={m.model_id}>
                          {m.model_id}
                        </div>
                        <div className="flex-1 bg-black/5 rounded h-5 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-purple-400 to-pink-500"
                            style={{ width: totalByModel > 0 ? `${(m.cost_usd / totalByModel) * 100}%` : "0%" }}
                          />
                        </div>
                        <div className="w-24 text-xs font-mono text-right">
                          ${m.cost_usd.toFixed(2)}
                        </div>
                        <div className="w-12 text-[11px] text-gray-400 text-right shrink-0">
                          {totalByModel > 0 ? `${((m.cost_usd / totalByModel) * 100).toFixed(0)}%` : "0%"}
                        </div>
                      </div>
                    ));
                  })()}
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
