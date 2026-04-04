import type { Tab } from "../App";
import {
  Copy, Image, Globe, AppWindow, Cpu, Wifi, Eye,
} from "lucide-react";

const tabMeta: Record<string, { icon: React.ReactNode; label: string }> = {
  duplicates: { icon: <Copy size={48} />, label: "重复文件" },
  similarPhotos: { icon: <Image size={48} />, label: "相似照片" },
  browserPrivacy: { icon: <Globe size={48} />, label: "浏览器隐私" },
  appUninstall: { icon: <AppWindow size={48} />, label: "应用卸载" },
  systemMonitor: { icon: <Cpu size={48} />, label: "系统监控" },
  network: { icon: <Wifi size={48} />, label: "网络检测" },
  privacyGuard: { icon: <Eye size={48} />, label: "隐私守卫" },
};

export function Placeholder({ tab }: { tab: Tab }) {
  const meta = tabMeta[tab] || { icon: null, label: tab };
  return (
    <div className="flex flex-col items-center justify-center h-full gap-3">
      <div className="text-gray-200">{meta.icon}</div>
      <h2 className="text-lg font-medium text-gray-400">{meta.label}</h2>
      <p className="text-xs text-gray-300">即将推出</p>
    </div>
  );
}
