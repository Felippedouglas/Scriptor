import type { Project } from './types';
import {
  BACKUP_EXTENSION, LEGACY_BACKUP_EXTENSION, parseBackup, serializeBackup,
} from './backup';

/**
 * Backup e sincronização com o Google Drive do próprio usuário.
 *
 * - Autenticação: na web/PWA, Google Identity Services (fluxo de token no
 *   navegador). No app nativo (Capacitor/Android), login nativo pelo
 *   plugin @capgo/capacitor-social-login, porque o Google bloqueia o
 *   login dentro de WebView embutida. No desktop (Tauri:
 *   Windows/macOS/Linux) acontece o mesmo bloqueio — a origem
 *   tauri://localhost não é origem autorizada do cliente OAuth Web —
 *   então o login abre no navegador do sistema e o token volta por um
 *   endereço local (loopback 127.0.0.1:47821, comando Rust
 *   google_desktop_login). Todos os caminhos devolvem um access token
 *   com os mesmos escopos e usam a mesma API REST do Drive.
 * - Escopos: `drive.file` (o Scriptor só enxerga os arquivos que ele
 *   mesmo criou no Drive da pessoa) + `openid profile email`, só para
 *   mostrar foto, nome e e-mail da conta conectada nas Configurações.
 *   São escopos não sensíveis; quem já tinha conectado pode precisar
 *   confirmar o consentimento uma vez ao reconectar.
 * - Um arquivo `.scriptor` por livro (mesmo formato do backup manual,
 *   com capa e histórico/versões), dentro da pasta "Scriptor", com nome
 *   estável por id (`scriptor-<id>.scriptor`). Arquivos antigos
 *   `scriptor-<id>.json` continuam reconhecidos na listagem e, ao
 *   enviar, o mesmo arquivo é renomeado para o nome novo (migração sem
 *   duplicar o livro).
 * - O client ID (tipo "Aplicativo da Web") vem de VITE_GOOGLE_CLIENT_ID
 *   (ver docs/GOOGLE-DRIVE.md). No Android é o mesmo client ID web que
 *   entra no login nativo; o client ID Android (pacote + SHA-1) existe só
 *   no Google Cloud Console. Sem client ID configurado, nada aqui é
 *   chamado e o app funciona normalmente offline.
 * - Sessão persistente: o access token (curta duração, ~1h) fica no
 *   armazenamento local do aparelho e, ao reabrir o app, a conexão é
 *   restaurada sem tela de login — token ainda válido é reutilizado;
 *   vencido, tenta renovação silenciosa (web: GIS com prompt 'none';
 *   Android: sessão do plugin social). Só quando a renovação silenciosa
 *   não é possível a pessoa precisa tocar em Conectar de novo. Nunca
 *   guardamos senha nem refresh token (sem servidor próprio, o Google
 *   não emite refresh token para este fluxo).
 */

/**
 * Login cancelado pela pessoa (fechou a aba/janela do Google ou tocou
 * em Cancelar no Scriptor) ou não concluído dentro do limite. Quem
 * chama deve destravar a interface e avisar, sem tratar como erro
 * grave nem repetir o login sozinho.
 */
export class DriveLoginCancelledError extends Error {
  constructor(message = 'Login cancelado. Nada foi alterado; você pode continuar usando o Scriptor e conectar quando quiser.') {
    super(message);
    this.name = 'DriveLoginCancelledError';
  }
}

export function isDriveLoginCancelled(error: unknown): boolean {
  return error instanceof DriveLoginCancelledError
    || (error instanceof Error && error.name === 'DriveLoginCancelledError');
}

/** Limite da espera pelo login interativo: fechou a aba, não trava. */
export const DRIVE_LOGIN_TIMEOUT_MS = 120_000;
/** Limite das tentativas silenciosas (sem tela), bem mais curto. */
const DRIVE_SILENT_TIMEOUT_MS = 15_000;
/** Limite de cada chamada à API do Drive, para nada esperar para sempre. */
const DRIVE_REQUEST_TIMEOUT_MS = 30_000;

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** Escopos pedidos no login: Drive (arquivos do app) + identidade básica. */
export const GOOGLE_SCOPES = [DRIVE_SCOPE, 'openid', 'profile', 'email'];

