import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Regressão 0.6.1: ao trocar do Editor para Fichas/Ferramentas e voltar,
// o texto sumia da tela (continuava salvo). Causa: o painel principal
// desmontava o contentEditable e, ao remontar vazio, o efeito que reaplica
// o conteúdo só rodava ao trocar de cena. Sem ambiente DOM nos testes, a
// guarda é estrutural: o editor precisa ficar sempre montado (oculto nas
// outras abas) e o efeito precisa rodar também ao voltar para a aba.
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('editor não desmonta ao trocar de aba', () => {
  it('renderiza o editor dentro de .editor-pane oculta nas outras abas', () => {
    expect(app).toContain('className="editor-pane"');
    expect(app).toContain("hidden={props.tab === 'fichas' || props.tab === 'ferramentas'}");
    expect(app).toContain('{renderEditor()}');
  });

  it('não volta ao padrão que substituía o editor no painel principal', () => {
    expect(app).not.toContain(": renderEditor()}");
  });

  it('reaplica o conteúdo salvo ao voltar para a aba Editor, sem apagar o exibido', () => {
    expect(app).toContain('[scene?.id, props.tab, p.reviewMarks]');
    expect(app).toContain('if (stripReviewMarks(el.innerHTML) !== html) el.innerHTML = html;');
  });

  it('CSS mantém o painel do editor em coluna e respeita o atributo hidden', () => {
    expect(styles).toContain('.editor-pane {');
    expect(styles).toContain('.editor-pane[hidden] { display: none; }');
  });
});
