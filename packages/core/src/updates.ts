/**
 * Verificação de atualizações ao abrir o aplicativo.
 *
 * Consulta a release mais recente publicada no GitHub
 * (Felippedouglas/Scriptor) e, se houver versão mais nova que a
 * instalada, devolve o aviso com o link do instalador da plataforma.
 * Falha de rede ou resposta inesperada = silêncio (nunca bloqueia o uso).
 */

/** Versão instalada. Manter igual à dos package.json a cada release. */
export const APP_VERSION = '0.12.2';

export const RELEASES_URL = 'https://github.com/Felippedouglas/Scriptor/releases';
const LATEST_RELEASE_API =
  'https://api.github.com/repos/Felippedouglas/Scriptor/releases/latest';

export type UpdatePlatform = 'android' | 'windows' | 'macos' | 'linux' | 'web';

export interface UpdateInfo {
  /** Versão nova, sem o "v" (ex.: "0.7.0"). */
  version: string;
  /** Página da release no GitHub. */
  releaseUrl: string;
  /** Instalador da plataforma atual, quando identificável. */
  downloadUrl: string | null;
  platform: UpdatePlatform;
}

/** Compara versões "x.y.z": negativo se a<b, 0 se iguais, positivo se a>b. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v.replace(/^v/i, '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

/** Escolhe o arquivo da release para a plataforma atual. */
export function pickAssetForPlatform(
  assets: ReleaseAsset[],
  platform: UpdatePlatform,
): string | null {
  const find = (test: (name: string) => boolean) =>
    assets.find((a) => test(a.name.toLowerCase()))?.browser_download_url ?? null;
  switch (platform) {
    case 'android':
      return find((n) => n.endsWith('-android.apk'));
    case 'windows':
      return find((n) => n.endsWith('-windows-setup.exe'));
    case 'macos':
      return find((n) => n.endsWith('-macos.dmg'));
    case 'linux':
      return find((n) => n.endsWith('-linux.appimage')) ?? find((n) => n.endsWith('-linux.deb'));
    default:
      return null;
  }
}

/** Plataforma atual: app nativo, desktop (Tauri) ou navegador. */
export function detectPlatform(): UpdatePlatform {
  try {
    const capacitor = (window as {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }).Capacitor;
    if (capacitor?.isNativePlatform?.()) {
      return capacitor.getPlatform?.() === 'android' ? 'android' : 'web';
    }
    const ua = navigator.userAgent;
    const isDesktopApp = Boolean(
      (window as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }).__TAURI__ ??
      (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__,
    );
    if (/Android/i.test(ua)) return 'android';
    // No navegador comum a versão web se atualiza ao recarregar; o
    // instalador só é oferecido dentro do aplicativo desktop.
    if (isDesktopApp) {
      if (/Mac/i.test(ua)) return 'macos';
      if (/Linux/i.test(ua)) return 'linux';
      return 'windows';
    }
  } catch { /* sem janela: trata como web */ }
  return 'web';
}

/**
 * Procura versão mais nova. Devolve null se já está atualizado, se a
 * rede falhar ou se a resposta não for a esperada.
 */
