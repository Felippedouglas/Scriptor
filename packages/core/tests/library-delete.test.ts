import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Ajustes 0.6.2: sem logo na página inicial (biblioteca) e a opção de
// excluir também do Google Drive só aparece para quem está conectado/
// logado no Drive. Sem ambiente DOM nos testes, a guarda é estrutural.
const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

describe('biblioteca sem logo', () => {
  it('não renderiza o logo ao lado de SCRIPTOR na página inicial', () => {
    expect(app).not.toContain('library-logo');
    expect(styles).not.toContain('.library-logo');
  });

  it('mantém o logo fora da página inicial (Configurações e atualização)', () => {
    expect(app).toContain('className="settings-logo"');
    expect(app).toContain('className="update-logo"');
  });
});

describe('excluir livro e Google Drive', () => {
  it('passa o estado de conexão do Drive ao modal de exclusão', () => {
    expect(app).toContain('driveConnected={driveConnected || drivePrefs.connected}');
  });

  it('só mostra "Excluir também do Google Drive" quando conectado', () => {
    expect(app).toContain('{props.driveConnected && (');
    expect(app).toContain("'Excluir também do Google Drive'");
    expect(app).toContain("props.driveConnected ? ' Excluir também a cópia do Google Drive?' : ''");
  });

  it('sem login, o botão local não pressupõe cópia no Drive', () => {
    expect(app).toContain("'Excluir deste aparelho'");
    expect(app).toContain(": 'Livro excluído deste aparelho.'");
  });
});
