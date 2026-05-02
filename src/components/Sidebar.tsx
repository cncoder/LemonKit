import type { Tab } from "../App";
import clsx from "clsx";
import {
  Gauge,
  Trash2,
  Maximize2,
  Copy,
  Image,
  Globe,
  AppWindow,
  Cpu,
  Wifi,
  Eye,
  Settings,
  HardDrive,
  GitBranch,
  Server,
  Power,
  Activity,
  Container,
  Blocks,
  Download,
  Shield,
  Key,
  DollarSign,
  Clock,
} from "lucide-react";

interface TabDef {
  id: Tab;
  label: string;
  icon: React.ReactNode;
  group: "overview" | "cleanup" | "advanced" | "monitor";
}

const tabs: TabDef[] = [
  { id: "dashboard", label: "概览", icon: <Gauge size={16} />, group: "overview" },
  { id: "systemClean", label: "系统清理", icon: <Trash2 size={16} />, group: "cleanup" },
  { id: "largeFiles", label: "大文件扫描", icon: <Maximize2 size={16} />, group: "cleanup" },
  { id: "duplicates", label: "重复文件", icon: <Copy size={16} />, group: "cleanup" },
  { id: "similarPhotos", label: "相似照片", icon: <Image size={16} />, group: "cleanup" },
  { id: "browserPrivacy", label: "浏览器隐私", icon: <Globe size={16} />, group: "cleanup" },
  { id: "appUninstall", label: "应用卸载", icon: <AppWindow size={16} />, group: "cleanup" },
  { id: "deepClean", label: "深度清理 / 外挂", icon: <HardDrive size={16} />, group: "advanced" },
  { id: "devProjects", label: "项目备份", icon: <GitBranch size={16} />, group: "advanced" },
  { id: "devCaches", label: "开发缓存", icon: <HardDrive size={16} />, group: "advanced" },
  { id: "gitRepos", label: "Git 仓库", icon: <GitBranch size={16} />, group: "advanced" },
  { id: "systemMonitor", label: "系统监控", icon: <Cpu size={16} />, group: "monitor" },
  { id: "network", label: "网络检测", icon: <Wifi size={16} />, group: "monitor" },
  { id: "localServices", label: "本地服务", icon: <Server size={16} />, group: "monitor" },
  { id: "healthCheck", label: "服务健康", icon: <Activity size={16} />, group: "monitor" },
  { id: "startupManager", label: "开机启动", icon: <Power size={16} />, group: "monitor" },
  { id: "dockerManager", label: "Docker", icon: <Container size={16} />, group: "monitor" },
  { id: "mcpManager", label: "MCP 服务器", icon: <Blocks size={16} />, group: "monitor" },
  { id: "systemUpdates", label: "系统更新", icon: <Download size={16} />, group: "monitor" },
  { id: "privacyAudit", label: "隐私权限", icon: <Shield size={16} />, group: "monitor" },
  { id: "proxyInspector", label: "代理配置", icon: <Globe size={16} />, group: "monitor" },
  { id: "sshManager", label: "SSH", icon: <Key size={16} />, group: "monitor" },
  { id: "cronManager", label: "定时任务", icon: <Clock size={16} />, group: "monitor" },
  { id: "bedrockUsage", label: "Bedrock 用量", icon: <DollarSign size={16} />, group: "monitor" },
  { id: "privacyGuard", label: "隐私守卫", icon: <Eye size={16} />, group: "monitor" },
];

const groupLabels: Record<string, string> = {
  cleanup: "清理",
  advanced: "高级",
  monitor: "监控",
};

export function Sidebar({
  activeTab,
  onTabChange,
}: {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}) {
  const groups = ["overview", "cleanup", "advanced", "monitor"] as const;

  return (
    <div className="w-[200px] sidebar-bg flex flex-col border-r border-black/5 select-none">
      {/* Logo */}
      <div className="flex flex-col items-center py-5 gap-1">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-yellow-400 to-lime-500 flex items-center justify-center text-white text-xl">
          🍋
        </div>
        <span className="text-sm font-bold bg-gradient-to-r from-yellow-500 to-lime-500 bg-clip-text text-transparent">
          LemonKit
        </span>
      </div>

      {/* Nav */}
      <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
        {groups.map((group) => {
          const groupTabs = tabs.filter((t) => t.group === group);
          if (!groupTabs.length) return null;
          return (
            <div key={group}>
              {groupLabels[group] && (
                <div className="text-[10px] text-gray-400 uppercase tracking-widest px-3 pt-3 pb-1">
                  {groupLabels[group]}
                </div>
              )}
              {groupTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => onTabChange(tab.id)}
                  className={clsx(
                    "w-full flex items-center gap-2.5 px-3 py-[7px] rounded-lg text-[13px] transition-all duration-150",
                    activeTab === tab.id
                      ? "bg-gradient-to-r from-purple-400/[0.18] to-pink-400/[0.12] text-purple-700 font-semibold"
                      : "text-gray-500 hover:bg-black/[0.03]",
                  )}
                >
                  <span className={activeTab === tab.id ? "text-purple-600" : "text-gray-400"}>
                    {tab.icon}
                  </span>
                  {tab.label}
                </button>
              ))}
            </div>
          );
        })}
      </div>

      {/* Settings */}
      <div className="px-2 pb-3">
        <button className="w-full flex items-center gap-2.5 px-3 py-[7px] rounded-lg text-[12px] text-gray-400 hover:bg-black/[0.03]">
          <Settings size={14} />
          设置
        </button>
      </div>
    </div>
  );
}
