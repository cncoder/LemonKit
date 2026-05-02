import { useState } from "react";
import { Sidebar } from "./components/Sidebar";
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

function App() {
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  useGlobalBackendEvents();

  return (
    <div className="flex h-screen w-screen overflow-hidden">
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
