import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { formatSize } from "../lib/format";
import {
  Trash2, HardDrive, Heart, Cpu, Maximize2, Copy, Search, Image, Globe,
  AppWindow, Wifi, Eye, Download, Wrench, Package, FileBox,
} from "lucide-react";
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
  const [moleInstalled, setMoleInstalled] = useState<boolean | null>(null);
  const [moleOutput, setMoleOutput] = useState<string | null>(null);
  const [moleAction, setMoleAction] = useState<string | null>(null);

  useEffect(() => {
    loadData();
    invoke<boolean>("check_mole_installed").then(setMoleInstalled);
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

  async function runMoleCommand(_action: string, scanCmd: string, label: string) {
    setMoleAction(label);
    setMoleOutput(null);
    try {
      const result = await invoke<string>(scanCmd);
      setMoleOutput(result);
    } catch (e: any) {
      setMoleOutput(`错误: ${e}`);
    }
    setMoleAction(null);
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

      {/* Mole install guide */}
      {moleInstalled === false && (
        <GlassCard>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-400 to-emerald-400 flex items-center justify-center text-white shrink-0">
              <Download size={20} />
            </div>
            <div className="flex-1">
              <div className="text-sm font-semibold text-gray-800">推荐安装 Mole 深度清理引擎</div>
              <p className="text-xs text-gray-400 mt-1">
                Mole 是 macOS 开源清理工具，安装后 LemonKit 可解锁更强大的清理能力：
                系统优化、项目构建产物清理、安装包清理等。
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="text-xs bg-gray-100 px-2 py-1 rounded-md font-mono text-gray-600 select-all">
                  brew install mole
                </code>
                <span className="text-[10px] text-gray-400">在终端运行后重启 LemonKit</span>
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Mole enhanced features (only when Mole is installed) */}
      {moleInstalled === true && (
        <GlassCard>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-5 h-5 rounded-md bg-green-100 flex items-center justify-center">
              <Wrench size={12} className="text-green-600" />
            </div>
            <span className="text-sm font-semibold text-gray-700">Mole 增强工具</span>
            <span className="text-[10px] text-green-500 bg-green-50 px-1.5 py-0.5 rounded-full">已安装</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              onClick={() => runMoleCommand("optimize", "mole_optimize_scan", "系统优化")}
              disabled={moleAction !== null}
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl hover:bg-purple-50/50 transition-colors border border-transparent hover:border-purple-100"
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-purple-50 text-purple-500">
                <Wrench size={18} />
              </div>
              <span className="text-[11px] text-gray-600">系统优化</span>
              <span className="text-[9px] text-gray-400">maintenance scripts</span>
            </button>
            <button
              onClick={() => runMoleCommand("purge", "mole_purge_scan", "项目清理")}
              disabled={moleAction !== null}
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl hover:bg-blue-50/50 transition-colors border border-transparent hover:border-blue-100"
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-blue-50 text-blue-500">
                <Package size={18} />
              </div>
              <span className="text-[11px] text-gray-600">项目清理</span>
              <span className="text-[9px] text-gray-400">node_modules / target</span>
            </button>
            <button
              onClick={() => runMoleCommand("installer", "mole_installer_scan", "安装包清理")}
              disabled={moleAction !== null}
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl hover:bg-orange-50/50 transition-colors border border-transparent hover:border-orange-100"
            >
              <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-orange-50 text-orange-500">
                <FileBox size={18} />
              </div>
              <span className="text-[11px] text-gray-600">安装包清理</span>
              <span className="text-[9px] text-gray-400">.pkg / .dmg 残留</span>
            </button>
          </div>

          {/* Mole action output */}
          {moleAction && (
            <div className="mt-3 flex items-center gap-2 text-sm text-gray-500">
              <div className="w-4 h-4 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
              正在执行 {moleAction}...
            </div>
          )}
          {moleOutput && (
            <pre className="mt-3 text-[11px] text-gray-600 bg-gray-50 rounded-lg p-3 max-h-48 overflow-y-auto whitespace-pre-wrap font-mono">
              {moleOutput}
            </pre>
          )}
        </GlassCard>
      )}

      {/* Quick actions */}
      <GlassCard>
        <h3 className="text-sm font-semibold text-gray-700 mb-3">全部功能</h3>
        <div className="grid grid-cols-5 gap-2">
          {[
            { icon: <Trash2 size={18} />, label: "系统清理", tab: "systemClean" as Tab, color: "text-purple-500 bg-purple-50" },
            { icon: <Maximize2 size={18} />, label: "大文件", tab: "largeFiles" as Tab, color: "text-blue-500 bg-blue-50" },
            { icon: <Copy size={18} />, label: "重复文件", tab: "duplicates" as Tab, color: "text-green-500 bg-green-50" },
            { icon: <Image size={18} />, label: "相似照片", tab: "similarPhotos" as Tab, color: "text-pink-500 bg-pink-50" },
            { icon: <Globe size={18} />, label: "浏览器", tab: "browserPrivacy" as Tab, color: "text-cyan-500 bg-cyan-50" },
            { icon: <AppWindow size={18} />, label: "应用卸载", tab: "appUninstall" as Tab, color: "text-orange-500 bg-orange-50" },
            { icon: <Cpu size={18} />, label: "系统监控", tab: "systemMonitor" as Tab, color: "text-red-500 bg-red-50" },
            { icon: <Wifi size={18} />, label: "网络检测", tab: "network" as Tab, color: "text-indigo-500 bg-indigo-50" },
            { icon: <Eye size={18} />, label: "隐私守卫", tab: "privacyGuard" as Tab, color: "text-emerald-500 bg-emerald-50" },
          ].map((item) => (
            <button
              key={item.tab}
              onClick={() => onNavigate(item.tab)}
              className="flex flex-col items-center gap-1.5 py-2.5 rounded-xl hover:bg-gray-50/50 transition-colors"
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${item.color}`}>
                {item.icon}
              </div>
              <span className="text-[11px] text-gray-600">{item.label}</span>
            </button>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
