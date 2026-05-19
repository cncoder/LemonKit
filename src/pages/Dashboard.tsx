import { useEffect, useState } from "react";
import { useToastError } from "../components/Toast";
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

// 解析 Mole 输出为结构化中文摘要
interface MoleSummary {
  title: string;
  items: { label: string; status: "success" | "info" }[];
  stats: { label: string; value: string }[];
  isDryRun: boolean;
}

// 优化项中英对照
const optimizeSections: Record<string, string> = {
  "DNS & Spotlight Check": "DNS 与 Spotlight 检查",
  "Finder Cache Refresh": "Finder 缓存刷新",
  "App State Cleanup": "应用状态清理",
  "Broken Config Repair": "损坏配置修复",
  "Network Cache Refresh": "网络缓存刷新",
  "Database Optimization": "数据库优化",
  "LaunchServices Repair": "启动服务修复",
  "Font Cache Rebuild": "字体缓存重建",
  "Dock Refresh": "Dock 刷新",
  "Memory Optimization": "内存优化",
  "Network Stack Refresh": "网络栈刷新",
  "Permission Repair": "权限修复",
  "Bluetooth Refresh": "蓝牙刷新",
  "Spotlight Optimization": "Spotlight 优化",
};

function parseMoleOutput(text: string, actionType: string): MoleSummary {
  const isDryRun = text.includes("DRY RUN") || text.includes("Dry run") || text.includes("dry-run");
  const items: MoleSummary["items"] = [];
  const stats: MoleSummary["stats"] = [];

  if (actionType === "optimize") {
    // 提取优化项标题
    const sectionRe = /➤\s*(.+)/g;
    let match;
    while ((match = sectionRe.exec(text)) !== null) {
      const eng = match[1].trim();
      const cn = optimizeSections[eng] || eng;
      items.push({ label: cn, status: "success" });
    }
    // 提取优化数量
    const countMatch = text.match(/Would apply (\d+) optimizations/);
    if (countMatch) {
      stats.push({ label: "可执行优化", value: `${countMatch[1]} 项` });
    }
    // 提取系统状态
    const sysMatch = text.match(/(\d+)\/(\d+)\s*GB\s*RAM.*?(\d+)\/(\d+)\s*GB\s*Disk/);
    if (sysMatch) {
      stats.push({ label: "内存", value: `${sysMatch[1]}/${sysMatch[2]} GB` });
      stats.push({ label: "磁盘", value: `${sysMatch[3]}/${sysMatch[4]} GB` });
    }
    return { title: "系统优化扫描结果", items, stats, isDryRun };
  }

  if (actionType === "purge") {
    // 提取释放空间和项目数
    const freeMatch = text.match(/Would free:\s*([\d.]+\w+)\s*\|\s*Items:\s*(\d+)\s*\|\s*Free:\s*(\S+)/);
    if (freeMatch) {
      stats.push({ label: "可释放空间", value: freeMatch[1] });
      stats.push({ label: "项目数量", value: `${freeMatch[2]} 个` });
      stats.push({ label: "当前可用", value: freeMatch[3] });
    }
    // 提取具体项目
    const lines = text.split("\n");
    for (const line of lines) {
      // 匹配类似 "→ path/to/node_modules 1.2GB" 的行
      const itemMatch = line.match(/→\s+(.+?)\s+([\d.]+\s*[KMGT]?B)/i);
      if (itemMatch && !line.includes("DRY RUN") && !line.includes("Scanning")) {
        const path = itemMatch[1].trim().replace(/^\/Users\/[^/]+/, "~");
        items.push({ label: `${path}  ${itemMatch[2]}`, status: "info" });
      }
    }
    return { title: "项目构建产物扫描", items, stats, isDryRun };
  }

  if (actionType === "installer") {
    const freeMatch = text.match(/Would free:\s*([\d.]+\w+)\s*\|\s*Items:\s*(\d+)/);
    if (freeMatch) {
      stats.push({ label: "可释放空间", value: freeMatch[1] });
      stats.push({ label: "安装包数量", value: `${freeMatch[2]} 个` });
    }
    const lines = text.split("\n");
    for (const line of lines) {
      const itemMatch = line.match(/→\s+(.+?)\s+([\d.]+\s*[KMGT]?B)/i);
      if (itemMatch && !line.includes("DRY RUN")) {
        items.push({ label: `${itemMatch[1].trim()}  ${itemMatch[2]}`, status: "info" });
      }
    }
    return { title: "安装包文件扫描", items, stats, isDryRun };
  }

  // Fallback
  return { title: "扫描结果", items: [{ label: text.slice(0, 200), status: "info" }], stats: [], isDryRun };
}

