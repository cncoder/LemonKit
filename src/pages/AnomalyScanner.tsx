import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldAlert, ScanLine, ChevronDown, ChevronUp, Wrench, Lightbulb, CheckCircle } from "lucide-react";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { safeInvoke, explainError } from "../lib/safeInvoke";
import { useToast } from "../components/Toast";
import { AskClaudeButton } from "../components/AskClaudeButton";

interface Anomaly {
  id: string;
  kind: "process_explosion" | "port_drift" | "zombie" | "fork_flood" | "cron_storm";
  severity: "critical" | "high" | "warn" | "info";
  title: string;
  detail: string;
  evidence: string[];
  affected_pids: number[];
  memory_impact_mb: number;
  suggested_action: string;
  action_command?: string;
}

interface AnomalyReport {
  anomalies: Anomaly[];
  scanned_at: string;
  total_processes: number;
}

type SeverityLevel = "critical" | "high" | "warn" | "info";

const SEVERITY_ORDER: SeverityLevel[] = ["critical", "high", "warn", "info"];

const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  critical: "严重",
  high: "高危",
  warn: "警告",
  info: "提示",
};

const KIND_LABELS: Record<Anomaly["kind"], string> = {
  process_explosion: "进程爆炸",
  port_drift: "端口漂移",
  zombie: "僵尸进程",
  fork_flood: "Fork 洪泛",
  cron_storm: "Cron 风暴",
};

// Left-side severity accent bar color
const SEVERITY_BAR: Record<SeverityLevel, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  warn: "bg-yellow-400",
  info: "bg-blue-400",
};

// Group header badge styling
const SEVERITY_BADGE: Record<SeverityLevel, string> = {
  critical: "bg-red-100 text-red-700 border-red-200",
  high: "bg-orange-100 text-orange-700 border-orange-200",
  warn: "bg-yellow-100 text-yellow-700 border-yellow-200",
  info: "bg-blue-100 text-blue-700 border-blue-200",
};

const SEVERITY_HEADER: Record<SeverityLevel, string> = {
  critical: "text-red-600",
  high: "text-orange-600",
  warn: "text-yellow-600",
  info: "text-blue-600",
};

