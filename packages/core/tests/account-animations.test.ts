import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_SCOPES, GoogleDriveClient, readStoredDriveAccount } from '../src/drive';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');

function storageStub(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('conta do Google Drive (0.6.3)', () => {
  it('pede drive.file + identidade básica, nada além', () => {
    expect(GOOGLE_SCOPES).toEqual([
      'https://www.googleapis.com/auth/drive.file', 'openid', 'profile', 'email',
    ]);
  });

  it('conta lembrada é lida do aparelho e some ao desconectar', () => {
    vi.stubGlobal('localStorage', storageStub({
      'scriptor-drive-account-v1': JSON.stringify({
        name: 'Maria Silva', email: 'maria@exemplo.com', picture: 'https://exemplo.com/foto.jpg',
      }),
    }));
    expect(readStoredDriveAccount()).toEqual({
      name: 'Maria Silva', email: 'maria@exemplo.com', picture: 'https://exemplo.com/foto.jpg',
    });
    const client = new GoogleDriveClient('client-id');
    expect(client.account?.email).toBe('maria@exemplo.com');
    client.disconnect();
    expect(client.account).toBeNull();
    expect(readStoredDriveAccount()).toBeNull();
  });

  it('sem conta guardada, devolve null (interface usa ícone/inicial)', () => {
    vi.stubGlobal('localStorage', storageStub());
    expect(readStoredDriveAccount()).toBeNull();
  });

  it('configurações mostram foto ou ícone genérico, nome e e-mail', () => {
    expect(app).toContain('account-avatar');
    expect(app).toContain('account-generic');
    expect(app).toContain('onError');
    expect(app).toContain('driveAccount?.email');
  });
});

describe('animações e safe-area (0.6.3)', () => {
  it('páginas de topo rolam dentro da área segura', () => {
    expect(css).toContain('height: calc(100dvh - var(--safe-top))');
    expect(css).toContain('margin-top: var(--safe-top)');
  });

  it('telas/abas entram suaves e respeitam prefers-reduced-motion', () => {
    expect(css).toContain('@keyframes view-in');
    expect(css).toContain('.tab-enter');
    expect(css).toContain('.editor-pane:not([hidden])');
    const reduced = css.slice(css.lastIndexOf('prefers-reduced-motion'));
    expect(reduced).toContain('.tab-enter');
  });

  it('folhas/modais saem animados ao fechar', () => {
    expect(css).toContain('.sheet-backdrop.closing');
    expect(css).toContain('@keyframes sheet-leave');
  });
});
