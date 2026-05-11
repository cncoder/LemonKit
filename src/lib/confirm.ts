import { ask } from "@tauri-apps/plugin-dialog";

export async function confirmDialog(message: string, title = "确认"): Promise<boolean> {
  return await ask(message, { title, kind: "warning" });
}
