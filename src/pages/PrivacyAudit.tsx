import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Shield, Check, X, ExternalLink } from "lucide-react";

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
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try { setData(await invoke<Audit>("audit_privacy")); } catch (e) { toastError("隐私权限审计失败", e); }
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
        <GlassCard className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200">
          <div className="py-3 space-y-3">
            <div className="flex items-start gap-2.5">
              <Shield size={18} className="text-amber-600 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="text-sm font-semibold text-amber-800 mb-1">
                  需要"完全磁盘访问"权限才能读取系统隐私权限数据
                </div>
                <div className="text-[12px] text-gray-600 leading-relaxed">
                  macOS 把所有 App 的权限授权信息存在受保护的 TCC.db 数据库里 (
                  <code className="text-[11px]">~/Library/Application Support/com.apple.TCC/TCC.db</code>
                  ), 只有授予"完全磁盘访问"权限的 App 才能读它。这是 macOS 的设计, 不是 LemonKit 的问题。
                </div>
              </div>
            </div>
            <div className="bg-white/60 rounded-lg p-3 text-[12px] text-gray-700 border border-amber-100">
              <div className="font-medium mb-1.5">操作步骤</div>
              <ol className="list-decimal list-inside space-y-1 text-gray-600">
                <li>打开 <span className="font-medium">系统设置 → 隐私与安全 → 完全磁盘访问权限</span></li>
                <li>点击右下角 <span className="font-mono bg-gray-100 px-1 rounded">+</span> 按钮，从应用程序中选 <span className="font-medium">LemonKit</span></li>
                <li>开启 LemonKit 旁的开关，回到本页点击右上"刷新"</li>
              </ol>
              <button
                onClick={() => {
                  // 打开系统设置的隐私与安全 → 完全磁盘访问页
                  const url = "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles";
                  window.open(url, "_self");
                }}
                className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] text-blue-600 hover:text-blue-700 hover:underline"
              >
                <ExternalLink size={12} />
                直接打开系统设置 → 完全磁盘访问页
              </button>
            </div>
            <details className="text-[11px] text-gray-400">
              <summary className="cursor-pointer hover:text-gray-600">查看原始错误信息</summary>
              <div className="mt-1 font-mono p-2 bg-white/40 rounded text-gray-500 break-all">
                {data.error}
              </div>
            </details>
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
