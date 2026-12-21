import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_DESKTOP_REDIRECT_URI, isDesktopApp } from '../src/drive';
import { APP_VERSION } from '../src/updates';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const drive = readFileSync(new URL('../src/drive.ts', import.meta.url), 'utf8');
const libRs = readFileSync(
  new URL('../../../apps/desktop/src-tauri/src/lib.rs', import.meta.url), 'utf8',
);
const tauriConf = JSON.parse(readFileSync(
  new URL('../../../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8',
)) as {
  version: string;
  app: { windows: { maximized?: boolean }[]; security: { csp: string } };
};

afterEach(() => vi.unstubAllGlobals());

describe('login do Drive no desktop (0.6.4)', () => {
  it('detecta a casca Tauri e não confunde com navegador', () => {
    vi.stubGlobal('window', {});
    expect(isDesktopApp()).toBe(false);
    vi.stubGlobal('window', { __TAURI__: { core: { invoke: () => Promise.resolve() } } });
    expect(isDesktopApp()).toBe(true);
  });

  it('desktop nunca usa o GIS dentro do WebView: navegador do sistema + loopback', () => {
    expect(GOOGLE_DESKTOP_REDIRECT_URI).toBe('http://127.0.0.1:47821/oauth2callback');
    expect(drive).toContain("invoke<{ accessToken: string; expiresIn?: number }>(");
    expect(drive).toContain("'google_desktop_login'");
    // O ramo desktop vem antes do fluxo web (GIS).
    expect(drive.indexOf('isDesktopApp()')).toBeLessThan(drive.indexOf('this.webToken(interactive)'));
    expect(libRs).toContain('google_desktop_login');
    expect(libRs).toContain('127.0.0.1');
    expect(libRs).toContain('47821');
    expect(libRs).toContain('redirect_uri_mismatch');
  });

  it('erro do fluxo web é acionável, nunca só "não autorizado"', () => {
    expect(drive).not.toContain("new Error('Acesso ao Google Drive não autorizado.')");
    expect(drive).toContain('origem deste site pode não estar autorizada');
  });

  it('CSP do desktop libera userinfo, revogação e foto da conta', () => {
    expect(tauriConf.app.security.csp).toContain('https://openidconnect.googleapis.com');
    expect(tauriConf.app.security.csp).toContain('https://oauth2.googleapis.com');
    expect(tauriConf.app.security.csp).toContain('https://*.googleusercontent.com');
  });
});

describe('navegação do PC e janela (0.6.4)', () => {
  it('abas do livro no topo do PC, com saída para o editor', () => {
    expect(app).toContain('topbar-nav pc-only');
    expect(app).toContain('Voltar ao editor');
    expect(css).toContain('.topbar-nav-btn.active');
  });

  it('botão Painel em Fichas/Ferramentas volta ao editor, sem lateral vazia', () => {
    expect(app).toContain("props.tab === 'fichas' || props.tab === 'ferramentas'");
    expect(css).toContain('.workspace.panel-closed[data-tab="ferramentas"] .workspace-body');
  });

  it('painel fechado some de verdade (sem quebrar a grade de 3 colunas)', () => {
    // A regra display:block !important de 760px impedia esconder a
    // Estrutura: ela ocupava a coluna flexível e Ferramentas quebrava
    // para baixo. O estado fechado precisa de !important próprio.
    expect(css).toContain('.workspace.panel-closed .side-panel { display: none !important; }');
    expect(css).toContain('grid-template-columns: 260px 1fr 320px');
    expect(css).toContain('grid-template-columns: 300px 1fr 360px');
    expect(css).toContain('.workspace.panel-closed .workspace-body { grid-template-columns: 1fr 320px; }');
  });

  it('botão Painel mostra se está aberto ou fechado', () => {
    expect(app).toContain('panel-toggle');
    expect(app).toContain('aria-pressed=');
    expect(app).toContain("'Ocultar painel de estrutura'");
    expect(app).toContain("'Mostrar painel de estrutura'");
    expect(css).toContain('.panel-toggle.active');
  });

  it('desktop abre maximizado e na versão atual', () => {
    expect(tauriConf.app.windows[0].maximized).toBe(true);
    expect(tauriConf.version).toBe(APP_VERSION);
  });
});
