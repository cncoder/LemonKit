import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Package, CheckCircle2, XCircle, Download } from "lucide-react";

interface UpdateItem {
  source: string;
  name: string;
  current: string;
  available: string;
  description: string;
}
interface CheckStatus {
  source: string;
  ok: boolean;
  message: string;
}
interface UpdateSummary {
  items: UpdateItem[];
  checks: CheckStatus[];
}

export function SystemUpdates() {
  const [data, setData] = useState<UpdateSummary | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [upgrading, setUpgrading] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<UpdateSummary>("check_system_updates");
      setData(result);
    } catch (e) {
      toastError("系统更新检查失败", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { scan(); }, [scan]);

  const brewUpgrade = async () => {
    if (!confirm("执行 brew upgrade 升级所有可升级的 formulae？")) return;
    setUpgrading(true);
    try {
      const msg = await invoke<string>("run_brew_upgrade");
      alert(msg);
      await scan();
    } catch (e) {
      alert(`失败: ${e}`);
    }
    setUpgrading(false);
  };

  const grouped: Record<string, UpdateItem[]> = {};
  (data?.items || []).forEach((item) => {
    if (!grouped[item.source]) grouped[item.source] = [];
    grouped[item.source].push(item);
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">系统更新</h1>
          <p className="text-sm text-gray-500">
            共 {data?.items.length || 0} 个可用更新
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={brewUpgrade}
            disabled={upgrading || !data?.items.some((i) => i.source.startsWith("Homebrew"))}
            className="text-sm px-3 py-1.5 rounded bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 flex items-center gap-1"
          >
            <Download size={14} /> brew upgrade
          </button>
          <GradientButton onClick={scan} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
          </GradientButton>
        </div>
      </div>

      {/* 检查状态 */}
      {data && (
        <GlassCard>
          <div className="flex flex-wrap gap-2">
            {data.checks.map((c) => (
              <div
                key={c.source}
                className={`flex items-center gap-1 text-xs px-2 py-1 rounded ${
                  c.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                }`}
                title={c.message}
              >
                {c.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                {c.source}
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {Object.entries(grouped).map(([source, items]) => (
        <section key={source}>
          <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
            <Package size={14} /> {source}（{items.length}）
          </h2>
          <div className="space-y-1.5">
            {items.map((item, i) => (
              <GlassCard key={`${source}-${item.name}-${i}`} className="py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{item.name}</div>
                    {(item.current || item.available) && (
                      <div className="text-xs text-gray-500 font-mono">
                        {item.current} → <span className="text-emerald-600">{item.available}</span>
                      </div>
                    )}
                    {item.description && (
                      <div className="text-[11px] text-gray-400 mt-0.5 truncate">{item.description}</div>
                    )}
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      ))}

      {data && data.items.length === 0 && (
        <GlassCard>
          <div className="text-center py-8 text-gray-500">所有软件都是最新版本</div>
        </GlassCard>
      )}
    </div>
  );
}
