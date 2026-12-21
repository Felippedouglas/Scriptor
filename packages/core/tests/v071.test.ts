import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/ui/App.tsx');
const css = read('../src/styles.css');

describe('0.7.1 — contagem de palavras enxuta', () => {
  it('só o total do livro, no cabeçalho da Estrutura', () => {
    // 0.8.0: "palavras" também aparece nas telas de Estatísticas/Sprint/
    // Análise; o que a 0.7.1 garante é o total uma única vez na Estrutura
    // e nenhuma contagem por cena espalhada pela interface.
    expect(app.match(/\{projectWordCount\(p\)\} palavras/g)).toHaveLength(1);
    expect(app).not.toContain('pal.');
    expect(css).not.toContain('.tree-words');
  });

  it('editor mobile: barra em uma linha, ⋯ ao lado das ações', () => {
    expect(css).toContain('.format-strip { flex-wrap: nowrap; overflow: hidden; }');
    expect(app).toContain('aria-label="Opções do editor"');
  });

  it('configurações mobile: botão ao lado do texto, sem truncar palavras', () => {
    // 0.8.0: botão em linha abaixo ficou feio; voltou para o lado do
    // texto, compacto e em uma linha só, sem quebrar palavras.
    expect(css).toContain('.settings-row { flex-wrap: nowrap; gap: 10px; }');
    expect(css).toContain('white-space: nowrap;');
    expect(css).not.toContain('margin-left: 54px');
    expect(css).not.toContain('margin-left: 51px');
    expect(css).toContain('.settings-row .row-title, .settings-row .row-desc');
    expect(css).toContain('overflow-wrap: normal; word-break: normal;');
  });
});