export async function checkForUpdate(options: {
  currentVersion?: string;
  platform?: UpdatePlatform;
  fetchFn?: typeof fetch;
} = {}): Promise<UpdateInfo | null> {
  const current = options.currentVersion ?? APP_VERSION;
  const platform = options.platform ?? detectPlatform();
  const doFetch = options.fetchFn ?? fetch;
  try {
    const response = await doFetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: ReleaseAsset[];
    };
    if (!data.tag_name) return null;
    const version = data.tag_name.replace(/^v/i, '');
    if (compareVersions(version, current) <= 0) return null;
    return {
      version,
      releaseUrl: data.html_url ?? RELEASES_URL,
      downloadUrl: pickAssetForPlatform(data.assets ?? [], platform),
      platform,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Download dentro do app + confirmação de instalação                  */
/*                                                                     */
/* Android: plugin próprio (ScriptorUpdate) baixa o APK com progresso  */
/* e abre o instalador do sistema, que pede a confirmação final.       */
/* Desktop (Tauri): comando nativo baixa o instalador para a pasta de  */
/* downloads com progresso e depois o abre para confirmar. O updater   */
/* oficial do Tauri exigiria chave de assinatura própria e artefatos   */
/* de atualização no CI; fica como evolução futura.                    */
/* Web/PWA: sem instalador — o service worker traz a versão nova e a   */
/* pessoa confirma recarregando a página.                              */
/* ------------------------------------------------------------------ */

export interface UpdateProgress {
  downloaded: number;
  total: number;
  /** 0–100, ou -1 quando o tamanho total é desconhecido. */
  percent: number;
}

interface NativeUpdatePlugin {
  download(options: { url: string; fileName: string }): Promise<{ path: string; size: number }>;
  cancel(): Promise<void>;
  install(options: { path: string }): Promise<{ needsPermission: boolean }>;
  addListener(
    event: 'downloadProgress',
    callback: (progress: UpdateProgress) => void,
  ): Promise<{ remove: () => void }>;
}

interface TauriGlobal {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
  event: {
    listen<T>(
      event: string,
      callback: (e: { payload: T }) => void,
    ): Promise<() => void>;
  };
}

function nativeUpdatePlugin(): NativeUpdatePlugin | null {
  const w = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { ScriptorUpdate?: NativeUpdatePlugin };
    };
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

/** Nome do arquivo do instalador a partir da URL da release. */
export function updateFileName(info: UpdateInfo): string {
  const fromUrl = info.downloadUrl?.split('/').pop()?.split('?')[0];
  if (fromUrl) return decodeURIComponent(fromUrl);
  return `Scriptor-${info.version}`;
}

/**
 * Baixa o instalador dentro do app, reportando progresso.
 * Devolve o caminho local do arquivo (null na web, onde não há
 * instalador: a atualização é recarregar a página).
 */
export async function downloadUpdate(
  info: UpdateInfo,
  onProgress: (progress: UpdateProgress) => void,
): Promise<string | null> {
  if (!info.downloadUrl) return null;
  const fileName = updateFileName(info);
  const plugin = nativeUpdatePlugin();
  if (plugin) {
    const handle = await plugin.addListener('downloadProgress', onProgress);
    try {
      const { path } = await plugin.download({ url: info.downloadUrl, fileName });
      return path;
    } finally {
      handle.remove();
    }
  }
  const tauri = tauriGlobal();
  if (tauri) {
    const unlisten = await tauri.event.listen<UpdateProgress>(
      'update-download-progress',
      (e) => onProgress(e.payload),
    );
    try {
      return await tauri.core.invoke<string>('download_update', {
        url: info.downloadUrl,
        fileName,
      });
    } finally {
      unlisten();
    }
  }
  // Navegador comum (ex.: Android sem o app): baixa pelo navegador.
  window.open(info.downloadUrl, '_blank', 'noopener');
  return null;
}

export async function cancelUpdateDownload(): Promise<void> {
  const plugin = nativeUpdatePlugin();
  if (plugin) {
    await plugin.cancel().catch(() => undefined);
    return;
  }
  const tauri = tauriGlobal();
  if (tauri) {
    await tauri.core.invoke('cancel_update_download').catch(() => undefined);
  }
}

/**
 * Abre o instalador baixado para a pessoa confirmar a instalação.
 * 'needsPermission' = Android pediu a permissão de instalar fora da
 * loja e abriu a tela de ajustes; depois de permitir, tocar de novo.
 */
export async function installUpdate(
  info: UpdateInfo,
  path: string | null,
): Promise<'opened' | 'needsPermission'> {
  const plugin = nativeUpdatePlugin();
  if (plugin && path) {
    const { needsPermission } = await plugin.install({ path });
    return needsPermission ? 'needsPermission' : 'opened';
  }
  const tauri = tauriGlobal();
  if (tauri && path) {
    await tauri.core.invoke('open_update', { path });
    return 'opened';
  }
  window.open(info.downloadUrl ?? info.releaseUrl, '_blank', 'noopener');
  return 'opened';
}

/** Web/PWA: pede ao service worker para buscar a versão nova. */
export async function refreshServiceWorker(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
  } catch { /* sem service worker: recarregar já traz a versão nova */ }
}