/** Conta Google conectada, para exibição nas Configurações. */
export interface DriveAccount {
  name: string | null;
  email: string | null;
  picture: string | null;
}
export const DRIVE_FOLDER_NAME = 'Scriptor';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

declare global {
  interface ImportMetaEnv {
    readonly VITE_GOOGLE_CLIENT_ID?: string;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string; expires_in?: number; error?: string;
            }) => void;
            error_callback?: (error: { type?: string }) => void;
          }): { requestAccessToken(options?: { prompt?: string; hint?: string }): void };
          revoke(token: string, done?: () => void): void;
        };
      };
    };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        SocialLogin?: {
          initialize(options: {
            google: { webClientId: string; mode: 'online' };
          }): Promise<void>;
          login(options: {
            provider: 'google';
            options: { scopes: string[] };
          }): Promise<{
            result?: {
              accessToken?: { token?: string; expires?: string } | null;
              profile?: {
                email?: string | null; name?: string | null; imageUrl?: string | null;
              } | null;
            };
          }>;
          logout(options: { provider: 'google' }): Promise<void>;
          isLoggedIn?(options: { provider: 'google' }): Promise<{ isLoggedIn: boolean }>;
          getAuthorizationCode?(options: {
            provider: 'google';
          }): Promise<{ accessToken?: string }>;
          refresh?(options: {
            provider: 'google';
            options: { scopes: string[] };
          }): Promise<void>;
        };
        SystemBars?: {
          setStyle(options: { style: 'DARK' | 'LIGHT' }): Promise<void>;
        };
      };
    };
  }
}

/** Verdadeiro dentro da casca nativa (Capacitor), falso no navegador. */
export function isNativeApp(): boolean {
  try { return Boolean(window.Capacitor?.isNativePlatform?.()); } catch { return false; }
}

/** Endereço local de retorno do login Google no desktop (cadastrar no cliente OAuth Web). */
export const GOOGLE_DESKTOP_REDIRECT_URI = 'http://127.0.0.1:47821/oauth2callback';

interface TauriInvoke {
  core: { invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> };
}

/** Verdadeiro dentro da casca desktop (Tauri), falso no navegador/Android. */
export function isDesktopApp(): boolean {
  try {
    const w = window as unknown as { __TAURI__?: TauriInvoke };
    return Boolean(w.__TAURI__?.core?.invoke);
  } catch { return false; }
}

function tauriInvoke(): TauriInvoke | null {
  const w = window as unknown as { __TAURI__?: TauriInvoke };
  return w.__TAURI__?.core?.invoke ? w.__TAURI__ : null;
}

export function getGoogleClientId(): string | null {
  const id = import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim();
  return id ? id : null;
}

/** Nome estável do arquivo de um livro no Drive: `scriptor-<id>.scriptor`. */
export function driveFileName(projectId: string): string {
  return `scriptor-${projectId}${BACKUP_EXTENSION}`;
}

/** Nome antigo (pré-0.9.0) do arquivo de um livro no Drive. */
export function legacyDriveFileName(projectId: string): string {
  return `scriptor-${projectId}${LEGACY_BACKUP_EXTENSION}`;
}

/** Verdadeiro se o nome é o antigo `scriptor-<id>.json` (a migrar no envio). */
export function isLegacyDriveFileName(name: string): boolean {
  return /^scriptor-.+\.json$/i.test(name);
}

/**
 * Id do livro a partir do nome do arquivo no Drive. Aceita o nome novo
 * (`.scriptor`) e o antigo (`.json`), para arquivos antigos continuarem
 * reconhecidos/listados.
 */
export function projectIdFromDriveFileName(name: string): string | null {
  const match = /^scriptor-(.+)\.(?:scriptor|json)$/i.exec(name);
  return match ? match[1] : null;
}

export interface DriveBackupFile {
  fileId: string;
  projectId: string;
  name: string;
  modifiedTime: string;
}

