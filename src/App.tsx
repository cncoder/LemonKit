import { useState } from "react";
import { Sidebar } from "./components/Sidebar";
import { Dashboard } from "./pages/Dashboard";
import { SystemClean } from "./pages/SystemClean";
import { LargeFiles } from "./pages/LargeFiles";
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

function App() {
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");

  const renderPage = () => {
    switch (activeTab) {
      case "dashboard":
        return <Dashboard onNavigate={setActiveTab} />;
      case "systemClean":
        return <SystemClean />;
      case "largeFiles":
        return <LargeFiles />;
      default:
        return <Placeholder tab={activeTab} />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <div className="flex-1 overflow-y-auto content-bg">{renderPage()}</div>
    </div>
  );
}

export default App;
