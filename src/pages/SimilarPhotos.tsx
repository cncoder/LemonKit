import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { formatSize } from "../lib/format";
import {
  Image,
  Camera,
  Copy,
  Trash2,
  ChevronDown,
  ChevronUp,
  Shield,
  AlertTriangle,
} from "lucide-react";

interface PhotoItem {
  path: string;
  name: string;
  short_path: string;
  size_bytes: number;
  size_display: string;
  modified: number;
  is_keep: boolean;
}

interface PhotoGroup {
  group_id: number;
  group_type: "screenshot" | "similar_size";
  photos: PhotoItem[];
  total_size: number;
  total_size_display: string;
}

export function SimilarPhotos() {
  const [groups, setGroups] = useState<PhotoGroup[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const screenshotGroups = groups.filter((g) => g.group_type === "screenshot");
  const totalWasted = groups.reduce((s, g) => s + g.total_size, 0);
  const totalPhotos = groups.reduce((s, g) => s + g.photos.length, 0);

  async function scan() {
    setScanning(true);
    setError(null);
    try {
      const result = await invoke<PhotoGroup[]>("scan_similar_photos");
      setGroups(result);
    } catch (e: unknown) {
      setError(String(e));
    }
    setScanning(false);
  }

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">相似图片</h1>
          <p className="text-sm text-gray-400">
            扫描截图和相似尺寸图片，清理冗余文件
          </p>
        </div>
        <GradientButton onClick={scan} disabled={scanning} variant="green">
          <div className="flex items-center gap-1.5">
            <Image size={14} />
            {scanning ? "扫描中..." : "开始扫描"}
          </div>
        </GradientButton>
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
            title="可释放空间"
            value={formatSize(totalWasted)}
            icon={<Image size={11} />}
            gradient="from-orange-500 to-red-500"
          />
          <StatCard
            title="截图组"
            value={`${screenshotGroups.length}`}
            subtitle="组"
            icon={<Camera size={11} />}
            gradient="from-purple-500 to-pink-500"
          />
          <StatCard
            title="相似图片"
            value={`${totalPhotos}`}
            subtitle="张"
            icon={<Copy size={11} />}
            gradient="from-blue-500 to-indigo-500"
          />
        </div>
      )}

      {/* Scanning */}
      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-green-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">
              正在扫描桌面、下载、图片目录...
            </span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {!scanning && groups.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <Image size={36} className="text-green-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">尚未扫描</p>
          <p className="text-xs text-gray-400 mt-1">
            点击「开始扫描」查找截图和相似图片
          </p>
        </GlassCard>
      )}

      {/* Groups list */}
      {groups.map((group) => {
        const isExpanded = expandedId === group.group_id;
        const isScreenshot = group.group_type === "screenshot";
        const iconBg = isScreenshot
          ? "from-purple-400 to-pink-400"
          : "from-blue-400 to-indigo-400";
        const GroupIcon = isScreenshot ? Camera : Copy;

        return (
          <GlassCard key={group.group_id} className="!p-0 overflow-hidden">
            {/* Group header */}
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors"
              onClick={() =>
                setExpandedId(isExpanded ? null : group.group_id)
              }
            >
              <div
                className={`w-9 h-9 rounded-[10px] bg-gradient-to-br ${iconBg} flex items-center justify-center text-white mr-3 shrink-0`}
              >
                <GroupIcon size={16} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-semibold text-gray-800">
                  {group.photos[0]?.name}
                  <span className="ml-2 text-[11px] text-gray-400 font-normal">
                    {group.photos.length} 张
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                      isScreenshot
                        ? "bg-purple-50 text-purple-600"
                        : "bg-blue-50 text-blue-600"
                    }`}
                  >
                    {isScreenshot ? "截图" : "相似尺寸"}
                  </span>
                  <span className="text-[11px] text-gray-400">
                    共 {group.total_size_display}
                  </span>
                </div>
              </div>
              <div className="text-[13px] font-bold text-orange-500 mr-3">
                {group.total_size_display}
              </div>
              {isExpanded ? (
                <ChevronUp size={16} className="text-gray-400" />
              ) : (
                <ChevronDown size={16} className="text-gray-400" />
              )}
            </button>

            {/* Expanded photo list */}
            {isExpanded && (
              <div className="border-t border-black/[0.03]">
                {group.photos.map((photo, idx) => (
                  <div
                    key={idx}
                    className="flex items-center px-4 py-2.5 pl-16 border-b border-black/[0.02] last:border-b-0 hover:bg-black/[0.01]"
                  >
                    {photo.is_keep ? (
                      <Shield
                        size={14}
                        className="text-green-500 mr-2 shrink-0"
                      />
                    ) : (
                      <Trash2
                        size={14}
                        className="text-gray-300 mr-2 shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] text-gray-700 truncate">
                        {photo.name}
                      </div>
                      <div className="text-[11px] text-gray-400 truncate">
                        {photo.short_path}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-gray-400">
                        {photo.size_display}
                      </span>
                      {photo.is_keep ? (
                        <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full font-medium">
                          保留
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                          {isScreenshot ? "截图" : "相似"}
                        </span>
                      )}
                    </div>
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