/** Marco da última sincronização de um livro (datas local e remota). */
export interface SyncBaseline {
  localUpdatedAt: string;
  remoteModifiedTime: string;
}

export type SyncDecision = 'upload' | 'download' | 'conflict' | 'none';

/**
 * Decide o que fazer com um livro comparando a versão local, a do Drive
 * e o marco da última sincronização. Nunca sobrescreve em silêncio:
 * se os dois lados mudaram desde o marco (ou não há marco e os dois
 * existem com datas diferentes), o resultado é 'conflict'.
 */
export function decideSync(input: {
  localUpdatedAt: string | null;
  remoteModifiedTime: string | null;
  baseline?: SyncBaseline;
}): SyncDecision {
  const { localUpdatedAt, remoteModifiedTime, baseline } = input;
  if (!localUpdatedAt && !remoteModifiedTime) return 'none';
  if (!remoteModifiedTime) return 'upload';
  if (!localUpdatedAt) return 'download';
  if (!baseline) {
    return localUpdatedAt === remoteModifiedTime ? 'none' : 'conflict';
  }
  const localChanged = localUpdatedAt > baseline.localUpdatedAt;
  const remoteChanged = remoteModifiedTime > baseline.remoteModifiedTime;
  if (localChanged && remoteChanged) return 'conflict';
  if (localChanged) return 'upload';
  if (remoteChanged) return 'download';
  return 'none';
}

export type DriveTransferDirection = 'sync' | 'download' | 'upload';
export type DriveTransferAction = 'upload' | 'download' | 'conflict' | 'skip';

/**
 * Plano de uma transferência em uma só direção (0.8.1): "Baixar todos"
 * nunca envia e "Enviar todos" nunca baixa. Mesmo assim, nada é
 * sobrescrito em silêncio: se o outro lado tem alterações ainda não
 * sincronizadas (ou os dois lados mudaram), o resultado é 'conflict' e
 * a interface pergunta, como na sincronização. Livro excluído neste
 * aparelho (tombstone) não ressuscita no baixar — só por importação
 * manual. No enviar, livro já igual nos dois lados é reenviado mesmo
 * assim ("enviar todos" é explícito); no baixar, livro já igual é
 * pulado.
 */
export function planDriveTransfer(
  direction: 'download' | 'upload',
  input: {
    localUpdatedAt: string | null;
    remoteModifiedTime: string | null;
    baseline?: SyncBaseline;
    /** Excluído neste aparelho e mantido no Drive. */
    tombstoned?: boolean;
  },
): DriveTransferAction {
  const { localUpdatedAt, remoteModifiedTime, baseline, tombstoned } = input;
  if (direction === 'download') {
    if (!remoteModifiedTime) return 'skip';
    if (!localUpdatedAt) return tombstoned ? 'skip' : 'download';
    const decision = decideSync({ localUpdatedAt, remoteModifiedTime, baseline });
    if (decision === 'download') return 'download';
    if (decision === 'none') return 'skip';
    // 'upload' (aparelho mais novo) ou 'conflict': baixar por cima
    // apagaria alterações locais — pergunta antes.
    return 'conflict';
  }
  if (!localUpdatedAt) return 'skip';
  if (!remoteModifiedTime) return 'upload';
  const decision = decideSync({ localUpdatedAt, remoteModifiedTime, baseline });
  if (decision === 'upload' || decision === 'none') return 'upload';
  // 'download' (Drive mais novo) ou 'conflict': enviar por cima
  // apagaria alterações do Drive — pergunta antes.
  return 'conflict';
}

/**
 * Última sincronização em forma curta (0.8.1): relativo quando recente
 * ("Sincronizado há 5 min", "há 2 h"), data curta depois
 * ("Sincronizado em 20/12 às 10:27").
 */
export function formatLastSync(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return 'Sincronizado agora há pouco';
  if (minutes < 60) return `Sincronizado há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Sincronizado há ${hours} h`;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `Sincronizado em ${day}/${month} às ${time}`;
}