export function Dashboard({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(true);
  const [moleInstalled, setMoleInstalled] = useState<boolean | null>(null);
  const [moleSummary, setMoleSummary] = useState<MoleSummary | null>(null);
  const [moleAction, setMoleAction] = useState<string | null>(null);
  const [moleActionType, setMoleActionType] = useState<string | null>(null);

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
      toastError("Dashboard 加载失败", e);
    }
    setLoading(false);
  }

  async function runMoleCommand(actionType: string, scanCmd: string, label: string) {
    setMoleAction(label);
    setMoleActionType(actionType);
    setMoleSummary(null);
    try {
      const result = await invoke<string>(scanCmd);
      setMoleSummary(parseMoleOutput(result, actionType));
    } catch (e: any) {
      setMoleSummary({ title: "执行失败", items: [{ label: String(e), status: "info" }], stats: [], isDryRun: false });
    }
    setMoleAction(null);
  }

  async function executeMoleAction() {
    if (!moleActionType) return;
    const cmdMap: Record<string, string> = {
      optimize: "mole_optimize_run",
      purge: "mole_purge_run",
      installer: "mole_installer_run",
    };
    const cmd = cmdMap[moleActionType];
    if (!cmd) return;
    const label = moleActionType === "optimize" ? "系统优化" : moleActionType === "purge" ? "项目清理" : "安装包清理";
    setMoleAction(`执行${label}`);
    try {
      const result = await invoke<string>(cmd);
      setMoleSummary(parseMoleOutput(result, moleActionType));
    } catch (e: any) {
      setMoleSummary({ title: "执行失败", items: [{ label: String(e), status: "info" }], stats: [], isDryRun: false });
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

          {/* Mole action loading */}
          {moleAction && (
            <div className="mt-3 flex items-center gap-2 text-sm text-gray-500">
              <div className="w-4 h-4 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
              正在{moleAction}...
            </div>
          )}

          {/* Mole summary card */}
          {moleSummary && !moleAction && (
            <div className="mt-3 bg-gradient-to-br from-gray-50 to-white rounded-xl border border-gray-100 overflow-hidden">
              {/* Summary header */}
              <div className="px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-700">{moleSummary.title}</span>
                  {moleSummary.isDryRun && (
                    <span className="text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full">预览</span>
                  )}
                </div>
                {moleSummary.isDryRun && (
                  <button
                    onClick={executeMoleAction}
                    className="text-[11px] font-medium text-white bg-gradient-to-r from-purple-400 to-pink-400 px-3 py-1 rounded-full hover:opacity-90 transition-opacity"
                  >
                    确认执行
                  </button>
                )}
              </div>

              {/* Stats row */}
              {moleSummary.stats.length > 0 && (
                <div className="px-4 pb-3 flex gap-4">
                  {moleSummary.stats.map((stat, i) => (
                    <div key={i} className="flex items-baseline gap-1.5">
                      <span className="text-[11px] text-gray-400">{stat.label}</span>
                      <span className="text-sm font-bold text-gray-700">{stat.value}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Items list */}
              {moleSummary.items.length > 0 && (
                <div className="border-t border-gray-100 max-h-40 overflow-y-auto">
                  {moleSummary.items.map((item, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 px-4 py-1.5 text-[11px] border-b border-gray-50 last:border-b-0"
                    >
                      <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        item.status === "success" ? "bg-green-400" : "bg-blue-300"
                      }`} />
                      <span className="text-gray-600 truncate">{item.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
