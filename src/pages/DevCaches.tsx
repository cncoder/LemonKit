import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Folder, Trash2 } from "lucide-react";

interface DevCacheDir {
  path: string;
  kind: string;
  size_bytes: number;
  size_display: string;
  parent_project: string;
  last_modified_days: number;
}

export function DevCaches() {
  const [items, setItems] = useState<DevCacheDir[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try { setItems(await invoke<DevCacheDir[]>("scan_dev_caches")); } catch (e) { toastError("开发缓存扫描失败", e); }
    setLoading(false);
  }, []);
  useEffect(() => { scan(); }, [scan]);

  const trash = async (path: string) => {
    if (!confirm(`移至 trashllm：${path}？`)) return;
    setBusy(true);
    try {
      await invoke("trash_dev_cache", { path });
      await scan();
    } catch (e) {
      alert(`失败: ${e}`);
    }
    setBusy(false);
  };

  const totalSize = items.reduce((s, i) => s + i.size_bytes, 0);

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Folder size={20} /> 开发缓存</h1>
          <p className="text-sm text-gray-500">
            扫描 node_modules / .venv / target / .next 等，共 {items.length} 项 · 总计 {(totalSize / 1e9).toFixed(2)} GB
          </p>
        </div>
        <GradientButton onClick={scan} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      <div className="space-y-1.5">
        {items.map((item) => (
          <GlassCard key={item.path} className="py-2">
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded uppercase">
                    {item.kind}
                  </span>
                  <span className="font-semibold text-sm">{item.parent_project}</span>
                  <span className="text-[11px] text-gray-400">{item.last_modified_days}d 未改</span>
                </div>
                <div className="text-[11px] text-gray-500 font-mono truncate mt-0.5">{item.path}</div>
              </div>
              <div className="text-sm font-mono text-amber-600 w-24 text-right">{item.size_display}</div>
              <button
                onClick={() => trash(item.path)}
                disabled={busy}
                className="text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600 shrink-0"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
