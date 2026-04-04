import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { formatSize } from "../lib/format";
import {
  Search, Copy, AlertTriangle, Trash2, ChevronDown, ChevronUp, FolderOpen, Shield,
} from "lucide-react";

interface DuplicateFile {
  path: string;
  name: string;
  short_path: string;
  is_keep: boolean;
}

interface DuplicateGroup {
  hash: string;
  file_size: number;
  size_display: string;
  files: DuplicateFile[];
  wasted_bytes: number;
  wasted_display: string;
}

export function Duplicates() {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [minSizeMB, setMinSizeMB] = useState(1);

  const totalWasted = groups.reduce((s, g) => s + g.wasted_bytes, 0);
  const totalGroups = groups.length;
  const totalFiles = groups.reduce((s, g) => s + g.files.length, 0);

  async function scan() {
    setScanning(true);
    setError(null);
    try {
      const home = "~";
      const result = await invoke<DuplicateGroup[]>("find_duplicates", {
        root: home,
        minSizeMb: minSizeMB,
      });
      setGroups(result);
    } catch (e: any) {
      setError(String(e));
    }
    setScanning(false);
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">重复文件</h1>
          <p className="text-sm text-gray-400">查找并清理重复的文件副本</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={minSizeMB}
            onChange={(e) => setMinSizeMB(Number(e.target.value))}
            className="text-xs bg-white/60 border border-gray-200 rounded-lg px-2 py-1.5 text-gray-600"
          >
            <option value={0.1}>100 KB+</option>
            <option value={1}>1 MB+</option>
            <option value={10}>10 MB+</option>
            <option value={50}>50 MB+</option>
            <option value={100}>100 MB+</option>
          </select>
          <GradientButton onClick={scan} disabled={scanning} variant="green">
            <div className="flex items-center gap-1.5">
              <Search size={14} />
              {scanning ? "扫描中..." : "开始扫描"}
            </div>
          </GradientButton>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 px-4 py-3 bg-orange-50 rounded-xl text-sm">
          <AlertTriangle size={16} className="text-orange-500" />
          <span className="text-gray-600">{error}</span>
        </div>
      )}

      {/* Stats */}
      {groups.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="浪费空间"
            value={formatSize(totalWasted)}
            icon={<Copy size={11} />}
            gradient="from-orange-500 to-red-500"
          />
          <StatCard
            title="重复组"
            value={`${totalGroups}`}
            subtitle="组"
            icon={<Copy size={11} />}
            gradient="from-green-500 to-emerald-500"
          />
          <StatCard
            title="重复文件"
            value={`${totalFiles}`}
            subtitle="个"
            icon={<Trash2 size={11} />}
            gradient="from-blue-500 to-indigo-500"
          />
        </div>
      )}

      {/* Scanning */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描重复文件（可能需要几分钟）...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {!scanning && groups.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Copy size={36} className="text-green-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">没有发现重复文件</p>
          <p className="text-xs text-gray-400 mt-1">点击「开始扫描」查找重复文件</p>
        </GlassCard>
      )}

      {/* Groups list */}
      {groups.map((group) => {
        const isExpanded = expandedHash === group.hash;
        return (
          <GlassCard key={group.hash} className="!p-0 overflow-hidden">
            {/* Group header */}
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() => setExpandedHash(isExpanded ? null : group.hash)}
            >
              <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-green-400 to-emerald-400 flex items-center justify-center text-white mr-3 shrink-0">
                <Copy size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800">
                  {group.files[0]?.name}
                  <span className="ml-2 text-[11px] text-gray-400 font-normal">
                    {group.files.length} 个副本
                  </span>
                </div>
                <div className="text-[11px] text-gray-400">
                  每个 {group.size_display} · 浪费 {group.wasted_display}
                </div>
              </div>
              <div className="text-[13px] font-bold text-orange-500 mr-3">
                {group.wasted_display}
              </div>
              {isExpanded ? (
                <ChevronUp size={16} className="text-gray-400" />
              ) : (
                <ChevronDown size={16} className="text-gray-400" />
              )}
            </button>

            {/* Expanded file list */}
            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {group.files.map((file, idx) => (
                  <div
                    key={idx}
                    className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]"
                  >
                    {file.is_keep ? (
                      <Shield size={14} className="text-green-500 mr-2 shrink-0" />
                    ) : (
                      <Trash2 size={14} className="text-gray-300 mr-2 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] text-gray-700 truncate">{file.name}</div>
                      <div className="text-[11px] text-gray-400 truncate">{file.short_path}</div>
                    </div>
                    {file.is_keep && (
                      <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium">
                        保留
                      </span>
                    )}
                    <button
                      onClick={() => invoke("plugin:opener|open_path", { path: file.path.replace(/\/[^/]+$/, "") })}
                      className="ml-2 p-1 text-gray-400 hover:text-gray-600"
                      title="在 Finder 中显示"
                    >
                      <FolderOpen size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        );
      })}
    </div>
  );
}
