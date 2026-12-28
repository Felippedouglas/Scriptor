/**
 * Salvar, abrir e compartilhar arquivos exportados, por plataforma:
 * - Android: grava na pasta Downloads do aparelho (visível no app
 *   Arquivos), com abrir e compartilhar pelo sistema.
 * - Desktop (Tauri): grava na pasta de downloads do usuário, sem
 *   sobrescrever arquivo existente, com abrir e mostrar na pasta.
 * - Web/PWA: download pelo navegador (pasta de downloads dele);
 *   compartilhar quando o navegador oferece, abrir em aba nova.
 */

export interface ExportedFile {
  filename: string;
  mimeType: string;
  /** Onde ficou, em linguagem simples ("Downloads", caminho completo). */
  location: string;
  /** Caminho local (desktop/Android antigo). */
  path?: string;
  /** URI de conteúdo (Android). */
  uri?: string;
  /** URL do blob (web), válida até a interface fechar o aviso. */
  url?: string;
  blob?: Blob;
  canShare: boolean;
  canReveal: boolean;
}

interface NativeFilePlugin {
  saveExport(options: { fileName: string; base64: string; mimeType: string }):
    Promise<{ path?: string; uri?: string; fileName?: string; location?: string }>;
  openExport(options: { path?: string; uri?: string; mimeType: string }): Promise<void>;
  shareExport(options: { path?: string; uri?: string; mimeType: string; fileName: string }): Promise<void>;
  openExportFolder(): Promise<void>;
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

/** MIME sem parâmetros ("text/plain;charset=utf-8" → "text/plain"):
 *  MediaStore e Intent do Android não aceitam o parâmetro charset. */
export function normalizeMimeType(type: string): string {
  return (type.split(';')[0].trim().toLowerCase()) || 'application/octet-stream';
}

/** Salva o arquivo exportado em local encontrável e devolve como agir depois. */
export async function saveExportedFile(filename: string, blob: Blob): Promise<ExportedFile> {
  const mimeType = normalizeMimeType(blob.type);
  const plugin = nativePlugin();
  if (plugin) {
    const saved = await plugin.saveExport({
      fileName: filename,
      base64: await blobToBase64(blob),
      mimeType,
    });
    return {
      filename: saved.fileName || filename,
      mimeType,
      location: saved.location || 'Downloads',
      path: saved.path,
      uri: saved.uri,
      canShare: true,
      canReveal: true,
    };
  }
  const tauri = tauriGlobal();
  if (tauri) {
    const path = await tauri.core.invoke<string>('save_export_file', {
      fileName: filename,
      base64: await blobToBase64(blob),
    });
    const name = path.split(/[\\/]/).pop() || filename;
    return {
      filename: name, mimeType, location: path, path,
      canShare: false, canReveal: true,
    };
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  const shareFile = new File([blob], filename, { type: mimeType });
  const canShare = typeof navigator !== 'undefined'
    && typeof navigator.canShare === 'function'
    && navigator.canShare({ files: [shareFile] });
  return {
    filename, mimeType, location: 'pasta de downloads do navegador',
    url, blob, canShare, canReveal: false,
  };
}

/** Abre o arquivo exportado no aplicativo padrão / aba nova. */
export async function openExportedFile(file: ExportedFile): Promise<void> {
  const plugin = nativePlugin();
  if (plugin && (file.path || file.uri)) {
    await plugin.openExport({ path: file.path, uri: file.uri, mimeType: file.mimeType });
    return;
  }
  const tauri = tauriGlobal();
  if (tauri && file.path) {
    await tauri.core.invoke('open_export_file', { path: file.path });
    return;
  }
  if (file.url) window.open(file.url, '_blank', 'noopener');
}

/** Compartilha o arquivo (folha de compartilhamento do sistema). */
export async function shareExportedFile(file: ExportedFile): Promise<void> {
  const plugin = nativePlugin();
  if (plugin && (file.path || file.uri)) {
    await plugin.shareExport({
      path: file.path, uri: file.uri, mimeType: file.mimeType, fileName: file.filename,
    });
    return;
  }
  if (file.blob && typeof navigator.share === 'function') {
    await navigator.share({
      files: [new File([file.blob], file.filename, { type: file.mimeType })],
      title: file.filename,
    });
    return;
  }
  throw new Error('Compartilhar não está disponível neste aparelho.');
}

/** Mostra o arquivo na pasta (desktop). */
export async function revealExportedFile(file: ExportedFile): Promise<void> {
  const plugin = nativePlugin();
  if (plugin) {
    await plugin.openExportFolder();
    return;
  }
  const tauri = tauriGlobal();
  if (tauri && file.path) {
    await tauri.core.invoke('reveal_export_file', { path: file.path });
    return;
  }
  throw new Error('Não foi possível abrir a pasta.');
}

/** Libera a URL do blob quando o aviso de conclusão fecha (web). */
export function releaseExportedFile(file: ExportedFile): void {
  if (file.url) URL.revokeObjectURL(file.url);
}
