import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Globe, AlertTriangle, Check } from "lucide-react";

interface ProxyEntry { enabled: boolean; host: string; port: number; }
interface ProxyInfo {
  system_http: ProxyEntry | null;
  system_https: ProxyEntry | null;
  system_socks: ProxyEntry | null;
  env_http: string | null;
  env_https: string | null;
  env_all: string | null;
  env_no: string | null;
  clash_running: boolean;
  stash_running: boolean;
  clash_port: number | null;
  active_proxy_service: string;
  warnings: string[];
}

export function ProxyInspector() {
  const [data, setData] = useState<ProxyInfo | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await invoke<ProxyInfo>("inspect_proxy")); } catch (e) { toastError("代理状态加载失败", e); }
    setLoading(false);
  }, []);
  useEffect(() => { run(); }, [run]);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Globe size={20} /> 代理配置</h1>
          <p className="text-sm text-gray-500">系统代理 / shell 环境 / 代理进程状态</p>
        </div>
        <GradientButton onClick={run} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {data && (
        <>
          <GlassCard>
            <div className="flex items-center gap-3">
              <div className="text-sm">当前活跃代理服务：</div>
              <div className="font-semibold text-lg">{data.active_proxy_service}</div>
            </div>
            <div className="flex gap-3 mt-2 text-xs">
              <span className={data.clash_running ? "text-emerald-600" : "text-gray-400"}>
                {data.clash_running ? <Check className="inline" size={12} /> : null} Clash
              </span>
              <span className={data.stash_running ? "text-emerald-600" : "text-gray-400"}>
                {data.stash_running ? <Check className="inline" size={12} /> : null} Stash
              </span>
              {data.clash_port && (
                <span className="text-xs font-mono bg-black/5 px-1.5 py-0.5 rounded">
                  active port: {data.clash_port}
                </span>
              )}
            </div>
          </GlassCard>

          {data.warnings.length > 0 && (
            <GlassCard className="bg-amber-50">
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
                <div className="text-sm space-y-1">
                  {data.warnings.map((w, i) => <div key={i}>{w}</div>)}
                </div>
              </div>
            </GlassCard>
          )}

          <section>
            <h2 className="text-sm font-semibold text-gray-600 mb-2">系统代理</h2>
            <div className="grid grid-cols-3 gap-2">
              <ProxyBox label="HTTP" entry={data.system_http} />
              <ProxyBox label="HTTPS" entry={data.system_https} />
              <ProxyBox label="SOCKS" entry={data.system_socks} />
            </div>
          </section>

          <section>
            <h2 className="text-sm font-semibold text-gray-600 mb-2">Shell 环境变量</h2>
            <div className="space-y-1">
              <EnvRow k="http_proxy" v={data.env_http} />
              <EnvRow k="https_proxy" v={data.env_https} />
              <EnvRow k="all_proxy" v={data.env_all} />
              <EnvRow k="no_proxy" v={data.env_no} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function ProxyBox({ label, entry }: { label: string; entry: ProxyEntry | null }) {
  return (
    <GlassCard className="py-2">
      <div className="text-xs text-gray-500">{label}</div>
      {entry && entry.enabled ? (
        <div className="text-sm font-mono">{entry.host}:{entry.port}</div>
      ) : (
        <div className="text-sm text-gray-400">未启用</div>
      )}
    </GlassCard>
  );
}
function EnvRow({ k, v }: { k: string; v: string | null }) {
  return (
    <GlassCard className="py-2">
      <div className="flex items-center gap-3">
        <span className="text-xs font-mono text-gray-500 w-24">{k}</span>
        <span className="text-xs font-mono flex-1 truncate">{v || <span className="text-gray-300">未设置</span>}</span>
      </div>
    </GlassCard>
  );
}
