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

export async function saveBlob(defaultName: string, blob: Blob): Promise<string | null> {
  if (bridge.isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const ext = defaultName.split('.').pop() ?? 'bin';
    const path = await save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return null;
    const url = await new Promise<string>((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.onerror = () => no(r.error);
      r.readAsDataURL(blob);
    });
    await bridge.writeBinaryFile(path, url.slice(url.indexOf(',') + 1));
    return path;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return defaultName;
}

/** File names that every operating system accepts. */
export function safeName(s: string): string {
  return s.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 80) || 'atlas';
}

export async function pickBackupPath(defaultName: string): Promise<string | null> {
  if (!bridge.isTauri) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({ defaultPath: defaultName, filters: [{ name: 'SQLite', extensions: ['sqlite'] }] });
}

export function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}
