import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Pedido de Felipe em 2026-12-21 (captura das Configurações no PC):
// layout horrível, cartões desiguais e painel Detalhes vazio;
// separar "Sobre o app" de Aparência e Escrita.
describe('0.12.2 — Configurações equilibradas (substituído na 0.12.3)', () => {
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

  it('seções empilhadas sem grade, no PC e no celular (0.12.3)', () => {
    expect(app).not.toContain('settings-grid');
    for (const cls of ['settings-drive', 'settings-library', 'settings-appearance', 'settings-about']) {
      expect(app).toContain(cls);
    }
    const finalBlock = css.slice(css.indexOf('0.12.3: Configurações simples'));
    expect(finalBlock).toContain('.settings-page { max-width: 860px; }');
    expect(finalBlock).toMatch(/\.settings-main \{\s*display: flex; flex-direction: column;/);
    expect(finalBlock).not.toContain('grid-template-columns: repeat(2');
  });

  it('sem painel Detalhes nem dicas de hover (0.12.3)', () => {
    expect(app).not.toContain('settings-detail');
    expect(app).not.toContain('Passe o mouse sobre outra opção');
    expect(app).not.toContain('setSettingsDetail');
  });
});
