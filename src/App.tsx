import { useState, useEffect } from "react";
import { Sidebar } from "./components/Sidebar";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import {
  Gauge, Trash2, Maximize2, Copy, Image, Globe, AppWindow, Cpu, Wifi, Eye,
  HardDrive, GitBranch, Server, Power, Activity, Container, Blocks, Download,
  Shield, Key, DollarSign, Clock,
} from "lucide-react";
import { Dashboard } from "./pages/Dashboard";
import { SystemClean } from "./pages/SystemClean";
import { LargeFiles } from "./pages/LargeFiles";
import { Duplicates } from "./pages/Duplicates";
import { SimilarPhotos } from "./pages/SimilarPhotos";
import { BrowserPrivacy } from "./pages/BrowserPrivacy";
import { AppUninstall } from "./pages/AppUninstall";
import { SystemMonitor } from "./pages/SystemMonitor";
import { NetworkView } from "./pages/NetworkView";
import { PrivacyGuard } from "./pages/PrivacyGuard";
import { DeepClean } from "./pages/DeepClean";
import { DevProjects } from "./pages/DevProjects";
import { LocalServices } from "./pages/LocalServices";
import { HealthCheckPage } from "./pages/HealthCheck";
import { StartupManager } from "./pages/StartupManager";
import { DockerManager } from "./pages/DockerManager";
import { MCPManager } from "./pages/MCPManager";
import { SystemUpdates } from "./pages/SystemUpdates";
import { PrivacyAudit } from "./pages/PrivacyAudit";
import { ProxyInspector } from "./pages/ProxyInspector";
import { SSHManagerPage } from "./pages/SSHManager";
import { BedrockUsagePage } from "./pages/BedrockUsage";
import { CronManager } from "./pages/CronManager";
import { DevCaches } from "./pages/DevCaches";
import { GitReposPage } from "./pages/GitRepos";
import { useGlobalBackendEvents } from "./lib/globalEvents";
import "./index.css";

export type Tab =
  | "dashboard"
  | "systemClean"
  | "largeFiles"
  | "duplicates"
  | "similarPhotos"
  | "browserPrivacy"
  | "appUninstall"
  | "systemMonitor"
  | "network"
  | "privacyGuard"
  | "deepClean"
  | "devProjects"
  | "localServices"
  | "healthCheck"
  | "startupManager"
  | "dockerManager"
  | "mcpManager"
  | "systemUpdates"
  | "privacyAudit"
  | "proxyInspector"
  | "sshManager"
  | "bedrockUsage"
  | "cronManager"
  | "devCaches"
  | "gitRepos";

