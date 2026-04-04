import { useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { SystemClean } from "./pages/SystemClean";
import { LargeFiles } from "./pages/LargeFiles";
import { Duplicates } from "./pages/Duplicates";
import { BrowserPrivacy } from "./pages/BrowserPrivacy";
import { AppUninstall } from "./pages/AppUninstall";
import { Placeholder } from "./pages/Placeholder";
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
  | "privacyGuard";

// 已实现的 tab，保持挂载不卸载
const persistedTabs = [
  "dashboard", "systemClean", "largeFiles",
  "duplicates", "browserPrivacy", "appUninstall",
] as const;

function App() {
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="flex-1 overflow-hidden relative">
        {/* 已实现的 tab 始终挂载，用 display 控制可见性 */}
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
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "browserPrivacy" ? "" : "hidden"}`}>
          <BrowserPrivacy />
        </div>
        <div className={`absolute inset-0 overflow-y-auto content-bg ${activeTab === "appUninstall" ? "" : "hidden"}`}>
          <AppUninstall />
        </div>
        {/* 未实现的 tab 用 Placeholder */}
        {!persistedTabs.includes(activeTab as any) && (
          <div className="absolute inset-0 overflow-y-auto content-bg">
            <Placeholder tab={activeTab} />
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
