import { useEffect, useRef, useState } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { motion, useSpring, useTransform } from "framer-motion";
import { GlassCard } from "../components/GlassCard";
import { StatCard } from "../components/StatCard";
import { GradientButton } from "../components/GradientButton";
import { formatSize } from "../lib/format";
import { Cpu, MemoryStick, HardDrive, Monitor, RefreshCw, Activity } from "lucide-react";

// R+ 智能进程名缩短: 保留有信息量的部分
//   "com.apple.Virtualization.VirtualMachine.xpc..." → "Virtualization.VirtualMachine"
//   "Lark Helper (Renderer)" → 保留全名 (≤28 字)
//   "/Applications/Lark.app/.../Helpers/Lark Helper" → "Lark Helper"
function smartTruncate(name: string, maxChars = 28): string {
  if (name.length <= maxChars) return name;
  // 路径形式: 取 basename
  if (name.includes("/")) {
    const tail = name.split("/").filter(Boolean).pop() || name;
    if (tail.length <= maxChars) return tail;
    name = tail;
  }
  // 反向 dot-separated (com.apple.X.Y.Z): 取后两段
  if (name.includes(".") && /^(com|net|org|io|jp|us|apac|global|ai)\./.test(name)) {
    const parts = name.split(".");
    const tail = parts.slice(-2).join(".");
    if (tail.length <= maxChars) return tail;
  }
  // 最后兜底: 保头 + 中间省略 + 保尾
  const half = Math.floor((maxChars - 3) / 2);
  return name.slice(0, half) + "…" + name.slice(-half);
}

interface TopProcess {
  pid: number;
  name: string;
  cpu_percent: number;
  memory_bytes: number;
  memory_display: string;
}

interface SystemInfo {
  cpu_usage: number;
  cpu_count: number;
  per_core_usage: number[];
  memory_total: number;
  memory_used: number;
  memory_percent: number;
  disk_total: number;
  disk_free: number;
  disk_percent: number;
  hostname: string;
  os_version: string;
  cpu_brand: string;
  top_cpu: TopProcess[];
  top_memory: TopProcess[];
}

// Animated number that smoothly transitions to new values
function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
}) {
  const spring = useSpring(value, { stiffness: 80, damping: 20 });
  const display = useTransform(spring, (v) => `${v.toFixed(decimals)}${suffix}`);

  useEffect(() => {
    spring.set(value);
  }, [value, spring]);

  return <motion.span>{display}</motion.span>;
}

// Radial ring showing a percentage (SVG-based)
function UsageRing({
  percent,
  size = 96,
  stroke = 8,
  gradient,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  gradient: { start: string; end: string; id: string };
}) {
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (percent / 100) * circumference;

  return (
    <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
      <defs>
        <linearGradient id={gradient.id} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={gradient.start} />
          <stop offset="100%" stopColor={gradient.end} />
        </linearGradient>
      </defs>
      {/* Track */}
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="rgba(0,0,0,0.06)"
        strokeWidth={stroke}
      />
      {/* Progress */}
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={`url(#${gradient.id})`}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        initial={{ strokeDashoffset: circumference }}
        animate={{ strokeDashoffset: offset }}
        transition={{ duration: 0.6, ease: "easeOut" }}
      />
    </svg>
  );
}

// Thin horizontal bar for per-core CPU usage
function CoreBar({ usage, index }: { usage: number; index: number }) {
  const color =
    usage > 80
      ? "bg-gradient-to-r from-red-400 to-red-500"
      : usage > 50
        ? "bg-gradient-to-r from-orange-400 to-amber-400"
        : "bg-gradient-to-r from-green-400 to-emerald-400";

  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] text-gray-400 w-5 shrink-0 text-right">
        {index}
      </span>
      <div className="flex-1 h-1.5 bg-black/[0.06] rounded-full overflow-hidden">
        <motion.div
          className={`h-full rounded-full ${color}`}
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, usage)}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
      <span className="text-[10px] text-gray-400 w-7 shrink-0">
        {usage.toFixed(0)}%
      </span>
    </div>
  );
}

