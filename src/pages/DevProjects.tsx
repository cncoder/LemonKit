import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { StatCard } from "../components/StatCard";
import { AIBadge, AIAdviceBox } from "../components/AIBadge";
import { formatSize } from "../lib/format";
import { AIAdvice } from "../lib/aiAdvice";
import {
  GitBranch, Search, Upload, Archive, Trash2, AlertTriangle, Check,
  RefreshCw, ShieldAlert, ShieldCheck, Shield, Package,
  Lock, Eye, EyeOff, ChevronDown, ChevronUp, Folder,
} from "lucide-react";

interface DevProject {
  key: string;
  path: string;
  name: string;
  size_bytes: number;
  size_display: string;
  build_artifact_bytes: number;
  build_artifact_display: string;
  is_git: boolean;
  has_remote: boolean;
  remote_url: string | null;
  branch: string | null;
  ahead: number;
  dirty: boolean;
  uncommitted_files: number;
  last_commit_date: string | null;
  last_modified_days: number;
  status: string;
  recommendation: string;
  sensitivity: string;
  finding_count: number;
}

interface SensitivityFinding {
  rule: string;
  file: string;
  line: number | null;
  secret_preview: string;
  verified: boolean;
  source: string;
  commit: string | null;
}

interface SensitivityReport {
  level: string;
  findings: SensitivityFinding[];
  scanner_used: string[];
  error: string | null;
}

interface ExtVolume {
  path: string;
  name: string;
  total_display: string;
  free_display: string;
  free_bytes: number;
}

const statusLabels: Record<string, { label: string; color: string }> = {
  active: { label: "活跃开发中", color: "bg-green-50 text-green-700 border-green-200" },
  active_dirty: { label: "活跃（有未提交）", color: "bg-amber-50 text-amber-700 border-amber-200" },
  active_no_remote: { label: "活跃但未备份", color: "bg-orange-50 text-orange-700 border-orange-200" },
  active_unpushed: { label: "活跃有未推送", color: "bg-amber-50 text-amber-700 border-amber-200" },
  stale_not_git: { label: "非 git 老项目", color: "bg-gray-50 text-gray-600 border-gray-200" },
  stale_dirty: { label: "老项目有未提交", color: "bg-red-50 text-red-700 border-red-200" },
  stale_no_remote: { label: "老项目无备份", color: "bg-red-50 text-red-700 border-red-200" },
  stale_unpushed: { label: "老项目有未推送", color: "bg-orange-50 text-orange-700 border-orange-200" },
  stale_pushed: { label: "老项目已推送", color: "bg-green-50 text-green-700 border-green-200" },
};

const sensitivityIcons: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  critical: { icon: <ShieldAlert size={12} />, color: "bg-red-500 text-white", label: "危险" },
  high: { icon: <ShieldAlert size={12} />, color: "bg-orange-500 text-white", label: "高敏感" },
  medium: { icon: <Shield size={12} />, color: "bg-amber-100 text-amber-700", label: "中敏感" },
  clean: { icon: <ShieldCheck size={12} />, color: "bg-green-100 text-green-700", label: "清洁" },
  unscanned: { icon: <Shield size={12} />, color: "bg-gray-100 text-gray-500", label: "未扫描" },
};

