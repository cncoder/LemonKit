import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { Camera, Mic, Shield, Eye, RefreshCw } from "lucide-react";

interface PrivacyStatus {
  camera_in_use: boolean;
  camera_app: string;
  microphone_in_use: boolean;
  microphone_app: string;
  screen_recording_apps: string[];
  location_apps: string[];
}

function StatusIndicator({
  active,
  label,
  app,
  icon,
}: {
  active: boolean;
  label: string;
  app: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 py-1">
      {/* Big status dot */}
      <div className="relative shrink-0">
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
            active
              ? "bg-red-100 text-red-500"
              : "bg-green-100 text-green-500"
          }`}
        >
          {icon}
        </div>
        {/* Status dot */}
        <div
          className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${
            active ? "bg-red-500 animate-pulse" : "bg-green-400"
          }`}
        />
      </div>

      {/* Label */}
      <div className="flex-1">
        <div className="text-[13px] font-semibold text-gray-800">{label}</div>
        <div className={`text-xs mt-0.5 ${active ? "text-red-500 font-medium" : "text-gray-400"}`}>
          {active ? (app ? `正在使用 · ${app}` : "正在使用") : "未使用"}
        </div>
      </div>

      {/* Status badge */}
      <div
        className={`px-3 py-1 rounded-full text-xs font-semibold ${
          active
            ? "bg-red-100 text-red-600"
            : "bg-green-100 text-green-600"
        }`}
      >
        {active ? "占用中" : "安全"}
      </div>
    </div>
  );
}

export function PrivacyGuard() {
  const [status, setStatus] = useState<PrivacyStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [lastCheck, setLastCheck] = useState<Date | null>(null);

  const check = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<PrivacyStatus>("get_privacy_status");
      setStatus(result);
      setLastCheck(new Date());
    } catch (e) {
      console.error("Failed to check privacy status:", e);
    }
    setLoading(false);
  }, []);

  // Auto-refresh every 2 seconds
  useEffect(() => {
    check();
    const timer = setInterval(check, 2000);
    return () => clearInterval(timer);
  }, [check]);

  const anyRisk = status && (status.camera_in_use || status.microphone_in_use);

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">隐私守卫</h1>
          <p className="text-sm text-gray-400">
            实时监控摄像头与麦克风 · 每 2 秒检测
            {lastCheck && (
              <span className="ml-1">
                · {lastCheck.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            )}
          </p>
        </div>
        <GradientButton onClick={check} disabled={loading} variant="green">
          <div className="flex items-center gap-1.5">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            检测
          </div>
        </GradientButton>
      </div>

      {/* Overall status banner */}
      {status && (
        <div
          className={`flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium ${
            anyRisk
              ? "bg-red-50 text-red-700"
              : "bg-green-50 text-green-700"
          }`}
        >
          {anyRisk ? (
            <Eye size={15} className="text-red-500 shrink-0" />
          ) : (
            <Shield size={15} className="text-green-500 shrink-0" />
          )}
          {anyRisk
            ? "检测到设备正在被访问，请注意隐私安全"
            : "一切正常，未检测到摄像头或麦克风访问"}
        </div>
      )}

      {/* Camera & Microphone */}
      {status && (
        <GlassCard>
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-4">
            <Shield size={15} className="text-green-400" />
            设备访问状态
          </div>
          <div className="space-y-3">
            <StatusIndicator
              active={status.camera_in_use}
              label="摄像头"
              app={status.camera_app}
              icon={<Camera size={20} />}
            />
            <div className="border-t border-black/[0.04]" />
            <StatusIndicator
              active={status.microphone_in_use}
              label="麦克风"
              app={status.microphone_app}
              icon={<Mic size={20} />}
            />
          </div>
        </GlassCard>
      )}

      {/* Screen recording apps */}
      {status && status.screen_recording_apps.length > 0 && (
        <GlassCard>
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 mb-3">
            <Eye size={15} className="text-orange-400" />
            录屏权限
          </div>
          <div className="space-y-1.5">
            {status.screen_recording_apps.map((app) => (
              <div key={app} className="flex items-center justify-between">
                <span className="text-[13px] text-gray-700">{app}</span>
                <span className="text-xs px-2 py-0.5 bg-orange-100 text-orange-600 rounded-full font-medium">
                  录屏权限
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Tips */}
      <GlassCard className="bg-gray-50/60">
        <div className="flex items-start gap-3">
          <Shield size={14} className="text-gray-400 mt-0.5 shrink-0" />
          <div className="text-xs text-gray-400 leading-relaxed">
            如发现未知应用访问摄像头或麦克风，可前往「系统设置 → 隐私与安全性」撤销权限。
          </div>
        </div>
      </GlassCard>

      {/* Loading state */}
      {!status && loading && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在检测隐私状态...</span>
          </div>
        </GlassCard>
      )}
    </div>
  );
}
