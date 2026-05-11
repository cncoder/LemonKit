import { useEffect, useState } from "react";
import { safeInvoke } from "../lib/safeInvoke";
import { AlertTriangle, AlertCircle, X } from "lucide-react";

interface Pulse {
  pressure: "ok" | "warn" | "crit";
  hints: string[];
  memory_percent: number;
  swap_percent: number;
  disk_percent: number;
}

const POLL_MS = 15_000;

export function SystemHealthBar() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const p = await safeInvoke<Pulse>("get_system_pulse", undefined, { timeoutMs: 3000 });
        if (!cancelled) setPulse(p);
      } catch {
        // 健康条本身不该打扰用户；静默失败
      }
    }
    tick();
    const id = window.setInterval(tick, POLL_MS);
    return () => { cancelled = true; window.clearInterval(id); };
  }, []);

  useEffect(() => {
    // 压力升级时重置 dismiss
    if (pulse?.pressure === "crit") setDismissed(false);
  }, [pulse?.pressure]);

  if (!pulse || pulse.pressure === "ok" || dismissed) return null;

  const isCrit = pulse.pressure === "crit";
  const Icon = isCrit ? AlertCircle : AlertTriangle;
  const base = isCrit
    ? "bg-red-50 border-red-200 text-red-800"
    : "bg-amber-50 border-amber-200 text-amber-800";

  return (
    <div className={`mx-4 mt-3 rounded-xl border px-4 py-2.5 ${base} shadow-sm`}>
      <div className="flex items-start gap-3">
        <Icon size={18} className="mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0 text-sm leading-relaxed">
          {pulse.hints.map((h, i) => (
            <div key={i} className="break-words">{h}</div>
          ))}
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="flex-shrink-0 rounded p-1 hover:bg-black/5"
          title="隐藏（出现新警告时会再次出现）"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
