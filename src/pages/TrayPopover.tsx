import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Activity, HardDrive, Cpu, Server, AlertCircle, CheckCircle2, Zap } from "lucide-react";

interface IdleStatus {
  is_idle: boolean;
  idle_seconds: number;
  cpu_percent: number;
  rogue_processes: string[];
  on_ac_power: boolean;
  reason: string;
}
interface ScanState {
  last_light_scan_at: number;
  last_deep_scan_at: number;
  cleanable_bytes: number;
  disk_free_bytes: number;
  disk_total_bytes: number;
  unhealthy_services: string[];
}
interface HealthCheck {
  name: string;
  status: string;
  message: string;
}

function formatBytes(b: number): string {
  if (b >= 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(1)} MB`;
  if (b >= 1e3) return `${(b / 1e3).toFixed(1)} KB`;
  return `${b} B`;
}

function timeAgo(ts: number): string {
  if (ts === 0) return "从未";
  const secs = Math.floor(Date.now() / 1000) - ts;
  if (secs < 60) return `${secs}s 前`;
  if (secs < 3600) return `${Math.floor(secs / 60)}min 前`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h 前`;
  return `${Math.floor(secs / 86400)}d 前`;
}

export function TrayPopover() {
  const [idle, setIdle] = useState<IdleStatus | null>(null);
  const [state, setState] = useState<ScanState | null>(null);
  const [healthCount, setHealthCount] = useState<{ total: number; healthy: number }>({ total: 0, healthy: 0 });
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const [i, s, h] = await Promise.all([
        invoke<IdleStatus>("check_idle_status"),
        invoke<ScanState>("get_scan_state"),
        invoke<HealthCheck[]>("run_health_checks"),
      ]);
      setIdle(i);
      setState(s);
      setHealthCount({ total: h.length, healthy: h.filter((x) => x.status === "healthy").length });
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []);

  const diskPercent = state && state.disk_total_bytes > 0
    ? (state.disk_free_bytes / state.disk_total_bytes) * 100
    : 0;

  return (
    <div className="h-screen bg-gradient-to-br from-white/95 to-gray-50/95 backdrop-blur-xl p-4 text-sm overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-yellow-400 to-lime-500 flex items-center justify-center text-sm">
            🍋
          </div>
          <span className="font-bold bg-gradient-to-r from-yellow-500 to-lime-500 bg-clip-text text-transparent">
            LemonKit
          </span>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className="text-xs text-gray-500 hover:text-gray-700 px-2 py-0.5 rounded hover:bg-black/5"
        >
          刷新
        </button>
      </div>

      {/* 空闲状态 */}
      {idle && (
        <div className="glass-card p-2.5 mb-2">
          <div className="flex items-center gap-2">
            {idle.is_idle ? (
              <CheckCircle2 size={14} className="text-emerald-500" />
            ) : (
              <Zap size={14} className="text-amber-500" />
            )}
            <span className="text-xs font-semibold">
              {idle.is_idle ? "系统空闲" : "系统繁忙"}
            </span>
            <span className="ml-auto text-[10px] text-gray-400">
              CPU {idle.cpu_percent.toFixed(0)}%
            </span>
          </div>
          <div className="text-[11px] text-gray-500 mt-1 truncate">{idle.reason}</div>
        </div>
      )}

      {/* 磁盘 */}
      {state && state.disk_total_bytes > 0 && (
        <div className="glass-card p-2.5 mb-2">
          <div className="flex items-center gap-2">
            <HardDrive size={14} className={diskPercent < 10 ? "text-red-500" : "text-gray-500"} />
            <span className="text-xs font-semibold">磁盘</span>
            <span className="ml-auto text-xs font-mono">
              {formatBytes(state.disk_free_bytes)} / {formatBytes(state.disk_total_bytes)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 bg-black/5 rounded overflow-hidden">
            <div
              className={`h-full ${diskPercent < 10 ? "bg-red-500" : diskPercent < 20 ? "bg-amber-500" : "bg-emerald-500"}`}
              style={{ width: `${100 - diskPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* 服务健康 */}
      <div className="glass-card p-2.5 mb-2">
        <div className="flex items-center gap-2">
          <Activity size={14} className={healthCount.healthy < healthCount.total ? "text-amber-500" : "text-emerald-500"} />
          <span className="text-xs font-semibold">服务健康</span>
          <span className="ml-auto text-xs">
            <span className="text-emerald-600">{healthCount.healthy}</span>
            <span className="text-gray-400"> / {healthCount.total}</span>
          </span>
        </div>
      </div>

      {/* 可清理 */}
      {state && state.cleanable_bytes > 0 && (
        <div className="glass-card p-2.5 mb-2 bg-amber-50/50">
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="text-amber-500" />
            <span className="text-xs font-semibold">可清理</span>
            <span className="ml-auto text-xs font-mono text-amber-700">
              {formatBytes(state.cleanable_bytes)}
            </span>
          </div>
        </div>
      )}

      {/* 失控进程 */}
      {idle && idle.rogue_processes.length > 0 && (
        <div className="glass-card p-2.5 mb-2 bg-red-50/50">
          <div className="flex items-center gap-2">
            <Cpu size={14} className="text-red-500" />
            <span className="text-xs font-semibold">高 CPU 进程</span>
          </div>
          <div className="text-[11px] text-gray-600 mt-1 space-y-0.5">
            {idle.rogue_processes.slice(0, 3).map((p, i) => (
              <div key={i} className="truncate font-mono">{p}</div>
            ))}
          </div>
        </div>
      )}

      {/* 扫描时间 */}
      <div className="text-[10px] text-gray-400 text-center mt-3 space-y-0.5">
        <div>轻扫：{state ? timeAgo(state.last_light_scan_at) : "—"}</div>
        <div>深扫：{state ? timeAgo(state.last_deep_scan_at) : "—"}</div>
      </div>

      {/* 快捷入口 */}
      <button
        onClick={async () => {
          await invoke("show_main_window_cmd").catch(() => {});
        }}
        className="w-full mt-3 px-3 py-2 rounded bg-gradient-to-r from-yellow-400 to-lime-500 text-white text-xs font-semibold hover:opacity-90 flex items-center justify-center gap-1"
      >
        <Server size={12} /> 打开主窗口
      </button>
    </div>
  );
}
