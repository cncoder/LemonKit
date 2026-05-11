import { useState } from "react";
import { Sparkles, Check, AlertCircle } from "lucide-react";
import { safeInvoke } from "../lib/safeInvoke";
import { useToast } from "./Toast";

interface Props {
  /** 页面标题，会出现在 prompt 开头 */
  pageTitle: string;
  /** 预制的对话开场白，例如"请帮我分析下面这些异常，哪些可以立即修复？" */
  intent: string;
  /** 本页扫描出的结构化数据，会被 JSON.stringify 后包进 markdown */
  data: unknown;
  /** 额外的 markdown 说明（可选） */
  extraContext?: string;
  /** 启动方式：claude CLI（默认）或 openclaw tui */
  launcher?: "claude" | "openclaw";
}

function buildPrompt(p: Props): string {
  const dataJson =
    typeof p.data === "string" ? p.data : JSON.stringify(p.data, null, 2);
  return [
    `# ${p.pageTitle} — 来自 LemonKit`,
    "",
    p.intent,
    "",
    p.extraContext ? `## 背景\n\n${p.extraContext}\n` : "",
    "## 当前扫描数据",
    "",
    "```json",
    dataJson,
    "```",
    "",
    "请先简要分析，再告诉我下一步建议。如果需要我确认才能继续，直接问我。",
  ]
    .filter(Boolean)
    .join("\n");
}

export function AskClaudeButton(props: Props) {
  const [state, setState] = useState<"idle" | "copying" | "done" | "error">(
    "idle",
  );
  const toast = useToast();

  async function handleClick() {
    setState("copying");
    const prompt = buildPrompt(props);
    try {
      await safeInvoke("ask_claude_with_context", {
        prompt,
        launcher: props.launcher ?? "claude",
      });
      setState("done");
      toast.push({
        kind: "success",
        title: "已交给 Claude",
        message: "Prompt 已复制并启动，iTerm 中按 Cmd+V 粘贴即可",
      });
      setTimeout(() => setState("idle"), 2500);
    } catch (e) {
      setState("error");
      toast.push({
        kind: "error",
        title: "启动失败",
        message: String(e),
      });
      setTimeout(() => setState("idle"), 3000);
    }
  }

  const Icon =
    state === "done" ? Check : state === "error" ? AlertCircle : Sparkles;
  const label =
    state === "copying"
      ? "启动中..."
      : state === "done"
        ? "已启动"
        : state === "error"
          ? "失败"
          : "交给 Claude";

  const color =
    state === "error"
      ? "from-red-400 to-red-500"
      : state === "done"
        ? "from-green-400 to-emerald-500"
        : "from-indigo-500 via-purple-500 to-pink-500";

  return (
    <button
      onClick={handleClick}
      disabled={state === "copying"}
      className={`inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br ${color} px-4 py-2 text-sm font-medium text-white shadow-lg shadow-purple-500/30 hover:shadow-xl hover:shadow-purple-500/40 transition-all disabled:opacity-60`}
      title="把本页数据作为上下文，在终端启动 Claude 继续对话"
    >
      <Icon size={14} />
      {label}
    </button>
  );
}