function AnomalyCard({ anomaly }: { anomaly: Anomaly }) {
  const [showPids, setShowPids] = useState(false);
  const [showEvidence, setShowEvidence] = useState(false);
  const [showSuggestion, setShowSuggestion] = useState(false);
  const [fixing, setFixing] = useState(false);
  const { push } = useToast();

  async function handleFix() {
    setFixing(true);
    try {
      const result = await safeInvoke<string>("fix_anomaly", { id: anomaly.id }, { timeoutMs: 60_000 });
      push({ kind: "success", title: "修复完成", message: result });
    } catch (e) {
      push({ kind: "error", title: "修复失败", message: explainError(e) });
    } finally {
      setFixing(false);
    }
  }

  const visiblePids = anomaly.affected_pids.slice(0, 8);
  const visibleEvidence = anomaly.evidence.slice(0, 8);

  return (
    <div className="flex overflow-hidden rounded-lg border border-black/[0.06] bg-white/60">
      {/* Severity accent bar */}
      <div className={`w-1 shrink-0 ${SEVERITY_BAR[anomaly.severity]}`} />

      <div className="flex-1 p-3 min-w-0">
        {/* Title row */}
        <div className="flex items-start gap-2 mb-1">
          <div className="flex-1 min-w-0">
            <span className="text-[13px] font-semibold text-gray-800">{anomaly.title}</span>
          </div>
          <span className={`shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded border ${SEVERITY_BADGE[anomaly.severity]}`}>
            {KIND_LABELS[anomaly.kind]}
          </span>
        </div>

        {/* Detail */}
        <p className="text-[12px] text-gray-500 mb-2 leading-relaxed">{anomaly.detail}</p>

        {/* Memory impact */}
        <div className="text-[11px] text-gray-400 mb-2">
          预估内存影响：<span className="font-medium text-gray-600">{anomaly.memory_impact_mb} MB</span>
        </div>

        {/* Expandable: affected pids */}
        {visiblePids.length > 0 && (
          <div className="mb-1.5">
            <button
              onClick={() => setShowPids((v) => !v)}
              className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
            >
              {showPids ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              受影响进程（{visiblePids.length}{anomaly.affected_pids.length > 8 ? "+" : ""}）
            </button>
            <AnimatePresence>
              {showPids && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {visiblePids.map((pid) => (
                      <span key={pid} className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded font-mono">
                        PID {pid}
                      </span>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Expandable: evidence */}
        {visibleEvidence.length > 0 && (
          <div className="mb-1.5">
            <button
              onClick={() => setShowEvidence((v) => !v)}
              className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
            >
              {showEvidence ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              证据（{visibleEvidence.length}{anomaly.evidence.length > 8 ? "+" : ""}）
            </button>
            <AnimatePresence>
              {showEvidence && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="overflow-hidden"
                >
                  <ul className="mt-1.5 space-y-0.5">
                    {visibleEvidence.map((item, i) => (
                      <li key={i} className="text-[11px] text-gray-500 font-mono bg-gray-50 px-2 py-0.5 rounded">
                        {item}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Expandable: suggestion */}
        <div className="mb-2">
          <button
            onClick={() => setShowSuggestion((v) => !v)}
            className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors"
          >
            <Lightbulb size={11} />
            {showSuggestion ? "收起建议" : "显示建议"}
          </button>
          <AnimatePresence>
            {showSuggestion && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="overflow-hidden"
              >
                <p className="mt-1.5 text-[11px] text-gray-600 bg-blue-50 border border-blue-100 rounded px-2 py-1.5 leading-relaxed">
                  {anomaly.suggested_action}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Fix button */}
        {anomaly.action_command && (
          <GradientButton
            variant="red"
            size="sm"
            onClick={handleFix}
            disabled={fixing}
          >
            <div className="flex items-center gap-1">
              <Wrench size={11} />
              {fixing ? "修复中..." : "一键修复"}
            </div>
          </GradientButton>
        )}
      </div>
    </div>
  );
}

function SeverityGroup({ severity, anomalies }: { severity: SeverityLevel; anomalies: Anomaly[] }) {
  if (anomalies.length === 0) return null;
  return (
    <GlassCard>
      <div className={`flex items-center gap-2 mb-3 ${SEVERITY_HEADER[severity]}`}>
        <ShieldAlert size={14} />
        <span className="text-[11px] uppercase tracking-wider font-bold">
          {SEVERITY_LABELS[severity]}
        </span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${SEVERITY_BADGE[severity]}`}>
          {anomalies.length}
        </span>
      </div>
      <div className="space-y-2">
        {anomalies.map((a) => (
          <AnomalyCard key={a.id} anomaly={a} />
        ))}
      </div>
    </GlassCard>
  );
}

export function AnomalyScanner() {
  const [report, setReport] = useState<AnomalyReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { push } = useToast();

  async function runScan() {
    setLoading(true);
    setError(null);
    try {
      const result = await safeInvoke<AnomalyReport>("scan_anomalies", undefined, { timeoutMs: 60_000 });
      setReport(result);
    } catch (e) {
      const msg = explainError(e);
      setError(msg);
      push({ kind: "error", title: "扫描失败", message: msg });
    } finally {
      setLoading(false);
    }
  }

  // Group anomalies by severity, preserving defined order
  const grouped = report
    ? SEVERITY_ORDER.reduce<Record<SeverityLevel, Anomaly[]>>(
        (acc, sev) => {
          acc[sev] = report.anomalies.filter((a) => a.severity === sev);
          return acc;
        },
        { critical: [], high: [], warn: [], info: [] },
      )
    : null;

  const hasAnomalies = report && report.anomalies.length > 0;

  return (
    <div className="p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">异常侦察</h1>
          <p className="text-sm text-gray-400">基于进程 / 端口 / cron 规则检测后台服务异常</p>
        </div>
        <div className="flex items-center gap-2">
          {report && report.anomalies.length > 0 && (
            <AskClaudeButton
              pageTitle="异常侦察报告"
              intent="下面是 LemonKit 扫描到的本机进程/端口/cron 异常。请先分析最严重的问题，再告诉我每条可以采取什么行动（是否可以立即修复、需要额外信息、还是需要我确认）。"
              data={report}
              extraContext="规则来源：进程爆炸（cmdline 相同 > 5）、端口漂移（同 binary 多端口）、僵尸常驻、fork 泛滥、cron watchdog 风暴"
            />
          )}
          <GradientButton variant="blue" onClick={runScan} disabled={loading}>
            <div className="flex items-center gap-1.5">
              <ScanLine size={14} />
              {loading ? "扫描中..." : "扫描"}
            </div>
          </GradientButton>
        </div>
      </div>

      {/* Scan metadata */}
      {report && (
        <div className="flex items-center gap-4 text-[11px] text-gray-400">
          <span>扫描时间：{new Date(report.scanned_at).toLocaleString("zh-CN")}</span>
          <span>共检查进程：{report.total_processes}</span>
          <span>发现异常：{report.anomalies.length}</span>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <GlassCard>
          <div className="flex items-center gap-3 py-4">
            <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-gray-500">正在分析进程、端口与定时任务...</span>
          </div>
        </GlassCard>
      )}

      {/* Error state */}
      {error && !loading && (
        <GlassCard>
          <div className="flex items-center gap-2 py-2 text-red-500">
            <ShieldAlert size={16} />
            <span className="text-sm">{error}</span>
          </div>
        </GlassCard>
      )}

      {/* Empty state */}
      {report && !hasAnomalies && !loading && (
        <GlassCard>
          <div className="flex flex-col items-center gap-2 py-8 text-gray-400">
            <CheckCircle size={32} className="text-green-400" />
            <span className="text-sm font-medium text-gray-600">未发现异常</span>
            <span className="text-xs">所有进程、端口和定时任务运行正常</span>
          </div>
        </GlassCard>
      )}

      {/* Initial prompt (before first scan) */}
      {!report && !loading && !error && (
        <GlassCard>
          <div className="flex flex-col items-center gap-2 py-8 text-gray-400">
            <ShieldAlert size={32} className="text-blue-300" />
            <span className="text-sm text-gray-500">点击「扫描」开始检测后台异常</span>
          </div>
        </GlassCard>
      )}

      {/* Anomaly groups */}
      {grouped && hasAnomalies && (
        <div className="space-y-4">
          {SEVERITY_ORDER.map((sev) => (
            <SeverityGroup key={sev} severity={sev} anomalies={grouped[sev]} />
          ))}
        </div>
      )}
    </div>
  );
}
