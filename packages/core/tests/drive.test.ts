import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GoogleDriveClient, decideSync, driveFileName, mergeDriveBackups,
  projectIdFromDriveFileName,
} from '../src/drive';

describe('nome de arquivo no Drive', () => {
  it('é estável por id do livro e reversível', () => {
    expect(driveFileName('abc123')).toBe('scriptor-abc123.scriptor');
    expect(projectIdFromDriveFileName('scriptor-abc123.json')).toBe('abc123');
    expect(projectIdFromDriveFileName('outro.json')).toBeNull();
    expect(projectIdFromDriveFileName('scriptor-abc123.txt')).toBeNull();
  });
});

describe('decisão de sincronização', () => {
  const base = { localUpdatedAt: '2026-12-20T10:00:00Z', remoteModifiedTime: '2026-12-20T10:00:05Z' };

  it('sem arquivo no Drive, envia; sem livro local, baixa', () => {
    expect(decideSync({ localUpdatedAt: base.localUpdatedAt, remoteModifiedTime: null })).toBe('upload');
    expect(decideSync({ localUpdatedAt: null, remoteModifiedTime: base.remoteModifiedTime })).toBe('download');
    expect(decideSync({ localUpdatedAt: null, remoteModifiedTime: null })).toBe('none');
  });

  it('só o local mudou desde o marco: envia', () => {
    expect(decideSync({
      localUpdatedAt: '2026-12-20T11:00:00Z',
      remoteModifiedTime: base.remoteModifiedTime,
      baseline: base,
    })).toBe('upload');
  });

  it('só o Drive mudou desde o marco: baixa', () => {
    expect(decideSync({
      localUpdatedAt: base.localUpdatedAt,
      remoteModifiedTime: '2026-12-20T11:00:00Z',
      baseline: base,
    })).toBe('download');
  });

  it('os dois mudaram: conflito, nunca sobrescreve em silêncio', () => {
    expect(decideSync({
      localUpdatedAt: '2026-12-20T11:00:00Z',
      remoteModifiedTime: '2026-12-20T11:30:00Z',
      baseline: base,
    })).toBe('conflict');
  });

  it('sem marco e datas diferentes: conflito; datas iguais: nada a fazer', () => {
    expect(decideSync({
      localUpdatedAt: '2026-12-20T11:00:00Z',
      remoteModifiedTime: '2026-12-20T10:00:00Z',
    })).toBe('conflict');
    expect(decideSync({
      localUpdatedAt: '2026-12-20T10:00:00Z',
      remoteModifiedTime: '2026-12-20T10:00:00Z',
    })).toBe('none');
  });

  it('nada mudou desde o marco: nada a fazer', () => {
    expect(decideSync({ ...base, baseline: base })).toBe('none');
  });
});

describe('mescla de listagens do Drive', () => {
  it('mantém a versão mais recente por livro', () => {
    const merged = mergeDriveBackups([
      [{ fileId: '1', projectId: 'a', name: 'scriptor-a.json', modifiedTime: '2026-12-20T10:00:00Z' }],
      [
        { fileId: '2', projectId: 'a', name: 'scriptor-a.json', modifiedTime: '2026-12-20T12:00:00Z' },
        { fileId: '3', projectId: 'b', name: 'scriptor-b.json', modifiedTime: '2026-12-20T09:00:00Z' },
      ],
    ]);
    expect(merged.map((f) => f.fileId)).toEqual(['2', '3']);
  });
});

describe('login nativo (app Capacitor)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('usa o plugin social com drive.file + identidade e guarda o token', async () => {
    const initialize = vi.fn(async () => undefined);
    const login = vi.fn(async () => ({
      result: { accessToken: { token: 'token-nativo' } },
    }));
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { SocialLogin: { initialize, login, logout: async () => undefined } },
      },
    });
    const client = new GoogleDriveClient('web-client-id');
    await client.connect(true);
    expect(initialize).toHaveBeenCalledWith({
      google: { webClientId: 'web-client-id', mode: 'online' },
    });
    expect(login).toHaveBeenCalledWith({
      provider: 'google',
      options: { scopes: ['https://www.googleapis.com/auth/drive.file', 'openid', 'profile', 'email'] },
    });
    expect(client.connected).toBe(true);
  });

  it('sem token liberado, erro claro de configuração', async () => {
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          SocialLogin: {
            initialize: async () => undefined,
            login: async () => ({ result: { accessToken: null } }),
            logout: async () => undefined,
          },
        },
      },
    });
    const client = new GoogleDriveClient('web-client-id');
    await expect(client.connect(true)).rejects.toThrow(/não liberou o acesso ao Drive/);
    expect(client.connected).toBe(false);
  });
});

describe('sessão persistente do Drive', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const storageStub = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
      removeItem: (k: string) => { data.delete(k); },
      data,
    };
  };

  it('token guardado e válido restaura a conexão sem login', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', storageStub({
      'scriptor-drive-token-v1': JSON.stringify({
        token: 'token-guardado', expiresAt: Date.now() + 30 * 60_000,
      }),
    }));
    const client = new GoogleDriveClient('web-client-id');
    expect(client.connected).toBe(true);
    await expect(client.connect(false)).resolves.toBe(true);
  });

  it('token vencido não restaura; renovação silenciosa que falha devolve false', async () => {
    vi.stubGlobal('window', {
      google: {
        accounts: {
          oauth2: {
            initTokenClient: (config: { error_callback?: () => void }) => ({
              requestAccessToken: () => config.error_callback?.(),
            }),
            revoke: () => undefined,
          },
        },
      },
    });
    vi.stubGlobal('localStorage', storageStub({
      'scriptor-drive-token-v1': JSON.stringify({
        token: 'token-vencido', expiresAt: Date.now() - 1000,
      }),
    }));
    const client = new GoogleDriveClient('web-client-id');
    expect(client.connected).toBe(false);
    await expect(client.connect(false)).resolves.toBe(false);
    expect(client.connected).toBe(false);
  });

  it('Android: sessão já autorizada renova sem abrir a tela de login', async () => {
    const login = vi.fn(async () => ({ result: { accessToken: { token: 'novo' } } }));
    const storage = storageStub();
    vi.stubGlobal('window', {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          SocialLogin: {
            initialize: async () => undefined,
            login,
            logout: async () => undefined,
            isLoggedIn: async () => ({ isLoggedIn: true }),
            getAuthorizationCode: async () => ({ accessToken: 'token-silencioso' }),
          },
        },
      },
    });
    vi.stubGlobal('localStorage', storage);
    const client = new GoogleDriveClient('web-client-id');
    await expect(client.connect(false)).resolves.toBe(true);
    expect(login).not.toHaveBeenCalled();
    expect(client.connected).toBe(true);
    expect(storage.data.get('scriptor-drive-token-v1')).toContain('token-silencioso');
  });

  it('desconectar apaga o token guardado', async () => {
    const storage = storageStub({
      'scriptor-drive-token-v1': JSON.stringify({
        token: 'token-guardado', expiresAt: Date.now() + 30 * 60_000,
      }),
    });
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', storage);
    const client = new GoogleDriveClient('web-client-id');
    client.disconnect();
    expect(client.connected).toBe(false);
    expect(storage.data.has('scriptor-drive-token-v1')).toBe(false);
  });
});
