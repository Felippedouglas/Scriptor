import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/updates';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Pedido de Felipe em 2026-12-21: voltou atrás no layout das
// Configurações — remover as dicas ao passar o mouse e deixar as
// seções uma abaixo da outra, sem grade.
describe('0.12.3 — Configurações simples, sem grade nem dicas', () => {
  it('versão 0.12.3', () => {
    expect(APP_VERSION).toBe('0.12.4');
  });

  it('sem painel Detalhes, estado de hover ou textos de dica', () => {
    expect(app).not.toContain('settings-detail');
    expect(app).not.toContain('settingsDetail');
    expect(app).not.toContain('settings-layout');
    expect(app).not.toContain('Passe o mouse');
    expect(app).not.toContain('detailBody');
  });

  it('seções empilhadas em coluna única, largura confortável', () => {
    const finalBlock = css.slice(css.indexOf('0.12.3: Configurações simples'));
    expect(finalBlock).toContain('.settings-page { max-width: 860px; }');
    expect(finalBlock).toMatch(/\.settings-main \{\s*display: flex; flex-direction: column;/);
    expect(finalBlock).not.toContain('repeat(2');
    // Ordem das seções no DOM: Drive, Biblioteca, Aparência e escrita, Sobre o app.
    const order = ['config-drive', 'config-biblioteca', 'config-aparencia', 'config-sobre']
      .map((id) => app.indexOf(`id="${id}"`));
    expect(order.every((pos) => pos >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('sem mensagens de bastidor ou justificativa de design', () => {
    for (const trecho of [
      'as ferramentas são as mesmas para todos',
      'mudar não apaga nem altera o texto',
      'Só identifica o livro',
      'nenhuma senha fica guardada',
      'os livros salvos não são apagados',
      'Nenhuma versão foi sobrescrita',
      'cena que não anda',
      'salvas no livro, no backup e na sincronização',
      'O livro salva sozinho neste aparelho',
    ]) expect(app).not.toContain(trecho);
    expect(app).toContain('Escolha um ou mais gêneros.');
  });

  it('Sobre o app separado e descrições curtas visíveis', () => {
    expect(app).toContain('aria-label="Sobre o app"');
    expect(app).toContain('aria-label="Aparência e escrita"');
    expect(app).toContain('Espaço do texto no editor.');
    expect(app).toContain('Guardar versão após uma pausa na escrita.');
    expect(app).toContain('Rever as principais ferramentas do aplicativo.');
  });
});
