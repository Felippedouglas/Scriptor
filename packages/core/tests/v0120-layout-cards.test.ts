import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');

describe('cartões de layout compactos (correção local pós-0.12.0)', () => {
  it('prévia é miniatura lateral, sem altura mínima gigante', () => {
    expect(css).toMatch(/\.layout-card \{[^}]*flex-direction: row/);
    expect(css).toMatch(/\.layout-preview \{[^}]*flex: 0 0 128px/);
    expect(css).not.toMatch(/\.layout-preview \{[^}]*min-height/);
  });

  it('prévia mostra no máximo 6 linhas e resume o resto', () => {
    expect(app).toContain('lines.slice(0, 6)');
    expect(app).toContain('layout-more');
    expect(app).toContain('layout-card-text');
    expect(app).toContain('layout-card-check');
  });
});
