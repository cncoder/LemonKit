import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Power, Trash2, AlertTriangle, Check } from "lucide-react";

interface StartupItem {
  kind: string;
  filename: string;
  path: string;
  label: string;
  program: string;
  program_args: string[];
  run_at_load: boolean;
  keep_alive: boolean;
  running_pid: number | null;
  issues: string[];
  system_level: boolean;
}

const ISSUE_LABELS: Record<string, string> = {
  program_missing: "可执行文件丢失",
  is_backup: "备份文件",
  duplicate_label: "Label 重复",
};

export function StartupManager() {
  const [items, setItems] = useState<StartupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  // R+ 默认隐藏 .bak 备份文件 — 用户视图干净, 仍可勾选查看
  const [showBackups, setShowBackups] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<StartupItem[]>("scan_startup_items");
      setItems(result);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    scan();
  }, [scan]);

  const act = async (cmd: string, plistPath: string) => {
    setBusy(true);
    try {
      const msg = await invoke<string>(cmd, { plistPath });
      console.log(msg);
      await scan();
    } catch (e) {
      alert(`操作失败: ${e}`);
    }
    setBusy(false);
  };

  const cleanBackups = async () => {
    if (!confirm("将所有 .bak / .old plist 移到 ~/Documents/trashllm/ 下？")) return;
    setBusy(true);
    try {
      const msgs = await invoke<string[]>("clean_backup_plists");
      alert(`已清理 ${msgs.length} 个备份:\n${msgs.join("\n")}`);
      await scan();
    } catch (e) {
      alert(`失败: ${e}`);
    }
    setBusy(false);
  };

  const allUserAgents = items.filter((i) => i.kind === "launch_agent" && !i.system_level);
  const allSystemAgents = items.filter((i) => i.kind === "launch_agent" && i.system_level);
  const userAgents = showBackups ? allUserAgents : allUserAgents.filter((i) => !i.issues.includes("is_backup"));
  const systemAgents = showBackups ? allSystemAgents : allSystemAgents.filter((i) => !i.issues.includes("is_backup"));
  const loginItems = items.filter((i) => i.kind === "login_item");
  const hiddenBackupCount = (allUserAgents.length - userAgents.length) + (allSystemAgents.length - systemAgents.length);
  const hasBackups = hiddenBackupCount > 0 || allUserAgents.some((i) => i.issues.includes("is_backup"));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">开机启动</h1>
          <p className="text-sm text-gray-500">
            管理 LaunchAgent 与登录项。删除走 trashllm 保护，不会直接 rm。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hiddenBackupCount > 0 && (
            <label className="text-xs text-gray-500 flex items-center gap-1 select-none">
              <input
                type="checkbox"
                checked={showBackups}
                onChange={(e) => setShowBackups(e.target.checked)}
              />
              显示备份 ({hiddenBackupCount})
            </label>
          )}
          {hasBackups && (
            <button
              onClick={cleanBackups}
              disabled={busy}
              className="text-sm px-3 py-1.5 rounded bg-amber-500 text-white hover:bg-amber-600 flex items-center gap-1"
            >
              <Trash2 size={14} /> 清理 .bak
            </button>
          )}
          <GradientButton onClick={scan} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            {loading ? "扫描中..." : "刷新"}
          </GradientButton>
        </div>
      </div>

      <section>
        <h2 className="text-sm font-semibold text-gray-600 mb-2">
          用户级 LaunchAgent（{userAgents.length}）
        </h2>
        <div className="space-y-2">
          {userAgents.map((item) => (
            <StartupCard key={item.path} item={item} onAct={act} busy={busy} />
          ))}
        </div>
      </section>

      {systemAgents.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            系统级 LaunchAgent（{systemAgents.length}） · 只读
          </h2>
          <div className="space-y-2">
            {systemAgents.map((item) => (
              <StartupCard key={item.path} item={item} onAct={act} busy={busy} />
            ))}
          </div>
        </section>
      )}

      {loginItems.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">
            登录项（{loginItems.length}）
          </h2>
          <div className="space-y-2">
            {loginItems.map((item) => (
              <GlassCard key={item.filename}>
                <div className="text-sm">{item.filename}</div>
                <div className="text-xs text-gray-400">由 macOS 系统偏好设置管理</div>
              </GlassCard>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function StartupCard({
  item,
  onAct,
  busy,
}: {
  item: StartupItem;
  onAct: (cmd: string, plistPath: string) => void;
  busy: boolean;
}) {
  const isRunning = item.running_pid !== null;
  const isBackup = item.issues.includes("is_backup");
  const isMissing = item.issues.includes("program_missing");

  return (
    <GlassCard className={isBackup ? "bg-amber-50" : isMissing ? "bg-red-50" : ""}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{item.label}</span>
            {isRunning && (
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                <Check size={10} /> 运行中 PID {item.running_pid}
              </span>
            )}
            {item.run_at_load && (
              <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">
                RunAtLoad
              </span>
            )}
            {item.keep_alive && (
              <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">
                KeepAlive
              </span>
            )}
            {item.issues.map((issue) => (
              <span
                key={issue}
                className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded flex items-center gap-0.5"
              >
                <AlertTriangle size={10} /> {ISSUE_LABELS[issue] || issue}
              </span>
            ))}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-mono truncate" title={item.filename}>
            {item.filename}
          </div>
          {item.program && (
            <div className="text-[11px] text-gray-400 mt-0.5 font-mono truncate" title={item.program}>
              → {item.program}
            </div>
          )}
        </div>
        {!item.system_level && (
          <div className="flex flex-col gap-1.5 shrink-0">
            {!isBackup && isRunning && (
              <button
                onClick={() => onAct("disable_launch_agent", item.path)}
                disabled={busy}
                className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-gray-500 text-white hover:bg-gray-600 disabled:opacity-50"
              >
                <Power size={12} /> 停用
              </button>
            )}
            {!isBackup && !isRunning && (
              <button
                onClick={() => onAct("enable_launch_agent", item.path)}
                disabled={busy}
                className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                <Power size={12} /> 启用
              </button>
            )}
            <button
              onClick={() => {
                if (confirm(`将 ${item.filename} 移至 trashllm？`)) {
                  onAct("trash_launch_agent", item.path);
                }
              }}
              disabled={busy}
              className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600 disabled:opacity-50"
            >
              <Trash2 size={12} /> 删除
            </button>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
