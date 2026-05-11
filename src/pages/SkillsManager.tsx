import { useState, useEffect, useCallback, useMemo } from "react";
import { openPath } from "@tauri-apps/plugin-opener";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { safeInvoke } from "../lib/safeInvoke";
import { RefreshCw, Sparkles, Search, FolderOpen, Clock, FileText } from "lucide-react";

interface Skill {
  source: "claude-code" | "openclaw";
  name: string;
  description: string;
  path: string;
  size_bytes: number;
  last_modified: string;
}

type ActiveSource = "claude-code" | "openclaw";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SourceBadge({ source }: { source: string }) {
  const isClaudeCode = source === "claude-code";
  return (
    <span
      className={
        isClaudeCode
          ? "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-purple-100 text-purple-700"
          : "text-[10px] px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-700"
      }
    >
      {isClaudeCode ? "Claude Code" : "OpenClaw"}
    </span>
  );
}

function SkillCard({ skill }: { skill: Skill }) {
  const handleOpen = useCallback(async () => {
    // Open the directory containing SKILL.md
    const dir = skill.path.replace(/\/SKILL\.md$/, "");
    try {
      await openPath(dir);
    } catch (e) {
      console.error("Failed to open path:", e);
    }
  }, [skill.path]);

  return (
    <GlassCard
      className="cursor-pointer hover:ring-1 hover:ring-purple-400/40 transition-all duration-150"
    >
      <div className="flex items-start justify-between gap-3" onClick={handleOpen}>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{skill.name}</span>
            <SourceBadge source={skill.source} />
          </div>
          {skill.description && (
            <p className="text-xs text-gray-500 mt-1 leading-relaxed line-clamp-2">
              {skill.description}
            </p>
          )}
          <div className="flex items-center gap-3 mt-2 text-[11px] text-gray-400">
            <span className="flex items-center gap-1">
              <Clock size={10} />
              {skill.last_modified}
            </span>
            <span className="flex items-center gap-1">
              <FileText size={10} />
              {formatBytes(skill.size_bytes)}
            </span>
          </div>
        </div>
        <button
          className="text-gray-400 hover:text-purple-500 transition-colors shrink-0 mt-0.5"
          title="打开目录"
          onClick={(e) => { e.stopPropagation(); handleOpen(); }}
        >
          <FolderOpen size={15} />
        </button>
      </div>
    </GlassCard>
  );
}

export function SkillsManager() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeSource, setActiveSource] = useState<ActiveSource>("claude-code");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await safeInvoke<Skill[]>("scan_skills", {}, { timeoutMs: 15_000 });
      setSkills(result);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const claudeCodeSkills = useMemo(
    () => skills.filter((s) => s.source === "claude-code"),
    [skills],
  );
  const openclawSkills = useMemo(
    () => skills.filter((s) => s.source === "openclaw"),
    [skills],
  );

  const currentSkills = activeSource === "claude-code" ? claudeCodeSkills : openclawSkills;

  const filtered = useMemo(() => {
    if (!query.trim()) return currentSkills;
    const q = query.toLowerCase();
    return currentSkills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q),
    );
  }, [currentSkills, query]);

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles size={22} className="text-purple-500" />
            Skills 整理
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Claude Code + OpenClaw 的 skills 目录（共 {skills.length} 个）
          </p>
        </div>
        <GradientButton onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          刷新
        </GradientButton>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-black/5 rounded-full p-1 w-fit">
        <button
          onClick={() => setActiveSource("claude-code")}
          className={[
            "px-4 py-1.5 rounded-full text-sm font-semibold transition-all duration-150",
            activeSource === "claude-code"
              ? "bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow"
              : "text-gray-500 hover:text-gray-700",
          ].join(" ")}
        >
          Claude Code ({claudeCodeSkills.length})
        </button>
        <button
          onClick={() => setActiveSource("openclaw")}
          className={[
            "px-4 py-1.5 rounded-full text-sm font-semibold transition-all duration-150",
            activeSource === "openclaw"
              ? "bg-gradient-to-r from-amber-400 to-orange-400 text-white shadow"
              : "text-gray-500 hover:text-gray-700",
          ].join(" ")}
        >
          OpenClaw ({openclawSkills.length})
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          placeholder="搜索 name / description…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full pl-8 pr-4 py-2 text-sm rounded-xl bg-black/5 border border-black/5 focus:outline-none focus:ring-2 focus:ring-purple-400/50 placeholder:text-gray-400"
        />
      </div>

      {/* Results count */}
      {query && (
        <p className="text-xs text-gray-400">
          找到 {filtered.length} / {currentSkills.length} 个 skill
        </p>
      )}

      {/* Skill cards */}
      <div className="space-y-2">
        {loading && skills.length === 0 ? (
          <GlassCard>
            <div className="text-center py-10 text-gray-400">扫描中…</div>
          </GlassCard>
        ) : filtered.length === 0 ? (
          <GlassCard>
            <div className="text-center py-10 text-gray-400">
              {query ? "没有匹配的 skill" : "未找到任何 skill"}
            </div>
          </GlassCard>
        ) : (
          filtered.map((skill) => (
            <SkillCard key={`${skill.source}-${skill.name}`} skill={skill} />
          ))
        )}
      </div>
    </div>
  );
}
