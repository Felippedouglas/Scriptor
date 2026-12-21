import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Pedido de Felipe em 2026-12-21 (captura das Configurações mobile,
// v0.11.0): "as opções devem ocupar todo o espaço da div.
// Atualmente está na parte direita, o que fica feio."
describe('opções ocupando toda a largura do bloco', () => {
  it('os três segmentados das Configurações empilham iguais', () => {
    // Tema, Largura da coluna e Versões automáticas: cabeçalho
    // (ícone + título + descrição) e opções embaixo, sem exceção.
    expect(app.match(/settings-row-stacked/g)).toHaveLength(3);
    expect(app.match(/settings-row-head/g)).toHaveLength(3);
    expect(app.match(/className="segmented"/g)).toHaveLength(3);
  });

  it('segmentado ocupa 100% da largura útil, sem recuo do ícone', () => {
    expect(css).toMatch(
      /\.settings-row-stacked \.segmented \{\s*order: 3; flex: 1 1 100%; display: flex; margin-left: 0;/,
    );
    expect(css).not.toContain('margin-left: 50px');
    // Opções dividem o espaço em partes iguais.
    expect(css).toMatch(
      /\.settings-row-stacked \.segmented button \{\s*flex: 1 1 0; min-width: 0;/,
    );
  });

  it('vale no PC também, não só no celular', () => {
    // A regra principal fica fora de qualquer media query: o bloco
    // empilhado aparece antes do ajuste fino de até 560px.
    const main = css.indexOf('.settings-row-stacked { flex-wrap: wrap; }');
    const mobile = css.indexOf('@media (max-width: 560px)', main);
    expect(main).toBeGreaterThan(-1);
    expect(mobile).toBeGreaterThan(main);
    expect(css.slice(main, mobile)).toContain('flex: 1 1 100%');
  });

  it('Análise de texto: mesmo controle, largura toda', () => {
    expect(app).toContain('className="segmented analysis-scope"');
    expect(css).toContain('.analysis-scope { display: flex; width: 100%; }');
    expect(css).toMatch(/\.analysis-scope button \{ flex: 1 1 0; min-width: 0;/);
  });

  it('interruptores e botões de ação única não viraram segmentado', () => {
    // Lembrete de backup, sincronização etc. seguem interruptor;
    // Verificar/Ver tutorial seguem botão único à direita.
    expect(app).toContain("toggle(appPrefs.backupReminder");
    expect(app).toContain('settings-update-row');
  });
});
