import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Key } from "lucide-react";

interface MCPServer {
  name: string;
  command: string;
  args: string[];
  source: string;
  config_path: string;
  disabled: boolean;
  env_keys: string[];
}

export function MCPManager() {
  const [servers, setServers] = useState<MCPServer[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<MCPServer[]>("scan_mcp_servers");
      setServers(result);
    } catch (e) {
      toastError("MCP 服务器加载失败", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { scan(); }, [scan]);

  const grouped: Record<string, MCPServer[]> = {};
  servers.forEach((s) => {
    if (!grouped[s.source]) grouped[s.source] = [];
    grouped[s.source].push(s);
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">MCP 服务器</h1>
          <p className="text-sm text-gray-500">
            扫描 Claude Code / Cursor / Claude Desktop / OpenClaw 的 MCP 配置（共 {servers.length} 个）
          </p>
        </div>
        <GradientButton onClick={scan} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {Object.entries(grouped).map(([source, items]) => (
        <section key={source}>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            {source}（{items.length}） · <span className="text-[10px] font-mono text-gray-400">{items[0].config_path}</span>
          </h2>
          <div className="space-y-2">
            {items.map((s, i) => (
              <GlassCard key={`${source}-${s.name}-${i}`} className={s.disabled ? "opacity-60" : ""}>
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{s.name}</span>
                      {s.disabled && (
                        <span className="text-[10px] bg-gray-200 text-gray-600 px-1.5 py-0.5 rounded">
                          disabled
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500 font-mono mt-0.5 truncate">
                      {s.command} {s.args.join(" ")}
                    </div>
                    {s.env_keys.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {s.env_keys.map((k) => (
                          <span key={k} className="text-[10px] font-mono bg-black/5 px-1.5 py-0.5 rounded flex items-center gap-1">
                            <Key size={10} /> {k}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </GlassCard>
            ))}
          </div>
        </section>
      ))}

      {servers.length === 0 && !loading && (
        <GlassCard>
          <div className="text-center py-8 text-gray-500">未找到任何 MCP 配置</div>
        </GlassCard>
      )}
    </div>
  );
}
