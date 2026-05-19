import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Clock } from "lucide-react";

interface CronJob {
  source: string;
  schedule: string;
  command: string;
  label: string | null;
  plist_path: string | null;
  next_run: string | null;
}

export function CronManager() {
  const [jobs, setJobs] = useState<CronJob[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setJobs(await invoke<CronJob[]>("scan_cron_jobs")); } catch (e) { toastError("定时任务加载失败", e); }
    setLoading(false);
  }, []);
  useEffect(() => { run(); }, [run]);

  const grouped: Record<string, CronJob[]> = {};
  jobs.forEach((j) => { (grouped[j.source] ||= []).push(j); });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Clock size={20} /> 定时任务</h1>
          <p className="text-sm text-gray-500">crontab + launchd 周期任务（共 {jobs.length} 个）</p>
        </div>
        <GradientButton onClick={run} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {Object.entries(grouped).map(([source, items]) => (
        <section key={source}>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            {source}（{items.length}）
          </h2>
          <div className="space-y-2">
            {items.map((j, i) => (
              <GlassCard key={`${source}-${i}`}>
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    {j.label && <div className="font-semibold text-sm">{j.label}</div>}
                    <div className="text-xs text-gray-500 font-mono">{j.schedule}</div>
                    <details className="text-xs text-gray-600 font-mono mt-0.5 group">
                      <summary
                        className="truncate cursor-pointer hover:text-gray-800 list-none [&::-webkit-details-marker]:hidden"
                        title="点击展开完整命令"
                      >
                        {j.command}
                      </summary>
                      <div className="mt-1.5 p-2 bg-gray-50 rounded text-[11px] break-all whitespace-pre-wrap text-gray-700 border border-gray-100">
                        {j.command}
                      </div>
                    </details>
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