/**
 * Mescla listagens de backups do Drive mantendo um arquivo por livro: o
 * mais recente. Se um livro tiver o arquivo antigo `.json` e o novo
 * `.scriptor` (ex.: outro aparelho ainda na versão anterior), ele
 * aparece uma vez só; em empate de data, o `.scriptor` vence.
 */
export function mergeDriveBackups(lists: DriveBackupFile[][]): DriveBackupFile[] {
  const byProject = new Map<string, DriveBackupFile>();
  for (const list of lists) {
    for (const file of list) {
      const current = byProject.get(file.projectId);
      if (!current
        || file.modifiedTime > current.modifiedTime
        || (file.modifiedTime === current.modifiedTime
          && isLegacyDriveFileName(current.name)
          && !isLegacyDriveFileName(file.name))) {
        byProject.set(file.projectId, file);
      }
    }
  }
  return [...byProject.values()].sort((a, b) => a.name.localeCompare(b.name));
}

let gisPromise: Promise<void> | null = null;

function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const timer = setTimeout(() => {
      gisPromise = null;
      reject(new Error('Não foi possível carregar o acesso ao Google. Confira a conexão e tente de novo.'));
    }, DRIVE_SILENT_TIMEOUT_MS);
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => {
      clearTimeout(timer);
      gisPromise = null;
      reject(new Error('Não foi possível carregar o acesso ao Google.'));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

const TOKEN_STORAGE_KEY = 'scriptor-drive-token-v1';

interface StoredToken {
  token: string;
  /** Instante de vencimento (ms desde a época). */
  expiresAt: number;
}

function readStoredToken(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    // Margem de 60s para não usar token prestes a vencer.
    if (!parsed.token || !parsed.expiresAt || parsed.expiresAt < Date.now() + 60_000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function storeToken(token: string, expiresAt: number): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, expiresAt }));
  } catch { /* sem persistência neste aparelho */ }
}

function clearStoredToken(): void {
  try { localStorage.removeItem(TOKEN_STORAGE_KEY); } catch { /* idem */ }
}

const ACCOUNT_STORAGE_KEY = 'scriptor-drive-account-v1';

/** Conta lembrada neste aparelho (foto/nome/e-mail), ou null. */
export function readStoredDriveAccount(): DriveAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveAccount>;
    const account: DriveAccount = {
      name: parsed.name ?? null,
      email: parsed.email ?? null,
      picture: parsed.picture ?? null,
    };
    return account.name || account.email ? account : null;
  } catch {
    return null;
  }
}

function storeDriveAccount(account: DriveAccount | null): void {
  try {
    if (account) localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(account));
    else localStorage.removeItem(ACCOUNT_STORAGE_KEY);
  } catch { /* sem persistência neste aparelho */ }
}

export class GoogleDriveClient {
  private token: string | null = null;
  private tokenExpiresAt: number | null = readStoredToken()?.expiresAt ?? null;
  private folderId: string | null = null;
  /** Rejeições dos logins em andamento, para o botão Cancelar destravar. */
  private pendingLoginRejects = new Set<(error: Error) => void>();
  private accountInfo: DriveAccount | null = readStoredDriveAccount();

  constructor(private clientId: string) {
    // Sessão lembrada: token ainda válido volta sem pedir login.
    this.token = readStoredToken()?.token ?? null;
  }

  get connected(): boolean {
    return this.token !== null;
  }

  /** Há um login aguardando a pessoa concluir (aba/janela do Google)? */
  get loginPending(): boolean {
    return this.pendingLoginRejects.size > 0;
  }

  /** Ms até o token vencer (null sem token): para renovar antes. */
  msUntilTokenExpiry(): number | null {
    if (!this.token || !this.tokenExpiresAt) return null;
    return this.tokenExpiresAt - Date.now();
  }

