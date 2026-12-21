import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/ui/App.tsx');
const css = read('../src/styles.css');

describe('0.7.1 — contagem de palavras enxuta', () => {
  it('só o total do livro, no cabeçalho da Estrutura', () => {
    expect(app.match(/palavras/g)).toHaveLength(1);
    expect(app).toContain('{projectWordCount(p)} palavras');
    expect(app).not.toContain('pal.');
    expect(app).not.toContain('countWords');
    expect(css).not.toContain('.tree-words');
  });

  it('editor mobile: barra em uma linha, ⋯ ao lado das ações', () => {
    expect(css).toContain('.format-strip { flex-wrap: nowrap; overflow: hidden; }');
    expect(app).toContain('aria-label="Opções do editor"');
  });

  it('configurações mobile: botão abaixo do texto, sem truncar palavras', () => {
    expect(css).toContain('.settings-row:has(> .btn) .row-main { flex: 1 1 calc(100% - 54px); }');
    expect(css).toContain('.settings-row > .btn { margin-left: 54px; }');
    expect(css).toContain('.settings-row .row-title, .settings-row .row-desc');
    expect(css).toContain('overflow-wrap: normal; word-break: normal;');
  });
});
