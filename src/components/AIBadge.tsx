import { Sparkles, Info } from "lucide-react";
import { AIAction, actionColor, actionLabel } from "../lib/aiAdvice";

interface Props {
  action: AIAction;
  confidence?: "high" | "medium" | "low";
  reason?: string;
  compact?: boolean;
}

export function AIBadge({ action, confidence, reason, compact }: Props) {
  const { bg, text, border, dot } = actionColor(action);
  return (
    <div
      className={`inline-flex items-center gap-1.5 ${bg} ${text} ${border} border px-2 py-0.5 rounded-full font-medium text-[10px]`}
      title={reason}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      <span>{actionLabel(action)}</span>
      {confidence && !compact && (
        <span className="opacity-60">
          · {confidence === "high" ? "高" : confidence === "medium" ? "中" : "低"}
        </span>
      )}
    </div>
  );
}

export function AIReasonInline({ reason }: { reason: string }) {
  return (
    <div className="flex items-start gap-1.5 mt-1 text-[11px] text-gray-500">
      <Sparkles size={11} className="text-purple-400 mt-0.5 shrink-0" />
      <span className="leading-snug">{reason}</span>
    </div>
  );
}

export function AIAdviceBox({ reason }: { reason: string }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2 bg-gradient-to-r from-purple-50 to-pink-50 rounded-lg text-[11px] text-gray-700">
      <Sparkles size={12} className="text-purple-500 mt-0.5 shrink-0" />
      <span className="leading-relaxed">{reason}</span>
    </div>
  );
}

export function AIHint({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
      <Info size={11} />
      <span>{text}</span>
    </div>
  );
}
