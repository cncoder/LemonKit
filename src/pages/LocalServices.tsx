import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, ExternalLink, Copy, X, Server, AlertTriangle } from "lucide-react";

interface PortInfo {
  port: number;
  protocol: string;
  bind: string;
  service_type: string | null;
}

interface LocalService {
  pid: number;
  process_name: string;
  ports: PortInfo[];
  memory_mb: number;
  cpu_percent: number;
  service_name: string;
  has_web_ui: boolean;
  web_url: string | null;
  web_title: string | null;
  launch_agent: string | null;
  suspicious: boolean;
}

export function LocalServices() {
  const [services, setServices] = useState<LocalService[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [lastScan, setLastScan] = useState<Date | null>(null);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<LocalService[]>("scan_local_services");
      setServices(result);
      setLastScan(new Date());
    } catch (e) {
      toastError("本地服务扫描失败", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    scan();
  }, [scan]);

  const killService = async (pid: number) => {
    if (!confirm(`确认结束 PID ${pid} 的进程？将先发送 SIGTERM，5 秒后无响应会 SIGKILL。`)) return;
    try {
      const msg = await invoke<string>("kill_local_service", { pid });
      alert(msg);
      scan();
    } catch (e) {
      alert(`结束失败: ${e}`);
    }
  };

  const copyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
  };

  const webServices = services.filter((s) => s.has_web_ui);
  const apiServices = services.filter((s) => !s.has_web_ui && !s.suspicious);
  const suspicious = services.filter((s) => s.suspicious);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">本地服务</h1>
          <p className="text-sm text-gray-500">
            扫描本机所有 LISTEN 端口，识别 Web 服务、关联自启配置
            {lastScan && ` · 最近扫描 ${lastScan.toLocaleTimeString()}`}
          </p>
        </div>
        <GradientButton onClick={scan} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          {loading ? "扫描中..." : "刷新"}
        </GradientButton>
      </div>

      {/* Web 服务 */}
      <section>
        <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
          <Server size={14} /> 有 Web 界面（{webServices.length}）
        </h2>
        <div className="space-y-2">
          {webServices.map((s) => (
            <ServiceCard key={s.pid} svc={s} onKill={killService} onCopy={copyUrl} />
          ))}
          {webServices.length === 0 && !loading && (
            <GlassCard>
              <div className="text-sm text-gray-500 text-center py-4">未发现 Web 服务</div>
            </GlassCard>
          )}
        </div>
      </section>

      {/* API / 其他服务 */}
      <section>
        <h2 className="text-sm font-semibold text-gray-600 mb-2">
          API / 服务（{apiServices.length}）
        </h2>
        <div className="space-y-2">
          {apiServices.map((s) => (
            <ServiceCard key={s.pid} svc={s} onKill={killService} onCopy={copyUrl} />
          ))}
        </div>
      </section>

      {/* 可疑 */}
      {suspicious.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-amber-600 mb-2 flex items-center gap-2">
            <AlertTriangle size={14} /> 可疑（{suspicious.length}）
          </h2>
          <div className="space-y-2">
            {suspicious.map((s) => (
              <ServiceCard key={s.pid} svc={s} onKill={killService} onCopy={copyUrl} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ServiceCard({
  svc,
  onKill,
  onCopy,
}: {
  svc: LocalService;
  onKill: (pid: number) => void;
  onCopy: (url: string) => void;
}) {
  return (
    <GlassCard>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-base">{svc.service_name}</span>
            {svc.has_web_ui && (
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                WEB
              </span>
            )}
            {svc.suspicious && (
              <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                可疑
              </span>
            )}
          </div>
          <div className="text-xs text-gray-500 mt-0.5">
            {svc.process_name} · PID {svc.pid} · {svc.memory_mb} MB · {svc.cpu_percent.toFixed(1)}% CPU
          </div>
          <div className="flex flex-wrap gap-1 mt-1.5">
            {svc.ports.map((p, i) => (
              <span
                key={i}
                className="text-[11px] font-mono bg-black/5 px-1.5 py-0.5 rounded"
                title={p.bind}
              >
                {p.bind === "*" || p.bind === "::" ? "0.0.0.0" : p.bind}:{p.port}
              </span>
            ))}
          </div>
          {svc.launch_agent && (
            <div className="text-[11px] text-gray-400 mt-1">
              自启: {svc.launch_agent}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          {svc.web_url && (
            <button
              onClick={() => openUrl(svc.web_url!)}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-emerald-500 text-white hover:bg-emerald-600"
            >
              <ExternalLink size={12} /> 打开
            </button>
          )}
          {svc.web_url && (
            <button
              onClick={() => onCopy(svc.web_url!)}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-black/5 hover:bg-black/10"
            >
              <Copy size={12} /> 复制
            </button>
          )}
          <button
            onClick={() => onKill(svc.pid)}
            className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600"
          >
            <X size={12} /> 结束
          </button>
        </div>
      </div>
    </GlassCard>
  );
}
