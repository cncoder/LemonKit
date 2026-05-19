import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, CheckCircle2, XCircle, AlertCircle, HelpCircle } from "lucide-react";

interface HealthCheck {
  name: string;
  endpoint: string;
  category: string;
  status: "healthy" | "degraded" | "down" | "unknown";
  message: string;
  latency_ms: number | null;
  http_status: number | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  "smart-home": "智能家居",
  "llm": "大模型 / LLM",
  "iot": "IoT / 机器人",
  "infra": "基础设施",
  "weather": "数据源",
};

// R413: 相对时间 + 颜色按 stale 程度
function formatRelative(d: Date, now: number): { text: string; tone: "fresh" | "stale" | "rotten" } {
  const elapsed = Math.max(0, now - d.getTime());
  const sec = Math.floor(elapsed / 1000);
  if (sec < 5) return { text: "刚刚", tone: "fresh" };
  if (sec < 60) return { text: `${sec}s 前`, tone: "fresh" };
  const min = Math.floor(sec / 60);
  if (min < 5) return { text: `${min} 分钟前`, tone: "fresh" };
  if (min < 30) return { text: `${min} 分钟前`, tone: "stale" };
  if (min < 60) return { text: `${min} 分钟前`, tone: "rotten" };
  const h = Math.floor(min / 60);
  if (h < 24) return { text: `${h} 小时前`, tone: "rotten" };
  const d2 = Math.floor(h / 24);
  return { text: `${d2} 天前`, tone: "rotten" };
}

export function HealthCheckPage() {
  const [checks, setChecks] = useState<HealthCheck[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [lastScan, setLastScan] = useState<Date | null>(null);
  // R413: tick 每 10s 让相对时间动起来
  const [now, setNow] = useState(Date.now());

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<HealthCheck[]>("run_health_checks");
      setChecks(result);
      setLastScan(new Date());
    } catch (e) {
      toastError("服务健康检查失败", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    run();
  }, [run]);

  // R413: tick 每 10s 让相对时间显示新鲜度颜色
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // R413: 标签页切回前台 → 超 5min 自动刷新 (用户切走又切回看新数据)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && lastScan) {
        const elapsedMin = (Date.now() - lastScan.getTime()) / 60_000;
        if (elapsedMin >= 5) run();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [lastScan, run]);

  const grouped: Record<string, HealthCheck[]> = {};
  checks.forEach((c) => {
    if (!grouped[c.category]) grouped[c.category] = [];
    grouped[c.category].push(c);
  });

  const healthy = checks.filter((c) => c.status === "healthy").length;
  const total = checks.length;

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">服务健康</h1>
          <p className="text-sm text-gray-500">
            主动探测关键服务的业务端点
            {lastScan && (() => {
              const r = formatRelative(lastScan, now);
              const cls = r.tone === "fresh"
                ? "text-emerald-600"
                : r.tone === "stale"
                  ? "text-amber-600 font-medium"
                  : "text-red-500 font-semibold";
              return (
                <>
                  {" · 最近检查 "}
                  <span className={cls} title={lastScan.toLocaleTimeString()}>
                    {r.text}
                  </span>
                  {r.tone === "rotten" && (
                    <span className="ml-1 text-[11px] text-red-500">(已过期, 点刷新)</span>
                  )}
                </>
              );
            })()}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-sm">
            <span className="text-emerald-600 font-semibold">{healthy}</span>
            <span className="text-gray-400"> / {total} 健康</span>
          </div>
          <GradientButton onClick={run} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {loading ? "检查中..." : "重新检查"}
          </GradientButton>
        </div>
      </div>

      {Object.entries(grouped).map(([category, items]) => (
        <section key={category}>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            {CATEGORY_LABELS[category] || category}（{items.length}）
          </h2>
          <div className="space-y-2">
            {items.map((c) => (
              <CheckCard key={c.name} check={c} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CheckCard({ check }: { check: HealthCheck }) {
  const Icon =
    check.status === "healthy" ? CheckCircle2 :
    check.status === "degraded" ? AlertCircle :
    check.status === "down" ? XCircle : HelpCircle;

  const color =
    check.status === "healthy" ? "text-emerald-500" :
    check.status === "degraded" ? "text-amber-500" :
    check.status === "down" ? "text-red-500" : "text-gray-400";

  const bgColor =
    check.status === "healthy" ? "bg-emerald-50" :
    check.status === "degraded" ? "bg-amber-50" :
    check.status === "down" ? "bg-red-50" : "bg-gray-50";

  const isHttp = check.endpoint.startsWith("http");

  return (
    <GlassCard className={bgColor}>
      <div className="flex items-start gap-3">
        <Icon size={20} className={`${color} shrink-0 mt-0.5`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{check.name}</span>
            {check.latency_ms !== null && (
              <span className="text-xs text-gray-500 font-mono">{check.latency_ms}ms</span>
            )}
          </div>
          <div className="text-xs text-gray-600 mt-0.5">{check.message}</div>
          <div className="text-[11px] text-gray-400 font-mono mt-1 truncate">
            {check.endpoint}
          </div>
        </div>
        {isHttp && check.status === "healthy" && (
          <button
            onClick={() => openUrl(check.endpoint)}
            className="text-xs px-2 py-1 rounded bg-black/5 hover:bg-black/10 shrink-0"
          >
            打开
          </button>
        )}
      </div>
    </GlassCard>
  );
}