  /**
   * Cancela o login em andamento: a espera termina na hora com
   * DriveLoginCancelledError e a interface destrava, mesmo que a
   * aba/janela do Google continue aberta. No desktop também avisa o
   * lado nativo para liberar a porta de retorno. Devolve false se
   * não havia login esperando (ex.: a exclusão já estava acontecendo).
   */
  cancelPendingLogin(): boolean {
    if (this.pendingLoginRejects.size === 0) return false;
    const rejects = [...this.pendingLoginRejects];
    this.pendingLoginRejects.clear();
    for (const reject of rejects) reject(new DriveLoginCancelledError());
    const tauri = tauriInvoke();
    if (tauri) {
      void tauri.core.invoke('google_desktop_login_cancel').catch(() => undefined);
    }
    return true;
  }

  /**
   * Espera um login com limite de tempo e cancelamento. Sem isto,
   * fechar a aba do Google deixava a promessa pendurada e o app
   * travado esperando para sempre (foi o bug da exclusão no PC).
   */
  private withLoginGuard<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cancel = (error: Error) => { cleanup(); reject(error); };
      const timer = setTimeout(() => {
        cancel(new DriveLoginCancelledError(
          'O login não foi concluído (a aba do Google pode ter sido fechada). Nada foi alterado; conecte quando quiser.',
        ));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.pendingLoginRejects.delete(cancel);
      };
      this.pendingLoginRejects.add(cancel);
      promise.then(
        (value) => { cleanup(); resolve(value); },
        (error: unknown) => { cleanup(); reject(error instanceof Error ? error : new Error(String(error))); },
      );
    });
  }

  /** Foto, nome e e-mail da conta conectada (quando conhecidos). */
  get account(): DriveAccount | null {
    return this.accountInfo;
  }

  private saveAccount(account: DriveAccount | null): void {
    if (!account || (!account.name && !account.email)) return;
    this.accountInfo = account;
    storeDriveAccount(account);
  }

  /** Busca foto/nome/e-mail no userinfo do Google (melhor esforço). */
  private async fetchAccount(): Promise<boolean> {
    if (!this.token) return false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DRIVE_SILENT_TIMEOUT_MS);
      const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${this.token}` },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!response.ok) return false;
      const data = (await response.json()) as {
        name?: string; email?: string; picture?: string;
      };
      this.saveAccount({
        name: data.name ?? null,
        email: data.email ?? null,
        picture: data.picture ?? null,
      });
      return this.accountInfo !== null;
    } catch {
      return false;
    }
  }

  private saveToken(token: string, expiresAt?: number): void {
    this.token = token;
    this.tokenExpiresAt = expiresAt ?? Date.now() + 55 * 60_000;
    storeToken(token, this.tokenExpiresAt);
  }

  /**
   * Garante um token válido. Com interactive=false tenta só o caminho
   * silencioso (restaurar a sessão ao abrir o app) e devolve false se
   * não der — sem abrir tela nenhuma. Com interactive=true, abre o
   * login/consentimento quando necessário.
   */
  async connect(interactive = true): Promise<boolean> {
    if (this.token) {
      if (!this.accountInfo) {
        // Token antigo, sem os escopos de identidade: tenta o userinfo;
        // se não der e a pessoa pediu para conectar, refaz o login uma
        // vez para o Google pedir o consentimento dos novos escopos.
        const ok = await this.fetchAccount();
        if (!ok && interactive) {
          this.token = null;
          this.tokenExpiresAt = null;
          clearStoredToken();
        } else {
          return true;
        }
      } else {
        return true;
      }
    }
    const stored = readStoredToken();
    if (stored) {
      this.token = stored.token;
      this.tokenExpiresAt = stored.expiresAt;
      if (!this.accountInfo) void this.fetchAccount();
      return true;
    }
    const socialLogin = window.Capacitor?.Plugins?.SocialLogin;
    if (isNativeApp() && socialLogin) {
      await this.withLoginGuard(socialLogin.initialize({
        google: { webClientId: this.clientId, mode: 'online' },
      }), DRIVE_SILENT_TIMEOUT_MS);
      // Renovação silenciosa pela sessão já autorizada no aparelho.
      const silent = await this.nativeSilentToken(socialLogin);
      if (silent) {
        this.saveToken(silent);
        if (!this.accountInfo) void this.fetchAccount();
        return true;
      }
      if (!interactive) return false;
      const login = await this.withLoginGuard(socialLogin.login({
        provider: 'google',
        options: { scopes: GOOGLE_SCOPES },
      }), DRIVE_LOGIN_TIMEOUT_MS).catch((error: unknown) => {
        // Fechar/cancelar a tela nativa do Google é cancelamento,
        // não erro de configuração.
        if (!isDriveLoginCancelled(error)
          && error instanceof Error
          && /cancel|dismiss|closed|user.?denied/i.test(error.message)) {
          throw new DriveLoginCancelledError();
        }
        throw error;
      });
      const access = login.result?.accessToken;
      if (!access?.token) {
        throw new Error(
          'O Google não liberou o acesso ao Drive. Confira a configuração do aplicativo no Google Cloud (ver docs/GOOGLE-DRIVE.md).',
        );
      }
      const expiresAt = access.expires ? Date.parse(access.expires) : NaN;
      this.saveToken(access.token, Number.isNaN(expiresAt) ? undefined : expiresAt);
      const profile = login.result?.profile;
      if (profile) {
        this.saveAccount({
          name: profile.name ?? null,
          email: profile.email ?? null,
          picture: profile.imageUrl ?? null,
        });
      }
      if (!this.accountInfo) await this.fetchAccount();
      return true;
    }
    if (isNativeApp()) {
      if (!interactive) return false;
      throw new Error('Login do Google indisponível nesta instalação.');
    }
    if (isDesktopApp()) {
      // Desktop: nunca o GIS dentro do WebView (o Google recusa a
      // origem tauri://localhost). Sem interação, só vale o token
      // guardado (já tratado acima); com interação, navegador do
      // sistema + retorno local.
      if (!interactive) return false;
      const { token, expiresIn } = await this.desktopToken();
      this.saveToken(token, Date.now() + (expiresIn ?? 3600) * 1000);
      if (!this.accountInfo) await this.fetchAccount();
      return true;
    }
    try {
      const { token, expiresIn } = await this.webToken(interactive);
      this.saveToken(token, Date.now() + (expiresIn ?? 3600) * 1000);
      if (!this.accountInfo) await this.fetchAccount();
      return true;
    } catch (error) {
      if (!interactive) return false;
      throw error;
    }
  }

  /** Token da sessão nativa já autorizada, sem abrir tela de login. */
  private async nativeSilentToken(
    socialLogin: NonNullable<NonNullable<Window['Capacitor']>['Plugins']>['SocialLogin'],
  ): Promise<string | null> {
    if (!socialLogin?.getAuthorizationCode) return null;
    try {
      if (socialLogin.isLoggedIn) {
        const { isLoggedIn } = await this.withLoginGuard(socialLogin.isLoggedIn({ provider: 'google' }), DRIVE_SILENT_TIMEOUT_MS);
        if (!isLoggedIn) return null;
      }
      const first = await this.withLoginGuard(socialLogin.getAuthorizationCode({ provider: 'google' }), DRIVE_SILENT_TIMEOUT_MS);
      if (first.accessToken) return first.accessToken;
      // Token vencido: o plugin renova e tentamos de novo uma vez.
      if (socialLogin.refresh) {
        await this.withLoginGuard(socialLogin.refresh({
          provider: 'google',
          options: { scopes: GOOGLE_SCOPES },
        }), DRIVE_SILENT_TIMEOUT_MS);
        const second = await this.withLoginGuard(socialLogin.getAuthorizationCode({ provider: 'google' }), DRIVE_SILENT_TIMEOUT_MS);
        return second.accessToken ?? null;
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Login no desktop pelo navegador do sistema (comando Rust). */
  private async desktopToken(): Promise<{ token: string; expiresIn?: number }> {
    const tauri = tauriInvoke();
    if (!tauri) throw new Error('Login do Google indisponível nesta instalação.');
    try {
      const result = await this.withLoginGuard(
        tauri.core.invoke<{ accessToken: string; expiresIn?: number }>(
          'google_desktop_login',
          {
            clientId: this.clientId,
            scope: GOOGLE_SCOPES.join(' '),
            // Conta já conhecida: o Google pula a escolha de conta e
            // costuma pedir só a confirmação, sem senha de novo.
            loginHint: this.accountInfo?.email ?? undefined,
          },
        ),
        DRIVE_LOGIN_TIMEOUT_MS,
      );
      if (!result.accessToken) {
        throw new Error('O Google não devolveu o acesso ao Drive. Tente conectar de novo.');
      }
      return { token: result.accessToken, expiresIn: result.expiresIn };
    } catch (error) {
      if (isDriveLoginCancelled(error)) throw error;
      const raw = error instanceof Error ? error.message : String(error);
      if (/login cancelado|não foi concluído/i.test(raw)) {
        throw new DriveLoginCancelledError(
          'O login não foi concluído (a aba do Google pode ter sido fechada). Nada foi alterado; conecte quando quiser.',
        );
      }
      // O comando Rust já devolve mensagem clara e acionável; garante
      // a dica do cadastro do redirect (causa do redirect_uri_mismatch).
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(message.includes('redirect')
        ? message
        : `${message} Se o Google mostrou erro de redirecionamento (redirect_uri_mismatch), ` +
          `cadastre ${GOOGLE_DESKTOP_REDIRECT_URI} nos URIs de redirecionamento autorizados ` +
          'do cliente OAuth Web (ver docs/GOOGLE-DRIVE.md) e tente de novo.');
    }
  }

  private async webToken(interactive: boolean): Promise<{ token: string; expiresIn?: number }> {
    await this.withLoginGuard(
      loadGoogleIdentityServices(),
      interactive ? DRIVE_LOGIN_TIMEOUT_MS : DRIVE_SILENT_TIMEOUT_MS,
    );
    const oauth2 = window.google?.accounts.oauth2;
    if (!oauth2) throw new Error('Acesso ao Google indisponível neste navegador.');
    return this.withLoginGuard(new Promise((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: this.clientId,
        scope: GOOGLE_SCOPES.join(' '),
        callback: (response) => {
          if (response.access_token) {
            resolve({ token: response.access_token, expiresIn: response.expires_in });
          } else {
            reject(new Error(
              `O Google não autorizou o acesso ao Drive${response.error ? ` (${response.error})` : ''}. ` +
              'Confira se a conta aceitou as permissões; se o erro persistir, a origem deste site pode não estar autorizada no cliente OAuth (ver docs/GOOGLE-DRIVE.md).',
            ));
          }
        },
        error_callback: (error) => reject(error.type === 'popup_closed'
          ? new DriveLoginCancelledError()
          : new Error(
            `A janela de login do Google foi fechada ou bloqueada${error.type ? ` (${error.type})` : ''}. ` +
            'Permita janelas pop-up para este site e tente conectar de novo.',
          )),
      });
      // 'none' = renovação silenciosa: sem tela; se precisar de
      // interação, o Google devolve erro e a pessoa toca em Conectar.
      // Conta já conhecida: pula a escolha de conta quando o Google
      // permite, reduzindo o login a uma confirmação.
      client.requestAccessToken(interactive
        ? (this.accountInfo?.email ? { hint: this.accountInfo.email } : {})
        : { prompt: 'none' });
    }), interactive ? DRIVE_LOGIN_TIMEOUT_MS : DRIVE_SILENT_TIMEOUT_MS);
  }

  disconnect(): void {
    if (this.token && isDesktopApp()) {
      // Sem GIS no desktop: revoga direto no endpoint do Google.
      void fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(this.token)}`, {
        method: 'POST',
      }).catch(() => undefined);
    } else if (this.token && !isNativeApp()) {
      window.google?.accounts.oauth2.revoke(this.token);
    }
    if (isNativeApp()) {
      try {
        void Promise.resolve(window.Capacitor?.Plugins?.SocialLogin?.logout({ provider: 'google' }))
          .catch(() => undefined);
      } catch { /* já desconectado localmente */ }
    }
    this.token = null;
    this.tokenExpiresAt = null;
    this.folderId = null;
    this.accountInfo = null;
    clearStoredToken();
    storeDriveAccount(null);
  }

  private async request(path: string, init: RequestInit = {}, retried = false): Promise<Response> {
    if (!this.token) throw new Error('Google Drive não conectado.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DRIVE_REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(path, {
        ...init,
        signal: controller.signal,
        headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) },
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error('O Google Drive demorou demais para responder. Confira a conexão e tente de novo.');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 401) {
      // Token vencido no meio do uso: renova em silêncio e repete uma vez.
      const previous = this.token;
      this.token = null;
      this.tokenExpiresAt = null;
      clearStoredToken();
      if (!retried && (await this.connect(false).catch(() => false)) && this.token !== previous) {
        return this.request(path, init, true);
      }
      throw new Error('A sessão do Google Drive expirou. Conecte novamente.');
    }
    if (!response.ok) {
      throw new Error(`Google Drive respondeu com erro ${response.status}.`);
    }
    return response;
  }

  /** Localiza a pasta "Scriptor" ou cria uma nova. */
  async ensureFolder(): Promise<string> {
    if (this.folderId) return this.folderId;
    const query = encodeURIComponent(
      `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    );
    const found = await this.request(`${DRIVE_API}/files?q=${query}&fields=files(id,name)`);
    const data = (await found.json()) as { files?: { id: string }[] };
    if (data.files?.[0]) {
      this.folderId = data.files[0].id;
      return this.folderId;
    }
    const created = await this.request(`${DRIVE_API}/files`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const folder = (await created.json()) as { id: string };
    this.folderId = folder.id;
    return this.folderId;
  }

  async listBackups(): Promise<DriveBackupFile[]> {
    const folderId = await this.ensureFolder();
    const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const response = await this.request(
      `${DRIVE_API}/files?q=${query}&fields=files(id,name,modifiedTime)&pageSize=1000`,
    );
    const data = (await response.json()) as {
      files?: { id: string; name: string; modifiedTime: string }[];
    };
    const files = (data.files ?? []).flatMap((file) => {
      const projectId = projectIdFromDriveFileName(file.name);
      return projectId
        ? [{ fileId: file.id, projectId, name: file.name, modifiedTime: file.modifiedTime }]
        : [];
    });
    return mergeDriveBackups([files]);
  }

  /**
   * Envia o backup do livro (cria ou atualiza o arquivo no Drive),
   * sempre com o nome novo `scriptor-<id>.scriptor`. Se o arquivo
   * existente ainda é o antigo `.json`, ele é atualizado e renomeado
   * no mesmo envio (migração sem duplicar). Sem `existingFileId`,
   * procura antes um arquivo do livro (novo ou antigo) para atualizar
   * em vez de criar outro.
   */
  async uploadBackup(project: Project, existingFileId?: string): Promise<DriveBackupFile> {
    const folderId = await this.ensureFolder();
    if (!existingFileId) {
      const found = await this.listBackups().catch(() => [] as DriveBackupFile[]);
      existingFileId = found.find((f) => f.projectId === project.id)?.fileId;
    }
    const name = driveFileName(project.id);
    // No PATCH, `name` nos metadados renomeia o arquivo antigo .json.
    const metadata = existingFileId ? { name } : { name, parents: [folderId] };
    const boundary = `scriptor-${Math.random().toString(36).slice(2)}`;
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
      `${serializeBackup(project)}\r\n--${boundary}--`;
    const url = existingFileId
      ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,name,modifiedTime`
      : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime`;
    const response = await this.request(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    const file = (await response.json()) as { id: string; name: string; modifiedTime: string };
    return { fileId: file.id, projectId: project.id, name: file.name, modifiedTime: file.modifiedTime };
  }

  /** Exclui definitivamente o arquivo de backup do Drive. */
  async deleteBackup(fileId: string): Promise<void> {
    await this.request(`${DRIVE_API}/files/${fileId}`, { method: 'DELETE' });
  }

  async downloadBackup(file: DriveBackupFile): Promise<Project> {
    const response = await this.request(`${DRIVE_API}/files/${file.fileId}?alt=media`);
    return parseBackup(await response.text());
  }
}
