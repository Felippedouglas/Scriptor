import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GoogleDriveClient, decideSync, driveFileName, mergeDriveBackups,
  projectIdFromDriveFileName,
} from '../src/drive';

describe('nome de arquivo no Drive', () => {
  it('é estável por id do livro e reversível', () => {
    expect(driveFileName('abc123')).toBe('scriptor-abc123.json');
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

  it('usa o plugin social com escopo drive.file e guarda o token', async () => {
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
      options: { scopes: ['https://www.googleapis.com/auth/drive.file'] },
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
