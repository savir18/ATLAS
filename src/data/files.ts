/** Saving exports: a native save dialog in the app, a download in the browser. */
import { bridge } from './bridge';

export async function saveText(defaultName: string, contents: string, mime: string): Promise<string | null> {
  if (bridge.isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const ext = defaultName.split('.').pop() ?? 'txt';
    const path = await save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return null;
    await bridge.writeTextFile(path, contents);
    return path;
  }
  const url = URL.createObjectURL(new Blob([contents], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return defaultName;
}

export async function pickBackupPath(defaultName: string): Promise<string | null> {
  if (!bridge.isTauri) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({ defaultPath: defaultName, filters: [{ name: 'SQLite', extensions: ['sqlite'] }] });
}

export function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}
