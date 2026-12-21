import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('0.10.1 — correções mobile e select de gêneros', () => {
  it('só as opções descem: ícone, título e descrição juntos no cabeçalho', () => {
    // As linhas empilhadas agrupam ícone + texto num cabeçalho
    // próprio; o segmentado é o único item que vai para baixo.
    // (Eram 2 na 0.10.1; o Tema entrou no mesmo padrão em
    // 2026-12-21, quando as opções passaram a ocupar a largura toda.)
    expect(app.match(/settings-row-head/g)).toHaveLength(3);
    expect(css).toContain('.settings-row-head {');
    expect(css).toMatch(/\.settings-row-head \{[^}]*display: flex/);
    expect(css).toContain('.settings-row-head { flex: 1 1 100%; gap: 10px; }');
    expect(css).toContain('order: 3; flex: 1 1 100%');
    // O título não é mais empurrado para baixo do ícone.
    expect(css).not.toContain('.settings-row-stacked .row-main { flex: 1 1 calc(100% - 50px); }');
  });

  it('selo "Para o seu gênero" removido na 0.11.0', () => {
    expect(app).not.toContain('genre-badge');
    expect(css).not.toContain('.genre-badge');
  });

  it('gêneros em select com lista marcável, sem chips soltos', () => {
    expect(app).toContain('genre-select-btn');
    expect(app).toContain('aria-haspopup="listbox"');
    expect(app).toContain('aria-multiselectable="true"');
    expect(app).toContain('role="option"');
    expect(app).not.toContain('genre-chip');
    expect(css).not.toContain('.genre-chip');
    expect(css).toContain('.genre-select-menu');
    expect(css).toContain('.genre-option.active .genre-check');
    // Mesmo componente ao criar e ao alterar em Ferramentas → Livro.
    expect(app.match(/<GenrePicker/g)).toHaveLength(2);
    // "Outro" continua exclusivo.
    expect(app).toContain("value.includes('outro') ? [] : ['outro']");
  });
});
