import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { StatCard } from "../components/StatCard";
import { GradientButton } from "../components/GradientButton";
import { Wifi, WifiOff, Globe, Signal, RefreshCw } from "lucide-react";

interface NetworkInfo {
  is_connected: boolean;
  interface_type: string;
  wifi_ssid: string;
  wifi_rssi: number;
  external_ip: string;
  local_ip: string;
  upload_speed: string;
  download_speed: string;
}

// Convert RSSI dBm to signal strength 0-4 bars
function rssiToBars(rssi: number): number {
  if (rssi >= -50) return 4;
  if (rssi >= -65) return 3;
  if (rssi >= -75) return 2;
  if (rssi >= -85) return 1;
  return 0;
}

function SignalBars({ rssi }: { rssi: number }) {
  const bars = rssiToBars(rssi);
  const heights = ["h-2", "h-3.5", "h-5", "h-6.5"];
  return (
    <div className="flex items-end gap-0.5">
      {heights.map((h, i) => (
        <div
          key={i}
          className={`w-1.5 rounded-sm ${h} transition-colors ${
            i < bars ? "bg-green-400" : "bg-gray-200"
          }`}
        />
      ))}
    </div>
  );
}

export function NetworkView() {
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<NetworkInfo>("get_network_info");
      setInfo(result);
      setLastRefresh(new Date());
    } catch (e) {
      toastError("网络信息加载失败", e);
    }
    setLoading(false);
  }, []);

  // Auto-refresh every 3 seconds
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  const isWifi = info?.interface_type === "WiFi";

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">网络监控</h1>
          <p className="text-sm text-gray-400">
            实时网络状态 · 每 3 秒自动刷新
            {lastRefresh && (
              <span className="ml-1">
                · {lastRefresh.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            )}
          </p>
        </div>
        <GradientButton onClick={refresh} disabled={loading} variant="blue">
          <div className="flex items-center gap-1.5">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            刷新
          </div>
        </GradientButton>
      </div>

      {/* Connection status banner */}
      {info && (
        <div
          className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium ${
            info.is_connected
              ? "bg-green-50 text-green-700"
              : "bg-red-50 text-red-600"
          }`}
        >
          <div
            className={`w-2.5 h-2.5 rounded-full ${
              info.is_connected ? "bg-green-500 animate-pulse" : "bg-red-500"
            }`}
          />
          {info.is_connected
            ? `已连接 · ${info.interface_type}`
            : "未连接网络"}
        </div>
      )}

      {/* Stat cards */}
      {info && (
        <div className="flex gap-3">
          <StatCard
            title="连接类型"
            value={info.interface_type}
            icon={info.is_connected ? <Wifi size={11} /> : <WifiOff size={11} />}
            gradient={info.is_connected ? "from-green-500 to-emerald-500" : "from-gray-400 to-gray-500"}
          />
          <StatCard
            title="上传"
            value={info.upload_speed}
            icon={<Signal size={11} />}
            gradient="from-blue-500 to-cyan-500"
          />
          <StatCard
            title="下载"
            value={info.download_speed}
            icon={<Globe size={11} />}
            gradient="from-purple-500 to-pink-500"
          />
        </div>
      )}

      {/* WiFi details */}
      {info && isWifi && (
        <GlassCard>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <Wifi size={15} className="text-blue-400" />
              Wi-Fi 信号
            </div>
            <SignalBars rssi={info.wifi_rssi} />
          </div>
          <div className="space-y-2.5">
            <InfoRow label="网络名称 (SSID)" value={info.wifi_ssid || "未知"} />
            <InfoRow
              label="信号强度"
              value={`${info.wifi_rssi} dBm (${rssiToBars(info.wifi_rssi)}/4 格)`}
            />
          </div>
        </GlassCard>
      )}

      {/* Network details */}
      {info && (
        <GlassCard>
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
            <Globe size={15} className="text-purple-400" />
            网络详情
          </div>
          <div className="space-y-2.5">
            <InfoRow
              label="本地 IP"
              value={info.local_ip || "—"}
            />
            <InfoRow
              label="外部 IP"
              value={info.external_ip || "—"}
            />
            <InfoRow label="接口类型" value={info.interface_type} />
          </div>
        </GlassCard>
      )}

      {/* Loading state */}
      {!info && loading && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在检测网络状态...</span>
          </div>
        </GlassCard>
      )}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-gray-400">{label}</span>
      <span className="text-[13px] font-medium text-gray-700 font-mono">{value}</span>
    </div>
  );
}
