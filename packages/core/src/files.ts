/**
 * Salvar e abrir arquivos exportados, por plataforma:
 * - Desktop (Tauri): comando nativo grava na pasta de downloads e
 *   abre com o aplicativo padrão do sistema.
 * - Android: plugin próprio grava no cache do app e abre com o
 *   aplicativo padrão (intent de visualização).
 * - Web/PWA: download pelo navegador; "abrir" mostra o arquivo numa
 *   aba nova (o navegador pode bloquear a aba — nesse caso vale o
 *   arquivo baixado).
 */

export interface ExportedFile {
  filename: string;
  mimeType: string;
  /** Caminho local (desktop/Android). */
  path?: string;
  /** URL do blob (web), válida até a interface fechar o aviso. */
  url?: string;
}

interface NativeFilePlugin {
  saveExport(options: { fileName: string; base64: string; mimeType: string }): Promise<{ path: string }>;
  openExport(options: { path: string; mimeType: string }): Promise<void>;
}

interface TauriGlobal {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
}

function nativePlugin(): NativeFilePlugin | null {
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ScriptorUpdate?: NativeFilePlugin } };
  };
  try {
    if (!w.Capacitor?.isNativePlatform?.()) return null;
    return w.Capacitor.Plugins?.ScriptorUpdate ?? null;
  } catch {
    return null;
  }
}

function tauriGlobal(): TauriGlobal | null {
  const w = window as unknown as { __TAURI__?: TauriGlobal };
  return w.__TAURI__?.core?.invoke ? w.__TAURI__ : null;
}

/** Blob → base64 em pedaços (arquivos grandes não estouram a pilha). */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Salva o arquivo exportado e devolve como abri-lo depois. */
export async function saveExportedFile(filename: string, blob: Blob): Promise<ExportedFile> {
  const mimeType = blob.type || 'application/octet-stream';
  const plugin = nativePlugin();
  if (plugin) {
    const { path } = await plugin.saveExport({
      fileName: filename,
      base64: await blobToBase64(blob),
      mimeType,
    });
    return { filename, mimeType, path };
  }
  const tauri = tauriGlobal();
  if (tauri) {
    const path = await tauri.core.invoke<string>('save_export_file', {
      fileName: filename,
      base64: await blobToBase64(blob),
    });
    return { filename, mimeType, path };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  return { filename, mimeType, url };
}

/** Abre o arquivo exportado no aplicativo padrão / aba nova. */
export async function openExportedFile(file: ExportedFile): Promise<void> {
  const plugin = nativePlugin();
  if (plugin && file.path) {
    await plugin.openExport({ path: file.path, mimeType: file.mimeType });
    return;
  }
  const tauri = tauriGlobal();
  if (tauri && file.path) {
    await tauri.core.invoke('open_export_file', { path: file.path });
    return;
  }
  if (file.url) window.open(file.url, '_blank', 'noopener');
}

/** Libera a URL do blob quando o aviso de conclusão fecha (web). */
export function releaseExportedFile(file: ExportedFile): void {
  if (file.url) URL.revokeObjectURL(file.url);
}
