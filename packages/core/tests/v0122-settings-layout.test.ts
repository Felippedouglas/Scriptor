import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Pedido de Felipe em 2026-12-21 (captura das Configurações no PC):
// layout horrível, cartões desiguais e painel Detalhes vazio;
// separar "Sobre o app" de Aparência e Escrita.
describe('0.12.2 — Configurações equilibradas', () => {
  it('Sobre o app é seção própria, fora de Aparência e escrita', () => {
    expect(app).toContain('className="settings-group settings-about" aria-label="Sobre o app"');
    expect(app).toContain('<div className="group-label">Sobre o app</div>');
    expect(app).toContain('aria-label="Aparência e escrita"');
    expect(app).not.toContain('aria-label="Aparência e sobre"');
    const appearance = app.slice(app.indexOf('settings-appearance'), app.indexOf('settings-about'));
    expect(appearance).toContain('Lembrete de backup');
    expect(appearance).not.toContain('Atualizações');
    expect(appearance).not.toContain('Ver tutorial');
    const about = app.slice(app.indexOf('settings-about'));
    expect(about).toContain('Atualizações');
    expect(about).toContain('Ver tutorial');
  });

  it('quatro cartões em grade 2×2 no PC largo, sem settings-grid torta', () => {
    expect(app).not.toContain('settings-grid');
    for (const cls of ['settings-drive', 'settings-library', 'settings-appearance', 'settings-about']) {
      expect(app).toContain(cls);
      expect(css).toContain(`.${cls} { grid-column:`);
    }
    expect(css).toMatch(/@media \(min-width: 1240px\) \{\s*\.settings-main \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    // Linhas dividem a altura: pares alinhados, sem vazio no fim.
    expect(css).toContain('.settings-main .settings-group > .list-row { flex: 1 1 auto; }');
  });

  it('Detalhes só no hover, altura total e sem vazio feio', () => {
    expect(app).toContain('settings-detail-hint');
    expect(css).toMatch(/\.settings-detail-hint \{[^}]*margin-top: auto;/);
    expect(css).toMatch(/\.settings-layout \{ grid-template-columns: minmax\(0, 1fr\) 320px;/);
    expect(css).toContain('height: calc(100dvh - var(--safe-top) - 64px);');
  });

  it('mobile/tablet empilha e esconde o painel', () => {
    expect(css).toMatch(/@media \(max-width: 899px\) \{\s*\.settings-layout \{ grid-template-columns: minmax\(0, 1fr\); \}\s*\.settings-detail \{ display: none; \}/);
  });
});