export function SystemMonitor() {
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function fetchInfo() {
    try {
      const info = await invoke<SystemInfo>("get_system_info");
      setSysInfo(info);
    } catch (e) {
      toastError("系统监控加载失败", e);
    } finally {
      setLoading(false);
    }
  }

  // Start / stop the 2-second polling loop
  useEffect(() => {
    fetchInfo();

    if (!paused) {
      intervalRef.current = setInterval(fetchInfo, 2000);
    }

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [paused]);

  const diskUsed = sysInfo ? sysInfo.disk_total - sysInfo.disk_free : 0;

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">系统监控</h1>
          <p className="text-sm text-gray-400">
            {sysInfo
              ? `${sysInfo.hostname} · ${sysInfo.os_version}`
              : "加载中..."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Live indicator */}
          {!paused && (
            <div className="flex items-center gap-1.5 text-xs text-gray-400">
              <motion.span
                className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block"
                animate={{ opacity: [1, 0.3, 1] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
              />
              实时
            </div>
          )}
          <GradientButton
            onClick={() => setPaused((p) => !p)}
            variant={paused ? "green" : "blue"}
            size="sm"
          >
            <div className="flex items-center gap-1.5">
              <Activity size={12} />
              {paused ? "继续" : "暂停"}
            </div>
          </GradientButton>
          <GradientButton onClick={fetchInfo} disabled={loading} size="sm">
            <div className="flex items-center gap-1.5">
              <RefreshCw size={12} />
              刷新
            </div>
          </GradientButton>
        </div>
      </div>

      {/* Top stat cards */}
      {sysInfo && (
        <div className="flex gap-3">
          <StatCard
            title="CPU"
            value={`${sysInfo.cpu_usage.toFixed(0)}%`}
            subtitle={`${sysInfo.cpu_count} 核 · ${sysInfo.cpu_brand.split(" ").slice(0, 3).join(" ")}`}
            icon={<Cpu size={11} />}
            gradient="from-cyan-500 to-blue-500"
          />
          <StatCard
            title="内存"
            value={formatSize(sysInfo.memory_used)}
            subtitle={`/ ${formatSize(sysInfo.memory_total)} · ${sysInfo.memory_percent.toFixed(0)}%`}
            icon={<MemoryStick size={11} />}
            gradient="from-purple-500 to-indigo-500"
          />
          <StatCard
            title="磁盘可用"
            value={formatSize(sysInfo.disk_free)}
            subtitle={`已用 ${sysInfo.disk_percent.toFixed(0)}%`}
            icon={<HardDrive size={11} />}
            gradient="from-orange-500 to-red-500"
          />
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !sysInfo && (
        <GlassCard>
          <div className="flex items-center gap-3 py-4">
            <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在读取系统信息...</span>
          </div>
        </GlassCard>
      )}

      {sysInfo && (
        <>
          {/* CPU + Memory rings */}
          <div className="flex gap-3">
            {/* CPU ring */}
            <GlassCard className="flex-1">
              <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
                <Cpu size={11} />
                <span>CPU 使用率</span>
              </div>
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  <UsageRing
                    percent={sysInfo.cpu_usage}
                    gradient={{ id: "cpu-grad", start: "#22d3ee", end: "#3b82f6" }}
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-lg font-extrabold text-gray-800">
                      <AnimatedNumber value={sysInfo.cpu_usage} decimals={0} suffix="%" />
                    </span>
                  </div>
                </div>
                <div className="flex-1 space-y-1 min-w-0">
                  <div className="text-xs text-gray-500 font-medium mb-2">{sysInfo.cpu_brand}</div>
                  <div className="flex gap-3 text-[11px] text-gray-400">
                    <span>{sysInfo.cpu_count} 核心</span>
                    <span className={sysInfo.cpu_usage > 80 ? "text-red-500" : sysInfo.cpu_usage > 50 ? "text-orange-500" : "text-green-500"}>
                      {sysInfo.cpu_usage > 80 ? "高负载" : sysInfo.cpu_usage > 50 ? "中等" : "正常"}
                    </span>
                  </div>
                </div>
              </div>
            </GlassCard>

            {/* Memory ring */}
            <GlassCard className="flex-1">
              <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
                <MemoryStick size={11} />
                <span>内存使用</span>
              </div>
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  <UsageRing
                    percent={sysInfo.memory_percent}
                    gradient={{ id: "mem-grad", start: "#a78bfa", end: "#6366f1" }}
                  />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-lg font-extrabold text-gray-800">
                      <AnimatedNumber value={sysInfo.memory_percent} decimals={0} suffix="%" />
                    </span>
                  </div>
                </div>
                <div className="flex-1 space-y-1 min-w-0">
                  <div className="text-[11px] text-gray-500">
                    已用 <span className="font-semibold text-gray-700">{formatSize(sysInfo.memory_used)}</span>
                  </div>
                  <div className="text-[11px] text-gray-400">
                    共 {formatSize(sysInfo.memory_total)}
                  </div>
                  <div className="text-[11px] text-gray-400">
                    可用 {formatSize(sysInfo.memory_total - sysInfo.memory_used)}
                  </div>
                </div>
              </div>
            </GlassCard>
          </div>

          {/* Disk usage bar */}
          <GlassCard>
            <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
              <HardDrive size={11} />
              <span>磁盘使用</span>
            </div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-gray-700">
                {formatSize(diskUsed)} 已用
              </span>
              <span className="text-xs text-gray-400">
                共 {formatSize(sysInfo.disk_total)} · 可用 {formatSize(sysInfo.disk_free)}
              </span>
            </div>
            <div className="h-2.5 bg-black/[0.06] rounded-full overflow-hidden">
              <motion.div
                className={`h-full rounded-full ${
                  sysInfo.disk_percent > 90
                    ? "bg-gradient-to-r from-red-400 to-red-500"
                    : sysInfo.disk_percent > 75
                      ? "bg-gradient-to-r from-orange-400 to-red-400"
                      : "bg-gradient-to-r from-blue-400 to-cyan-400"
                }`}
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(100, sysInfo.disk_percent)}%` }}
                transition={{ duration: 0.6, ease: "easeOut" }}
              />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-[10px] text-gray-400">0%</span>
              <span
                className={`text-[11px] font-semibold ${
                  sysInfo.disk_percent > 90
                    ? "text-red-500"
                    : sysInfo.disk_percent > 75
                      ? "text-orange-500"
                      : "text-blue-500"
                }`}
              >
                <AnimatedNumber value={sysInfo.disk_percent} decimals={1} suffix="%" />
              </span>
              <span className="text-[10px] text-gray-400">100%</span>
            </div>
          </GlassCard>

          {/* Per-core CPU bars */}
          {sysInfo.per_core_usage.length > 0 && (
            <GlassCard>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider">
                  <Monitor size={11} />
                  <span>每核心使用率</span>
                </div>
                <div className="flex items-center gap-3 text-[10px]">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-green-400 inline-block" />
                    正常
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" />
                    中等
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-red-400 inline-block" />
                    高负载
                  </span>
                </div>
              </div>
              <div
                className={`grid gap-1.5 ${
                  sysInfo.per_core_usage.length > 8 ? "grid-cols-2" : "grid-cols-1"
                }`}
              >
                {sysInfo.per_core_usage.map((usage, i) => (
                  <CoreBar key={i} usage={usage} index={i} />
                ))}
              </div>
            </GlassCard>
          )}

          {/* System info footer */}
          <GlassCard>
            <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
              <Monitor size={11} />
              <span>系统信息</span>
            </div>
            <div className="grid grid-cols-2 gap-y-2 gap-x-4">
              {[
                { label: "主机名", value: sysInfo.hostname },
                { label: "系统版本", value: sysInfo.os_version },
                { label: "处理器", value: sysInfo.cpu_brand },
                { label: "CPU 核心", value: `${sysInfo.cpu_count} 核` },
                { label: "内存总量", value: formatSize(sysInfo.memory_total) },
                { label: "磁盘总量", value: formatSize(sysInfo.disk_total) },
              ].map(({ label, value }) => (
                <div key={label} className="flex flex-col">
                  <span className="text-[10px] text-gray-400">{label}</span>
                  <span className="text-xs font-medium text-gray-700 truncate">{value}</span>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Top Processes */}
          <div className="grid grid-cols-2 gap-4">
            {/* Top CPU */}
            <GlassCard>
              <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
                <Cpu size={11} />
                <span>CPU 占用 Top</span>
              </div>
              {sysInfo.top_cpu.length === 0 ? (
                <div className="text-xs text-gray-400 py-2">暂无高 CPU 进程</div>
              ) : (
                <div className="space-y-1.5">
                  {sysInfo.top_cpu.map((proc, i) => (
                    <div key={proc.pid} className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-300 w-3 shrink-0">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-medium text-gray-700 truncate" title={proc.name}>{smartTruncate(proc.name)}</div>
                      </div>
                      <span className={`text-[11px] font-bold shrink-0 ${
                        proc.cpu_percent > 100 ? "text-red-500" : proc.cpu_percent > 50 ? "text-orange-500" : "text-green-500"
                      }`}>
                        {proc.cpu_percent.toFixed(0)}%
                      </span>
                      <span className="text-[10px] text-gray-400 w-14 text-right shrink-0">{proc.memory_display}</span>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>

            {/* Top Memory */}
            <GlassCard>
              <div className="flex items-center gap-1.5 text-gray-400 text-[10px] uppercase tracking-wider mb-3">
                <MemoryStick size={11} />
                <span>内存占用 Top</span>
              </div>
              {sysInfo.top_memory.length === 0 ? (
                <div className="text-xs text-gray-400 py-2">暂无高内存进程</div>
              ) : (
                <div className="space-y-1.5">
                  {sysInfo.top_memory.map((proc, i) => (
                    <div key={proc.pid} className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-300 w-3 shrink-0">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-medium text-gray-700 truncate" title={proc.name}>{smartTruncate(proc.name)}</div>
                      </div>
                      <div className="w-20 h-1.5 bg-gray-100 rounded-full overflow-hidden shrink-0">
                        <div
                          className={`h-full rounded-full ${
                            proc.memory_bytes > 1_073_741_824 ? "bg-red-400" : proc.memory_bytes > 500_000_000 ? "bg-orange-400" : "bg-purple-400"
                          }`}
                          style={{ width: `${Math.min(100, (proc.memory_bytes / sysInfo.memory_total) * 100 * 10)}%` }}
                        />
                      </div>
                      <span className={`text-[11px] font-bold w-16 text-right shrink-0 ${
                        proc.memory_bytes > 1_073_741_824 ? "text-red-500" : proc.memory_bytes > 500_000_000 ? "text-orange-500" : "text-purple-500"
                      }`}>
                        {proc.memory_display}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          </div>
        </>
      )}
    </div>
  );
}
