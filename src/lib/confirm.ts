export async function confirmDialog(message: string, _title = "确认"): Promise<boolean> {
  return Promise.resolve(window.confirm(message));
}
