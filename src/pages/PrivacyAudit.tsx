import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Shield, Check, X } from "lucide-react";

interface Grant {
  service: string;
  service_label: string;
  client: string;
  client_label: string;
  allowed: boolean;
  last_modified: string | null;
}
interface Audit { available: boolean; error: string | null; grants: Grant[]; }

export function PrivacyAudit() {
  const [data, setData] = useState<Audit | null>(null);
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await invoke<Audit>("audit_privacy")); } catch (e) { console.error(e); }
    setLoading(false);
  }, []);
  useEffect(() => { run(); }, [run]);

  const grouped: Record<string, Grant[]> = {};
  (data?.grants || []).forEach((g) => {
    if (!grouped[g.service_label]) grouped[g.service_label] = [];
    grouped[g.service_label].push(g);
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Shield size={20} /> 隐私权限审计</h1>
          <p className="text-sm text-gray-500">
            哪些 App 有屏幕录制、完全磁盘访问、辅助功能等敏感权限
          </p>
        </div>
        <GradientButton onClick={run} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {data && !data.available && (
        <GlassCard>
          <div className="text-sm text-amber-600 py-4">
            {data.error}
            <div className="mt-2 text-xs text-gray-500">
              需要到 系统设置 → 隐私与安全 → 完全磁盘访问权限，把 LemonKit 加进去
            </div>
          </div>
        </GlassCard>
      )}

      {Object.entries(grouped).map(([label, items]) => (
        <section key={label}>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            {label}（{items.length}）
          </h2>
          <div className="space-y-1.5">
            {items.map((g, i) => (
              <GlassCard key={`${g.service}-${g.client}-${i}`} className="py-2">
                <div className="flex items-center gap-2">
                  {g.allowed ? (
                    <Check size={14} className="text-emerald-500" />
                  ) : (
                    <X size={14} className="text-red-400" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm">{g.client_label}</div>
                    <div className="text-[11px] text-gray-400 font-mono truncate">{g.client}</div>
                  </div>
                  {g.last_modified && (
                    <div className="text-[11px] text-gray-400">{g.last_modified}</div>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
