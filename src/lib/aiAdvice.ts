import { invoke } from "@tauri-apps/api/core";

export type AIAction =
  | "safe_delete"
  | "review"
  | "keep_all"
  | "keep"
  | "archive"
  | "dedupe"
  | "safe_uninstall"
  | "movable"
  | "push_first"
  | "push_and_archive"
  | "create_remote"
  | "create_remote_and_archive"
  | "commit_first"
  | "commit_and_archive"
  | "safe_archive";

export interface AIAdvice {
  key: string;
  action: AIAction;
  confidence: "high" | "medium" | "low";
  reason: string;
  keep?: string;
  delete?: string[];
}

export interface AIAdviceResponse {
  advice: AIAdvice[];
  from_cache: number;
  from_ai: number;
  error: string | null;
}

export type AdviceType =
  | "duplicates"
  | "large_files"
  | "similar_photos"
  | "app_uninstall"
  | "browser_privacy"
  | "system_clean";

export async function getAIAdvice(
  adviceType: AdviceType,
  items: Array<Record<string, unknown>>,
): Promise<AIAdviceResponse> {
  return invoke<AIAdviceResponse>("get_ai_advice", {
    adviceType,
    items,
  });
}

export async function clearAICache(): Promise<void> {
  return invoke("clear_ai_cache");
}

export function actionLabel(action: AIAction): string {
  switch (action) {
    case "safe_delete":
      return "可安全删除";
    case "safe_uninstall":
      return "可安全卸载";
    case "review":
      return "建议人工审查";
    case "keep_all":
    case "keep":
      return "建议保留";
    case "archive":
    case "safe_archive":
      return "建议归档";
    case "dedupe":
      return "建议去重";
    case "movable":
      return "建议外挂";
    case "push_first":
    case "push_and_archive":
      return "先推送 GitHub";
    case "create_remote":
    case "create_remote_and_archive":
      return "建议建 GitHub 仓库";
    case "commit_first":
    case "commit_and_archive":
      return "先提交改动";
    default:
      return action;
  }
}

export function actionColor(action: AIAction): {
  bg: string;
  text: string;
  dot: string;
  border: string;
} {
  switch (action) {
    case "safe_delete":
    case "safe_uninstall":
      return {
        bg: "bg-green-50",
        text: "text-green-700",
        dot: "bg-green-500",
        border: "border-green-200",
      };
    case "review":
    case "archive":
    case "safe_archive":
    case "dedupe":
    case "movable":
    case "push_first":
    case "push_and_archive":
    case "create_remote":
    case "create_remote_and_archive":
    case "commit_first":
    case "commit_and_archive":
      return {
        bg: "bg-amber-50",
        text: "text-amber-700",
        dot: "bg-amber-500",
        border: "border-amber-200",
      };
    case "keep_all":
    case "keep":
      return {
        bg: "bg-red-50",
        text: "text-red-700",
        dot: "bg-red-500",
        border: "border-red-200",
      };
    default:
      return {
        bg: "bg-gray-50",
        text: "text-gray-600",
        dot: "bg-gray-400",
        border: "border-gray-200",
      };
  }
}

export function isSafeAction(action: AIAction): boolean {
  return action === "safe_delete" || action === "safe_uninstall";
}