// R421: Command palette tab 配置 (id + 标签 + 分组 + 别名让搜索更友好)
const COMMAND_ITEMS: CommandItem[] = [
  { id: "dashboard", label: "概览", group: "总览", icon: <Gauge size={14} />, keywords: ["dashboard", "home"] },
  { id: "systemClean", label: "系统清理", group: "清理", icon: <Trash2 size={14} />, keywords: ["clean", "cache"] },
  { id: "largeFiles", label: "大文件扫描", group: "清理", icon: <Maximize2 size={14} />, keywords: ["large", "size"] },
  { id: "duplicates", label: "重复文件", group: "清理", icon: <Copy size={14} />, keywords: ["dup", "duplicate"] },
  { id: "similarPhotos", label: "相似照片", group: "清理", icon: <Image size={14} />, keywords: ["photo", "image", "similar"] },
  { id: "browserPrivacy", label: "浏览器隐私", group: "清理", icon: <Globe size={14} />, keywords: ["browser", "cookie", "history"] },
  { id: "appUninstall", label: "应用卸载", group: "清理", icon: <AppWindow size={14} />, keywords: ["uninstall", "remove"] },
  { id: "deepClean", label: "深度清理 / 外挂", group: "高级", icon: <HardDrive size={14} />, keywords: ["deep", "external", "symlink", "offload"] },
  { id: "devProjects", label: "项目备份", group: "高级", icon: <GitBranch size={14} />, keywords: ["dev", "project", "backup"] },
  { id: "devCaches", label: "开发缓存", group: "高级", icon: <HardDrive size={14} />, keywords: ["cache", "node_modules"] },
  { id: "gitRepos", label: "Git 仓库", group: "高级", icon: <GitBranch size={14} />, keywords: ["git", "repo"] },
  { id: "systemMonitor", label: "系统监控", group: "监控", icon: <Cpu size={14} />, keywords: ["cpu", "memory", "monitor"] },
  { id: "network", label: "网络检测", group: "监控", icon: <Wifi size={14} />, keywords: ["network", "wifi", "internet"] },
  { id: "localServices", label: "本地服务", group: "监控", icon: <Server size={14} />, keywords: ["service", "port", "process"] },
  { id: "healthCheck", label: "服务健康", group: "监控", icon: <Activity size={14} />, keywords: ["health", "check"] },
  { id: "startupManager", label: "开机启动", group: "监控", icon: <Power size={14} />, keywords: ["startup", "launchd", "autostart"] },
  { id: "dockerManager", label: "Docker", group: "监控", icon: <Container size={14} />, keywords: ["docker", "container"] },
  { id: "mcpManager", label: "MCP 服务器", group: "监控", icon: <Blocks size={14} />, keywords: ["mcp", "claude"] },
  { id: "systemUpdates", label: "系统更新", group: "监控", icon: <Download size={14} />, keywords: ["update", "brew"] },
  { id: "privacyAudit", label: "隐私权限", group: "监控", icon: <Shield size={14} />, keywords: ["privacy", "tcc", "permission"] },
  { id: "proxyInspector", label: "代理配置", group: "监控", icon: <Globe size={14} />, keywords: ["proxy", "clash", "vpn"] },
  { id: "sshManager", label: "SSH", group: "监控", icon: <Key size={14} />, keywords: ["ssh", "key", "pem"] },
  { id: "cronManager", label: "定时任务", group: "监控", icon: <Clock size={14} />, keywords: ["cron", "schedule", "launchd"] },
  { id: "bedrockUsage", label: "Bedrock 用量", group: "监控", icon: <DollarSign size={14} />, keywords: ["bedrock", "aws", "cost", "billing"] },
  { id: "privacyGuard", label: "隐私守卫", group: "监控", icon: <Eye size={14} />, keywords: ["privacy", "guard"] },
];

function App() {
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  // R421: command palette open state
  const [paletteOpen, setPaletteOpen] = useState(false);
  useGlobalBackendEvents();

  // R421: Cmd+K / Ctrl+K 全局打开 palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 注意: 输入框聚焦时仍允许触发, 因为 Cmd+K 是公认的全局快捷键
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSelect={setActiveTab}
        items={COMMAND_ITEMS}
      />
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="flex-1 overflow-hidden relative">
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "dashboard" ? "" : "hidden"}`}>
          <Dashboard onNavigate={setActiveTab} />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "systemClean" ? "" : "hidden"}`}>
          <SystemClean />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "largeFiles" ? "" : "hidden"}`}>
          <LargeFiles />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "duplicates" ? "" : "hidden"}`}>
          <Duplicates />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "similarPhotos" ? "" : "hidden"}`}>
          <SimilarPhotos />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "browserPrivacy" ? "" : "hidden"}`}>
          <BrowserPrivacy />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "appUninstall" ? "" : "hidden"}`}>
          <AppUninstall />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "systemMonitor" ? "" : "hidden"}`}>
          <SystemMonitor />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "network" ? "" : "hidden"}`}>
          <NetworkView />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "privacyGuard" ? "" : "hidden"}`}>
          <PrivacyGuard />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "deepClean" ? "" : "hidden"}`}>
          <DeepClean />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "devProjects" ? "" : "hidden"}`}>
          <DevProjects />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "localServices" ? "" : "hidden"}`}>
          <LocalServices />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "healthCheck" ? "" : "hidden"}`}>
          <HealthCheckPage />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "startupManager" ? "" : "hidden"}`}>
          <StartupManager />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "dockerManager" ? "" : "hidden"}`}>
          <DockerManager />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "mcpManager" ? "" : "hidden"}`}>
          <MCPManager />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "systemUpdates" ? "" : "hidden"}`}>
          <SystemUpdates />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "privacyAudit" ? "" : "hidden"}`}>
          <PrivacyAudit />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "proxyInspector" ? "" : "hidden"}`}>
          <ProxyInspector />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "sshManager" ? "" : "hidden"}`}>
          <SSHManagerPage />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "bedrockUsage" ? "" : "hidden"}`}>
          <BedrockUsagePage />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "cronManager" ? "" : "hidden"}`}>
          <CronManager />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "devCaches" ? "" : "hidden"}`}>
          <DevCaches />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "gitRepos" ? "" : "hidden"}`}>
          <GitReposPage />
        </div>
      </div>
    </div>
  );
}

export default App;
