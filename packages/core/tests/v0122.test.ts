import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DRIVE_LOGIN_TIMEOUT_MS, GoogleDriveClient, isDriveLoginCancelled,
} from '../src/drive';
import { APP_VERSION } from '../src/updates';

const appSource = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const rustSource = readFileSync(
  new URL('../../../apps/desktop/src-tauri/src/lib.rs', import.meta.url), 'utf8',
);

describe('0.12.2 — login do Drive cancelável', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('versão atual', () => {
    expect(APP_VERSION).toBe('0.12.4');
  });

  it('cancelar destrava um login nativo que nunca responde', async () => {
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          SocialLogin: {
            initialize: async () => undefined,
            // Tela do Google aberta e fechada sem concluir: nunca resolve.
            login: vi.fn(() => new Promise(() => undefined)),
            logout: async () => undefined,
          },
        },
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
    });
    const client = new GoogleDriveClient('web-client-id');
    const pending = client.connect(true);
    const social = (window as unknown as {
      Capacitor: { Plugins: { SocialLogin: { login: ReturnType<typeof vi.fn> } } };
    }).Capacitor.Plugins.SocialLogin;
    await vi.waitFor(() => expect(social.login).toHaveBeenCalled());
    expect(client.loginPending).toBe(true);
    expect(client.cancelPendingLogin()).toBe(true);
    await expect(pending).rejects.toSatisfy(isDriveLoginCancelled);
    expect(client.loginPending).toBe(false);
    expect(client.connected).toBe(false);
    // Sem login esperando, cancelar não faz nada (exclusão em curso).
    expect(client.cancelPendingLogin()).toBe(false);
  });

  it('login web fechado (popup_closed) vira cancelamento, não erro', async () => {
    vi.stubGlobal('window', {
      google: {
        accounts: {
          oauth2: {
            initTokenClient: (config: {
              error_callback?: (e: { type?: string }) => void;
            }) => ({
              requestAccessToken: () => config.error_callback?.({ type: 'popup_closed' }),
            }),
            revoke: () => undefined,
          },
        },
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
    });
    const client = new GoogleDriveClient('web-client-id');
    await expect(client.connect(true)).rejects.toSatisfy(isDriveLoginCancelled);
  });

  it('espera pelo login tem limite de tempo', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {
      google: {
        accounts: {
          oauth2: {
            initTokenClient: () => ({ requestAccessToken: () => undefined }),
            revoke: () => undefined,
          },
        },
      },
    });
    vi.stubGlobal('localStorage', {
      getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
    });
    const client = new GoogleDriveClient('web-client-id');
    const pending = client.connect(true);
    const assertion = expect(pending).rejects.toSatisfy(isDriveLoginCancelled);
    await vi.advanceTimersByTimeAsync(DRIVE_LOGIN_TIMEOUT_MS + 1);
    await assertion;
  });

  it('interface oferece cancelar a espera e explica a sessão', () => {
    expect(appSource).toContain('Cancelar espera');
    expect(appSource).toContain('Login cancelado: o livro não foi excluído');
    expect(appSource).toContain('Cancelar espera do login');
    expect(appSource).toContain('A sessão se renova sozinha');
    expect(appSource).not.toContain('nenhuma senha'); // bastidor removido na 0.12.3
  });

  it('desktop: comando de cancelar, limite de 120s e conta indicada', () => {
    expect(rustSource).toContain('google_desktop_login_cancel');
    expect(rustSource).toContain('Duration::from_secs(120)');
    expect(rustSource).toContain('login_hint');
    expect(rustSource).toContain('Login cancelado.');
  });
});
