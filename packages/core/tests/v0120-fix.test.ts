import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const components = readFileSync(new URL('../src/ui/components.tsx', import.meta.url), 'utf8');

describe('correção local pós-0.12.0: páginas do livro na Estrutura e folhas', () => {
  it('item de página não usa a classe .page (página inteira) na Estrutura', () => {
    expect(app).toContain('tree-row tree-${node.type}');
    expect(app).not.toContain('tree-row ${node.type}');
    expect(app).toContain('layout-line layout-${node.type}');
  });

  it('folha empilha título e descrição, sem nowrap cortando o detalhe', () => {
    expect(components).toContain('sheet-item-text');
    expect(css).toContain('.sheet-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column;');
    expect(css).not.toMatch(/\.sheet-item-detail \{[^}]*white-space: nowrap/);
  });
});