export function DevProjects() {
  const [projects, setProjects] = useState<DevProject[]>([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionResult, setActionResult] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [aiMap, setAiMap] = useState<Map<string, AIAdvice>>(new Map());
  const [aiLoading, setAiLoading] = useState(false);
  const [sensReports, setSensReports] = useState<Map<string, SensitivityReport>>(new Map());
  const [scanningSens, setScanningSens] = useState<string | null>(null);
  const [extVolumes, setExtVolumes] = useState<ExtVolume[]>([]);
  const [selectedVolume, setSelectedVolume] = useState<string | null>(null);

  async function scan() {
    setScanning(true);
    setError(null);
    setActionResult(null);
    try {
      const [list, vols] = await Promise.all([
        invoke<DevProject[]>("scan_dev_projects"),
        invoke<ExtVolume[]>("list_external_volumes"),
      ]);
      // 备份优先级排序：stale_* 最优先 → 活跃项目最后
      const priorityOf = (s: string) => {
        if (s.startsWith("stale_")) return 0;
        if (s === "active_no_remote" || s === "active_unpushed") return 1;
        if (s === "active_dirty") return 2;
        return 3;
      };
      list.sort((a, b) => {
        const d = priorityOf(a.status) - priorityOf(b.status);
        return d !== 0 ? d : b.size_bytes - a.size_bytes;
      });
      setProjects(list);
      setExtVolumes(vols);
      if (vols.length > 0) setSelectedVolume(vols[0].path);
      if (list.length > 0) autoAnalyze(list);
    } catch (e) {
      setError(String(e));
    }
    setScanning(false);
  }

  async function autoAnalyze(list: DevProject[]) {
    setAiLoading(true);
    const aiItems = list.map((p) => ({
      key: p.key,
      name: p.name,
      path: p.path,
      size_bytes: p.size_bytes,
      is_git: p.is_git,
      has_remote: p.has_remote,
      ahead: p.ahead,
      dirty: p.dirty,
      last_modified_days: p.last_modified_days,
      status: p.status,
    }));
    const reqId = `dev_${Date.now()}`;
    const unlisteners: UnlistenFn[] = [];
    const batchUn = await listen<{ requestId: string; advice: AIAdvice[] }>("ai_advice:batch", (e) => {
      if (e.payload.requestId !== reqId) return;
      setAiMap((prev) => {
        const next = new Map(prev);
        e.payload.advice.forEach((a) => next.set(a.key, a));
        return next;
      });
    });
    unlisteners.push(batchUn);
    const doneUn = await listen<{ requestId: string }>("ai_advice:done", (e) => {
      if (e.payload.requestId !== reqId) return;
      setAiLoading(false);
      unlisteners.forEach((u) => u());
    });
    unlisteners.push(doneUn);
    invoke("get_ai_advice_stream", {
      requestId: reqId,
      adviceType: "dev_projects",
      items: aiItems,
    }).catch((e) => {
      console.error(e);
      setAiLoading(false);
      unlisteners.forEach((u) => u());
    });
  }

  async function scanSensitivity(proj: DevProject) {
    setScanningSens(proj.key);
    try {
      const report = await invoke<SensitivityReport>("scan_project_sensitivity", { projPath: proj.path });
      setSensReports((prev) => new Map(prev).set(proj.key, report));
      setProjects((prev) =>
        prev.map((p) =>
          p.key === proj.key ? { ...p, sensitivity: report.level, finding_count: report.findings.length } : p,
        ),
      );
    } catch (e) {
      setError(String(e));
    }
    setScanningSens(null);
  }

  async function pushToGithub(proj: DevProject, visibility: "private" | "public") {
    // 强制先扫描敏感度（如果没扫过）
    let current = sensReports.get(proj.key);
    if (!current) {
      await scanSensitivity(proj);
      current = sensReports.get(proj.key);
    }

    // 发现敏感：依等级给不同建议
    if (current && (current.level === "critical" || current.level === "high")) {
      const verifiedCount = current.findings.filter((f) => f.verified).length;
      const msg = [
        `⚠️ 发现 ${current.findings.length} 处敏感信息（等级：${current.level}）`,
        verifiedCount > 0 ? `其中 ${verifiedCount} 个为已验证有效的 API Key（最高风险）` : "",
        "",
        "建议处理方式：",
        visibility === "public"
          ? "  [1] 降级为 Private 推送（会强制执行）"
          : "  [1] 以 Private 推送（已选）",
        "  [2] 先清理敏感信息再推（建议使用 git filter-repo / BFG）",
        "  [3] 取消本次推送",
        "",
        "点确定：以 Private 推送（强制）",
        "点取消：中止，你先手动清理",
      ].filter(Boolean).join("\n");
      if (!confirm(msg)) return;
      visibility = "private"; // 强制降级
    }

    if (!confirm(`推送 ${proj.name} 到 GitHub？\n\n可见性：${visibility === "public" ? "公开" : "私有 🔒"}\n敏感度：${current?.level ?? "未扫描"}\n发现数：${current?.findings.length ?? 0}\n\n需要先执行：gh auth login`)) return;

    setActing(proj.key);
    try {
      const msg = await invoke<string>("push_project_to_github", { projPath: proj.path, visibility });
      setActionResult(msg);
      scan();
    } catch (e) {
      setError(String(e));
    }
    setActing(null);
  }

  async function cleanArtifacts(proj: DevProject) {
    if (!confirm(`清理 ${proj.name} 的构建产物？\n\n包括：node_modules / target / build / dist / .next / venv / __pycache__ 等\n\n可释放 ${proj.build_artifact_display}（可通过 npm/cargo install 重建）`)) return;
    setActing(proj.key);
    try {
      const msg = await invoke<string>("clean_project_artifacts", { projPath: proj.path });
      setActionResult(msg);
      scan();
    } catch (e) {
      setError(String(e));
    }
    setActing(null);
  }

  async function archiveToExt(proj: DevProject, deleteLocal: boolean) {
    if (!selectedVolume) {
      alert("请先选择外挂盘");
      return;
    }
    if (!confirm(`归档 ${proj.name} 到外挂盘？\n\n目标：${selectedVolume}/lemonkit_archives/\n${deleteLocal ? "归档后删除本地（移到 trashllm）" : "归档后保留本地"}\n\n构建产物会自动排除。`)) return;
    setActing(proj.key);
    try {
      const msg = await invoke<string>("archive_project", {
        projPath: proj.path,
        extDir: selectedVolume,
        deleteLocal,
      });
      setActionResult(msg);
      scan();
    } catch (e) {
      setError(String(e));
    }
    setActing(null);
  }

  useEffect(() => {
    scan();
  }, []);

  const totalSize = projects.reduce((s, p) => s + p.size_bytes, 0);
  const totalBuild = projects.reduce((s, p) => s + p.build_artifact_bytes, 0);
  const needBackup = projects.filter((p) => p.recommendation.includes("create_remote") || p.recommendation.includes("push")).length;
  const sensitive = projects.filter((p) => p.sensitivity === "critical" || p.sensitivity === "high").length;

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">开发项目 / 备份中心</h1>
          <p className="text-sm text-gray-400">Git 状态 · 敏感度扫描 · 一键 GitHub 备份 · 外挂盘归档</p>
        </div>
        <GradientButton onClick={scan} disabled={scanning} variant="purple">
          <div className="flex items-center gap-1.5">
            {scanning ? <RefreshCw size={14} className="animate-spin" /> : <Search size={14} />}
            {scanning ? "扫描中..." : "重新扫描"}
          </div>
        </GradientButton>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 bg-orange-50 rounded-xl text-sm">
          <AlertTriangle size={16} className="text-orange-500" />
          <span className="text-gray-600 whitespace-pre-wrap">{error}</span>
        </div>
      )}

      {actionResult && (
        <div className="flex items-center gap-2 px-4 py-3 bg-green-50 rounded-xl text-sm">
          <Check size={16} className="text-green-500" />
          <span className="text-gray-700 font-medium whitespace-pre-wrap">{actionResult}</span>
        </div>
      )}

      {projects.length > 0 && (
        <div className="grid grid-cols-4 gap-3">
          <StatCard title="项目总量" value={formatSize(totalSize)} icon={<Folder size={11} />} gradient="from-purple-500 to-pink-500" />
          <StatCard title="构建产物" value={formatSize(totalBuild)} icon={<Package size={11} />} gradient="from-orange-500 to-red-500" />
          <StatCard title="需备份" value={`${needBackup}`} subtitle="个" icon={<Upload size={11} />} gradient="from-blue-500 to-cyan-500" />
          <StatCard title="含敏感信息" value={`${sensitive}`} subtitle="个" icon={<ShieldAlert size={11} />} gradient="from-red-500 to-pink-500" />
        </div>
      )}

      {extVolumes.length > 0 && (
        <GlassCard className="!py-3 bg-gradient-to-r from-blue-50 to-cyan-50 border border-blue-100">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[13px] text-gray-700 font-medium">归档到外挂盘</span>
            <select
              value={selectedVolume ?? ""}
              onChange={(e) => setSelectedVolume(e.target.value)}
              className="text-xs bg-white border border-gray-200 rounded-lg px-2 py-1 text-gray-700"
            >
              {extVolumes.map((v) => (
                <option key={v.path} value={v.path}>
                  {v.name} — 可用 {v.free_display}
                </option>
              ))}
            </select>
          </div>
        </GlassCard>
      )}

      {aiLoading && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-purple-50 rounded-xl text-[12px] text-purple-700">
          <RefreshCw size={14} className="text-purple-500 animate-spin" />
          <span>Claude Opus 4.7 正在分析每个项目的备份优先级...</span>
        </div>
      )}

      {scanning && (
        <GlassCard>
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在扫描开发项目（查看 git 状态、大小、活跃度）...</span>
          </div>
        </GlassCard>
      )}

      {projects.map((proj) => {
        const isOpen = expanded === proj.key;
        const advice = aiMap.get(proj.key);
        const sens = sensitivityIcons[proj.sensitivity] ?? sensitivityIcons.unscanned;
        const statusStyle = statusLabels[proj.status] ?? { label: proj.status, color: "bg-gray-50 text-gray-600 border-gray-200" };
        const report = sensReports.get(proj.key);

        return (
          <GlassCard key={proj.key} className="!p-0 overflow-hidden">
            <button
              className="w-full flex items-center px-4 py-3 hover:bg-black/[0.01] transition-colors text-left"
              onClick={() => setExpanded(isOpen ? null : proj.key)}
            >
              <div className={`w-9 h-9 rounded-[10px] flex items-center justify-center text-white mr-3 shrink-0 bg-gradient-to-br ${proj.is_git ? "from-purple-400 to-indigo-400" : "from-gray-400 to-gray-500"}`}>
                {proj.is_git ? <GitBranch size={16} /> : <Folder size={16} />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-gray-800">{proj.name}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${statusStyle.color}`}>{statusStyle.label}</span>
                  <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-medium ${sens.color}`}>
                    {sens.icon}
                    {sens.label}
                    {proj.finding_count > 0 && <span>· {proj.finding_count}</span>}
                  </span>
                  {advice && <AIBadge action={advice.action} confidence={advice.confidence} reason={advice.reason} compact />}
                </div>
                <div className="text-[11px] text-gray-400 truncate mt-0.5">
                  {proj.path.replace(/^\/Users\/[^/]+/, "~")}
                  {proj.has_remote && proj.remote_url && <span className="ml-2 text-gray-300">· {proj.remote_url}</span>}
                </div>
                <div className="text-[11px] text-gray-500 mt-1 flex items-center gap-3 flex-wrap">
                  <span>{proj.size_display}</span>
                  {proj.build_artifact_bytes > 0 && (
                    <span className="text-orange-500">构建产物 {proj.build_artifact_display}</span>
                  )}
                  {proj.is_git && (
                    <span>
                      {proj.branch ?? "?"}
                      {proj.dirty && <span className="text-amber-600"> · {proj.uncommitted_files} 未提交</span>}
                      {proj.ahead > 0 && <span className="text-orange-600"> · ↑{proj.ahead} 未推送</span>}
                    </span>
                  )}
                  {proj.last_modified_days >= 0 && (
                    <span className={proj.last_modified_days < 30 ? "text-green-600" : "text-gray-400"}>
                      {proj.last_modified_days === 0 ? "今天" : `${proj.last_modified_days} 天前`}
                    </span>
                  )}
                </div>
              </div>
              {isOpen ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
            </button>

            {isOpen && (
              <div className="border-t border-black/[0.03] px-4 py-3 space-y-3">
                {advice && <AIAdviceBox reason={advice.reason} />}

                {/* Sensitivity scan */}
                <div className="flex items-center justify-between bg-gray-50 rounded-lg px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Shield size={14} className="text-gray-500" />
                    <span className="text-[12px] text-gray-700">敏感信息扫描</span>
                    {report && (
                      <span className="text-[11px] text-gray-400">
                        · {report.scanner_used.join("+")} · {report.findings.length} 个发现
                      </span>
                    )}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      scanSensitivity(proj);
                    }}
                    disabled={scanningSens === proj.key}
                    className="text-[11px] text-purple-600 bg-purple-50 border border-purple-200 px-2.5 py-1 rounded-full hover:bg-purple-100 disabled:opacity-50 flex items-center gap-1"
                  >
                    {scanningSens === proj.key ? <RefreshCw size={11} className="animate-spin" /> : <Search size={11} />}
                    {report ? "重新扫描" : "开始扫描"}
                  </button>
                </div>

                {report && report.findings.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-red-700 mb-1">
                      <ShieldAlert size={13} />
                      <span>发现 {report.findings.length} 处敏感信息（上限 20）</span>
                    </div>
                    {report.findings.slice(0, 8).map((f, i) => (
                      <div key={i} className="text-[11px] text-gray-700 flex items-center gap-2">
                        <span className="font-mono text-red-600">{f.rule}</span>
                        <span className="text-gray-400">·</span>
                        <span className="truncate flex-1">{f.file.replace(proj.path, ".")}{f.line ? `:${f.line}` : ""}</span>
                        {f.verified && <span className="text-[9px] bg-red-500 text-white px-1 rounded">已验证</span>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Actions */}
                <div className="flex flex-wrap gap-2">
                  {proj.is_git ? (
                    <>
                      <button
                        onClick={() => pushToGithub(proj, "private")}
                        disabled={acting === proj.key}
                        className="inline-flex items-center gap-1.5 text-[12px] text-white bg-gradient-to-r from-gray-700 to-gray-800 px-3 py-1.5 rounded-full hover:opacity-90 disabled:opacity-50"
                        title="创建 GitHub private repo 并推送"
                      >
                        {acting === proj.key ? <RefreshCw size={11} className="animate-spin" /> : <Lock size={11} />}
                        推送到 Private
                      </button>
                      <button
                        onClick={() => pushToGithub(proj, "public")}
                        disabled={acting === proj.key || proj.sensitivity === "critical" || proj.sensitivity === "high"}
                        className="inline-flex items-center gap-1.5 text-[12px] text-gray-700 bg-white border border-gray-300 px-3 py-1.5 rounded-full hover:bg-gray-50 disabled:opacity-40"
                        title={proj.sensitivity === "critical" || proj.sensitivity === "high" ? "敏感度过高，已禁用 public" : "推送为公开仓库"}
                      >
                        <Eye size={11} />
                        推送到 Public
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => pushToGithub(proj, "private")}
                      disabled={acting === proj.key}
                      className="inline-flex items-center gap-1.5 text-[12px] text-white bg-gradient-to-r from-purple-500 to-pink-500 px-3 py-1.5 rounded-full hover:opacity-90 disabled:opacity-50"
                    >
                      {acting === proj.key ? <RefreshCw size={11} className="animate-spin" /> : <Lock size={11} />}
                      建 Git 并推送到 GitHub (Private)
                    </button>
                  )}

                  {proj.build_artifact_bytes > 10_000_000 && (
                    <button
                      onClick={() => cleanArtifacts(proj)}
                      disabled={acting === proj.key}
                      className="inline-flex items-center gap-1.5 text-[12px] text-orange-700 bg-orange-50 border border-orange-200 px-3 py-1.5 rounded-full hover:bg-orange-100 disabled:opacity-50"
                    >
                      <Trash2 size={11} />
                      清理构建产物（释放 {proj.build_artifact_display}）
                    </button>
                  )}

                  {selectedVolume && (
                    <>
                      <button
                        onClick={() => archiveToExt(proj, false)}
                        disabled={acting === proj.key}
                        className="inline-flex items-center gap-1.5 text-[12px] text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-full hover:bg-blue-100 disabled:opacity-50"
                      >
                        <Archive size={11} />
                        归档到外挂盘
                      </button>
                      {proj.last_modified_days >= 30 && (
                        <button
                          onClick={() => archiveToExt(proj, true)}
                          disabled={acting === proj.key}
                          className="inline-flex items-center gap-1.5 text-[12px] text-red-700 bg-red-50 border border-red-200 px-3 py-1.5 rounded-full hover:bg-red-100 disabled:opacity-50"
                        >
                          <EyeOff size={11} />
                          归档并删除本地
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </GlassCard>
        );
      })}

      {!scanning && projects.length === 0 && (
        <GlassCard className="flex flex-col items-center py-8">
          <GitBranch size={36} className="text-purple-400 mb-3" />
          <p className="text-sm font-medium text-gray-700">没有找到开发项目</p>
          <p className="text-xs text-gray-400 mt-1">扫描路径：~/code ~/Documents ~/Projects ~/Developer 等</p>
        </GlassCard>
      )}
    </div>
  );
}
