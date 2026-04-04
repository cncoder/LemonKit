import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { formatSize } from "../lib/format";
import { Trash2, HardDrive, Heart, Cpu, Maximize2, Copy, Search } from "lucide-react";
import type { Tab } from "../App";

interface SystemInfo {
  cpu_usage: number;
  memory_total: number;
  memory_used: number;
  memory_percent: number;
  disk_total: number;
  disk_free: number;
  disk_percent: number;
  hostname: string;
  os_version: string;
  cpu_brand: string;
}

export function Dashboard({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const info = await invoke<SystemInfo>("get_system_info");
      setSysInfo(info);
    } catch (e) {
      console.error("Failed to get system info:", e);
    }
    setLoading(false);
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">欢迎回来</h1>
          <p className="text-sm text-gray-400">
            {sysInfo ? `${sysInfo.hostname} · ${sysInfo.os_version}` : "加载中..."}
          </p>
        </div>
        <GradientButton onClick={loadData} disabled={loading}>
          <div className="flex items-center gap-1.5">
            <Search size={14} />
            {loading ? "刷新中..." : "刷新"}
          </div>
        </GradientButton>
      </div>

      {/* Stat cards */}
      <div className="flex gap-3">
        <StatCard
          title="磁盘可用"
          value={sysInfo ? formatSize(sysInfo.disk_free) : "..."}
          subtitle={sysInfo ? `已用 ${sysInfo.disk_percent.toFixed(0)}%` : undefined}
          icon={<HardDrive size={11} />}
          gradient="from-orange-500 to-red-500"
        />
        <StatCard
          title="CPU"
          value={sysInfo ? `${sysInfo.cpu_usage.toFixed(0)}%` : "..."}
          subtitle={sysInfo?.cpu_brand}
          icon={<Cpu size={11} />}
          gradient="from-cyan-500 to-blue-500"
        />
        <StatCard
          title="内存"
          value={sysInfo ? formatSize(sysInfo.memory_used) : "..."}
          subtitle={sysInfo ? `/ ${formatSize(sysInfo.memory_total)}` : undefined}
          icon={<Heart size={11} />}
          gradient="from-purple-500 to-indigo-500"
        />
      </div>

      {/* Disk usage bar */}
      {sysInfo && (
        <GlassCard>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold text-gray-700">磁盘使用</span>
            <span className="text-xs text-gray-400">
              {formatSize(sysInfo.disk_total - sysInfo.disk_free)} / {formatSize(sysInfo.disk_total)}
            </span>
          </div>
          <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                sysInfo.disk_percent > 90
                  ? "bg-gradient-to-r from-red-400 to-red-500"
                  : sysInfo.disk_percent > 75
                    ? "bg-gradient-to-r from-orange-400 to-red-400"
                    : "bg-gradient-to-r from-blue-400 to-cyan-400"
              }`}
              style={{ width: `${Math.min(100, sysInfo.disk_percent)}%` }}
            />
          </div>
        </GlassCard>
      )}

      {/* Quick actions */}
      <GlassCard>
        <h3 className="text-sm font-semibold text-gray-700 mb-3">快捷操作</h3>
        <div className="grid grid-cols-4 gap-3">
          {[
            { icon: <Trash2 size={20} />, label: "系统清理", tab: "systemClean" as Tab, color: "text-purple-500 bg-purple-50" },
            { icon: <Maximize2 size={20} />, label: "大文件", tab: "largeFiles" as Tab, color: "text-blue-500 bg-blue-50" },
            { icon: <Copy size={20} />, label: "重复文件", tab: "duplicates" as Tab, color: "text-green-500 bg-green-50" },
            { icon: <Cpu size={20} />, label: "系统监控", tab: "systemMonitor" as Tab, color: "text-orange-500 bg-orange-50" },
          ].map((item) => (
            <button
              key={item.tab}
              onClick={() => onNavigate(item.tab)}
              className="flex flex-col items-center gap-2 py-3 rounded-xl hover:bg-gray-50/50 transition-colors"
            >
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${item.color}`}>
                {item.icon}
              </div>
              <span className="text-xs text-gray-600">{item.label}</span>
            </button>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
