export async function copyLink(path: string): Promise<void> {
  if (!navigator.clipboard) throw new Error("Clipboard is unavailable")
  await navigator.clipboard.writeText(new URL(path, window.location.origin).href)
}
