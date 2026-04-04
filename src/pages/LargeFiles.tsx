import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { formatSize } from "../lib/format";
import {
  Search, HardDrive, FileText, Film, Image, Music, Archive, File, FolderOpen, Trash2, Check,
} from "lucide-react";

interface LargeFile {
  path: string;
  name: string;
  size_bytes: number;
  size_display: string;
  parent: string;
  icon: string;
}

const iconMap: Record<string, React.ReactNode> = {
  film: <Film size={18} />,
  image: <Image size={18} />,
  music: <Music size={18} />,
  archive: <Archive size={18} />,
  "file-text": <FileText size={18} />,
  "app-window": <FileText size={18} />,
  file: <File size={18} />,
};

const minSizeOptions = [
  { label: "50 MB", value: 50 },
  { label: "100 MB", value: 100 },
  { label: "500 MB", value: 500 },
  { label: "1 GB", value: 1024 },
];

export function LargeFiles() {
  const [files, setFiles] = useState<LargeFile[]>([]);
  const [scanning, setScanning] = useState(false);
  const [minSize, setMinSize] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteResult, setDeleteResult] = useState<string | null>(null);

  const totalSize = files.reduce((s, f) => s + f.size_bytes, 0);
  const selectedSize = files.filter((_, i) => selected.has(i)).reduce((s, f) => s + f.size_bytes, 0);

  function toggleSelect(idx: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  }

  async function deleteSelected() {
    const paths = files.filter((_, i) => selected.has(i)).map((f) => f.path);
    if (paths.length === 0) return;
    if (!confirm(`确定删除 ${paths.length} 个文件吗？\n\n将移到 trashllm 回收目录（可恢复）。`)) return;
    setDeleting(true);
    try {
      const msg = await invoke<string>("move_to_trashllm", { paths });
      setDeleteResult(msg);
      setFiles((prev) => prev.filter((_, i) => !selected.has(i)));
      setSelected(new Set());
    } catch (e: any) {
      setError(String(e));
    }
    setDeleting(false);
  }

  async function scan() {
    setScanning(true);
    setError(null);
    try {
      const result = await invoke<LargeFile[]>("scan_large_files", { minSizeMb: minSize });
      setFiles(result);
    } catch (e: any) {
      setError(String(e));
    }
    setScanning(false);
  }

  function shortenPath(path: string): string {
    const home = path.match(/^\/Users\/[^/]+/)?.[0];
    if (home) return path.replace(home, "~");
    return path;
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">大文件扫描</h1>
          <p className="text-sm text-gray-400">查找占用空间的大文件</p>
        </div>
        <GradientButton variant="blue" onClick={scan} disabled={scanning}>
          <div className="flex items-center gap-1.5">
            <Search size={14} />
            {scanning ? "扫描中..." : "扫描"}
          </div>
        </GradientButton>
      </div>

      {/* Filters */}
      <GlassCard>
        <div className="flex items-center gap-4">
          <span className="text-xs text-gray-400">最小文件:</span>
          <div className="flex gap-1">
            {minSizeOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setMinSize(opt.value)}
                className={`px-3 py-1 rounded-lg text-xs transition-colors ${
                  minSize === opt.value
                    ? "bg-blue-500 text-white"
                    : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* Error */}
      {error && (
        <div className="px-4 py-3 bg-orange-50 rounded-xl text-sm text-gray-600">{error}</div>
      )}

      {/* Stats */}
      {files.length > 0 && (
        <div className="flex gap-3">
          <StatCard
            title="找到大文件"
            value={`${files.length} 个`}
            icon={<FileText size={11} />}
            gradient="from-blue-500 to-cyan-500"
          />
          <StatCard
            title="总占用"
            value={formatSize(totalSize)}
            icon={<HardDrive size={11} />}
            gradient="from-orange-500 to-red-500"
          />
        </div>
      )}

      {/* Scanning */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描大文件...</span>
          </div>
        </GlassCard>
      )}

      {/* Empty */}
      {!scanning && files.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Search size={36} className="text-blue-300 mb-3" />
          <p className="text-xs text-gray-400">点击「扫描」查找大文件</p>
        </GlassCard>
      )}

      {/* Delete result */}
      {deleteResult && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium">{deleteResult}</span>
        </div>
      )}

      {/* File list */}
      {files.length > 0 && (
        <GlassCard className="!p-0 overflow-hidden">
          {files.map((file, idx) => (
            <div
              key={idx}
              className="flex items-center px-4 py-2.5 border-b border-black/[0.03] last:border-b-0 hover:bg-black/[0.01] transition-colors"
            >
              <div className="text-blue-400 mr-3 shrink-0">
                {iconMap[file.icon] || <File size={18} />}
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-medium text-gray-800 truncate">{file.name}</div>
                <div className="text-[11px] text-gray-400 truncate">
                  {shortenPath(file.parent)}
                </div>
              </div>

              <div
                className={`text-[13px] font-bold mr-3 shrink-0 ${
                  file.size_bytes > 1_073_741_824 ? "text-red-500" : "text-orange-500"
                }`}
              >
                {file.size_display}
              </div>

              <button
                onClick={() => {
                  invoke("plugin:opener|reveal_item_in_dir", { path: file.path }).catch(() => {});
                }}
                className="text-gray-300 hover:text-gray-500 transition-colors shrink-0 mr-2"
                title="在 Finder 中显示"
              >
                <FolderOpen size={14} />
              </button>

              <button
                onClick={() => toggleSelect(idx)}
                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                  selected.has(idx)
                    ? "bg-gradient-to-br from-red-400 to-orange-400"
                    : "border-2 border-gray-200"
                }`}
              >
                {selected.has(idx) && <Check size={12} className="text-white" strokeWidth={3} />}
              </button>
            </div>
          ))}
        </GlassCard>
      )}

      {/* Action bar */}
      {selected.size > 0 && (
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-gray-400">
            已选 {selected.size} 个 · {formatSize(selectedSize)}
          </span>
          <button onClick={() => setSelected(new Set())} className="text-xs text-gray-400 hover:text-gray-600">
            取消全选
          </button>
          <GradientButton variant="red" onClick={deleteSelected} disabled={deleting}>
            <div className="flex items-center gap-1.5">
              <Trash2 size={14} />
              {deleting ? "删除中..." : `删除 ${formatSize(selectedSize)}`}
            </div>
          </GradientButton>
        </div>
      )}
    </div>
  );
}
