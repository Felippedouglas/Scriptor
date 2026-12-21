import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('0.8.2 — Fichas sem Nova ficha na aba inicial e sem seletor de tipo', () => {
  it('botão Nova ficha só dentro de Personagens/Locais/Notas, no tipo da aba', () => {
    expect(app).toContain('{props.cardFilter && (');
    expect(app).toContain('onClick={() => cardForm(undefined, props.cardFilter ?? undefined)}');
    expect(app.split('Nova ficha</button>').length - 1).toBe(1);
  });

  it('formulário não oferece mudar o tipo; título mostra o tipo fixo', () => {
    const form = app.slice(app.indexOf('const cardForm'), app.indexOf('const deleteCard'));
    expect(form).not.toContain('<label>Tipo</label>');
    expect(form).toContain("const type: CardType = existing?.type ?? presetType ?? 'personagem';");
    expect(form).toContain("CARD_LABELS[type].singular");
  });
});

describe('0.8.2 — Análise de texto compacta', () => {
  it('resumo em estatísticas e cartões com vazio discreto', () => {
    expect(app).toContain('analysis-stats');
    expect(app).toContain('pontos para rever');
    expect(app).toContain('analysis-empty');
    expect(app).toContain('analysis-bar');
    const analysis = app.slice(app.indexOf('const renderAnalysis'), app.indexOf('const renderPresence'));
    expect(analysis).not.toContain('className="empty"');
  });

  it('css da análise em grade com cartões', () => {
    expect(css).toContain('.analysis-grid');
    expect(css).toContain('.analysis-card');
    expect(css).toContain('.analysis-empty');
  });
});

describe('0.8.2 — Configurações modernas com detalhes à direita', () => {
  it('grade de cartões e painel de detalhes alimentado por hover/foco', () => {
    expect(app).toContain('settings-layout');
    expect(app).toContain('settings-detail');
    expect(app).toContain('onMouseEnter: () => setSettingsDetail({ title, body })');
    expect(app).toContain('onFocus: () => setSettingsDetail({ title, body })');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) 330px');
    expect(css).toContain('.settings-detail { display: none; }');
  });

  it('Drive enxugado: sincronizar principal, três ações compactas, interruptores no cartão', () => {
    expect(app).toContain('settings-sync-main');
    expect(app).toContain('settings-drive-actions');
    expect(app).toContain('Baixar todos');
    expect(app).toContain('Enviar todos');
    expect(app).toContain('Importar seletivo'); // 0.10.0: "Escolher do Drive" virou "Importar"
    // Sem seção separada de Sincronização: interruptores no cartão do Drive.
    expect(app).not.toContain('aria-label="Sincronização"');
    const drive = app.slice(app.indexOf('aria-label="Conta e Google Drive"'), app.indexOf('aria-label="Biblioteca"'));
    expect(drive).toContain('Sincronização automática');
    expect(drive).toContain('Salvar backup no Drive ao sincronizar');
    expect(drive).toContain("transferDrive('download')");
    expect(drive).toContain("transferDrive('upload')");
  });

  it('todas as funções anteriores continuam presentes', () => {
    for (const label of [
      'Importar manuscrito', 'Importar backup', 'Lixeira', 'Atualizações',
      'Sincronizar agora', 'Sair do Google Drive', 'Versão {APP_VERSION}',
    ]) {
      expect(app).toContain(label);
    }
    expect(app).toContain("theme: 'light'");
    expect(app).toContain("theme: 'dark'");
  });
});
