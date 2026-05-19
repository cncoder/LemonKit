import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Key, Server, AlertTriangle } from "lucide-react";

interface SSHKey {
  filename: string; path: string; is_private: boolean;
  key_type: string; fingerprint: string; comment: string;
  bits: number | null; permissions: string; permission_issue: boolean;
}
interface ConfigEntry {
  host: string; hostname: string | null; user: string | null;
  port: string | null; identity_file: string | null;
}
interface SSHSummary {
  keys: SSHKey[]; known_hosts_count: number; config_entries: ConfigEntry[];
}

export function SSHManagerPage() {
  const [data, setData] = useState<SSHSummary | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await invoke<SSHSummary>("scan_ssh")); } catch (e) { toastError("SSH 信息加载失败", e); }
    setLoading(false);
  }, []);
  useEffect(() => { run(); }, [run]);

  const privates = (data?.keys || []).filter((k) => k.is_private);
  const publics = (data?.keys || []).filter((k) => !k.is_private);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Key size={20} /> SSH</h1>
          <p className="text-sm text-gray-500">
            {data ? `${data.keys.length} 个密钥 · ${data.config_entries.length} 个 Host · known_hosts ${data.known_hosts_count} 条` : ""}
          </p>
        </div>
        <GradientButton onClick={run} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {privates.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">私钥（{privates.length}）</h2>
          <div className="space-y-2">
            {privates.map((k) => <KeyCard key={k.path} k={k} />)}
          </div>
        </section>
      )}

      {publics.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">公钥（{publics.length}）</h2>
          <div className="space-y-2">
            {publics.map((k) => <KeyCard key={k.path} k={k} />)}
          </div>
        </section>
      )}

      {data && data.config_entries.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
            <Server size={14} /> ~/.ssh/config（{data.config_entries.length}）
          </h2>
          <div className="space-y-1.5">
            {data.config_entries.map((e, i) => (
              <GlassCard key={`${e.host}-${i}`} className="py-2">
                <div className="font-semibold text-sm font-mono">{e.host}</div>
                <div className="text-xs text-gray-500 font-mono">
                  {e.user ? `${e.user}@` : ""}{e.hostname || "?"}
                  {e.port ? `:${e.port}` : ""}
                  {e.identity_file ? ` · ${e.identity_file}` : ""}
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function KeyCard({ k }: { k: SSHKey }) {
  return (
    <GlassCard className={k.permission_issue ? "bg-amber-50" : ""}>
      <div className="flex items-start gap-2">
        <Key size={14} className={k.is_private ? "text-amber-500" : "text-emerald-500"} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm font-mono">{k.filename}</span>
            {k.key_type && (
              <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded uppercase">
                {k.key_type}
              </span>
            )}
            {k.bits && (
              <span className="text-[10px] text-gray-500">{k.bits} bits</span>
            )}
            {k.permission_issue && (
              <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                <AlertTriangle size={10} /> 权限 {k.permissions}
              </span>
            )}
          </div>
          {k.fingerprint && (
            <div className="text-[11px] text-gray-400 font-mono truncate mt-0.5">{k.fingerprint}</div>
          )}
          {k.comment && (
            <div className="text-[11px] text-gray-500 mt-0.5">{k.comment}</div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}
