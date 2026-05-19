import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, GitBranch, AlertTriangle } from "lucide-react";

interface GitRepo {
  path: string;
  name: string;
  branch: string;
  remote: string;
  uncommitted: number;
  untracked: number;
  ahead: number;
  behind: number;
  last_commit_days: number;
  warnings: string[];
}

export function GitReposPage() {
  const [repos, setRepos] = useState<GitRepo[]>([]);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try { setRepos(await invoke<GitRepo[]>("scan_git_repos")); } catch (e) { toastError("Git 仓库扫描失败", e); }
    setLoading(false);
  }, []);
  useEffect(() => { scan(); }, [scan]);

  const dirty = repos.filter((r) => r.uncommitted + r.untracked > 0 || r.ahead > 0);
  const stale = repos.filter((r) => r.warnings.length > 0 && r.uncommitted + r.untracked === 0 && r.ahead === 0);
  const clean = repos.filter((r) => !dirty.includes(r) && !stale.includes(r));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><GitBranch size={20} /> Git 仓库</h1>
          <p className="text-sm text-gray-500">扫描 ~/code, ~/Documents, ~/Projects 下的 Git 仓库</p>
        </div>
        <GradientButton onClick={scan} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
        </GradientButton>
      </div>

      {dirty.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-amber-600 mb-2">有未提交变更（{dirty.length}）</h2>
          <div className="space-y-2">{dirty.map((r) => <RepoCard key={r.path} r={r} />)}</div>
        </section>
      )}

      {stale.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-600 mb-2">久未更新（{stale.length}）</h2>
          <div className="space-y-2">{stale.map((r) => <RepoCard key={r.path} r={r} />)}</div>
        </section>
      )}

      {clean.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-emerald-600 mb-2">干净（{clean.length}）</h2>
          <div className="space-y-2">{clean.map((r) => <RepoCard key={r.path} r={r} />)}</div>
        </section>
      )}
    </div>
  );
}

function RepoCard({ r }: { r: GitRepo }) {
  return (
    <GlassCard>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm">{r.name}</span>
            <span className="text-[10px] font-mono bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">
              {r.branch || "detached"}
            </span>
            {r.uncommitted > 0 && (
              <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                {r.uncommitted} 未提交
              </span>
            )}
            {r.untracked > 0 && (
              <span className="text-[10px] bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded">
                {r.untracked} 未跟踪
              </span>
            )}
            {r.ahead > 0 && (
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                ↑{r.ahead}
              </span>
            )}
            {r.behind > 0 && (
              <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded">
                ↓{r.behind}
              </span>
            )}
          </div>
          <div className="text-[11px] text-gray-500 font-mono truncate mt-0.5">{r.path}</div>
          {r.remote && <div className="text-[11px] text-gray-400 font-mono truncate">{r.remote}</div>}
          {r.warnings.length > 0 && (
            <div className="flex items-center gap-1 mt-1 text-[11px] text-amber-600">
              <AlertTriangle size={11} /> {r.warnings.join(" · ")}
            </div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}
