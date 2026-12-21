import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatLastSync, planDriveTransfer } from '../src/drive';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const base = { localUpdatedAt: '2026-12-20T10:00:00.000Z', remoteModifiedTime: '2026-12-20T10:00:00.000Z' };

describe('0.8.1 — baixar/enviar todos em uma só direção', () => {
  it('baixar: só baixa, nunca envia; igual é pulado', () => {
    expect(planDriveTransfer('download', { ...base, baseline: base })).toBe('skip');
    expect(planDriveTransfer('download', {
      localUpdatedAt: null, remoteModifiedTime: base.remoteModifiedTime,
    })).toBe('download');
    expect(planDriveTransfer('download', {
      localUpdatedAt: base.localUpdatedAt, remoteModifiedTime: null,
    })).toBe('skip');
    // Drive mais novo desde o marco: baixa.
    expect(planDriveTransfer('download', {
      ...base, remoteModifiedTime: '2026-12-20T11:00:00.000Z', baseline: base,
    })).toBe('download');
  });

  it('baixar: aparelho mais novo ou os dois mudaram pergunta (conflito)', () => {
    expect(planDriveTransfer('download', {
      ...base, localUpdatedAt: '2026-12-20T11:00:00.000Z', baseline: base,
    })).toBe('conflict');
    expect(planDriveTransfer('download', {
      localUpdatedAt: '2026-12-20T11:00:00.000Z',
      remoteModifiedTime: '2026-12-20T12:00:00.000Z', baseline: base,
    })).toBe('conflict');
    // Sem marco e datas diferentes: pergunta, nunca sobrescreve.
    expect(planDriveTransfer('download', {
      localUpdatedAt: '2026-12-20T11:00:00.000Z', remoteModifiedTime: base.remoteModifiedTime,
    })).toBe('conflict');
  });

  it('baixar: livro excluído neste aparelho não ressuscita', () => {
    expect(planDriveTransfer('download', {
      localUpdatedAt: null, remoteModifiedTime: base.remoteModifiedTime, tombstoned: true,
    })).toBe('skip');
  });

  it('enviar: só envia, nunca baixa; igual é reenviado (explícito)', () => {
    expect(planDriveTransfer('upload', { ...base, baseline: base })).toBe('upload');
    expect(planDriveTransfer('upload', {
      localUpdatedAt: base.localUpdatedAt, remoteModifiedTime: null,
    })).toBe('upload');
    expect(planDriveTransfer('upload', {
      localUpdatedAt: null, remoteModifiedTime: base.remoteModifiedTime,
    })).toBe('skip');
    expect(planDriveTransfer('upload', {
      ...base, localUpdatedAt: '2026-12-20T11:00:00.000Z', baseline: base,
    })).toBe('upload');
  });

  it('enviar: Drive mais novo ou os dois mudaram pergunta (conflito)', () => {
    expect(planDriveTransfer('upload', {
      ...base, remoteModifiedTime: '2026-12-20T11:00:00.000Z', baseline: base,
    })).toBe('conflict');
    expect(planDriveTransfer('upload', {
      localUpdatedAt: '2026-12-20T11:00:00.000Z',
      remoteModifiedTime: '2026-12-20T12:00:00.000Z', baseline: base,
    })).toBe('conflict');
  });
});

describe('0.8.1 — última sincronização curta', () => {
  const now = new Date('2026-12-21T10:27:00');
  it('relativo quando recente, data curta depois', () => {
    expect(formatLastSync('2026-12-21T10:26:30', now)).toBe('Sincronizado agora há pouco');
    expect(formatLastSync('2026-12-21T10:22:00', now)).toBe('Sincronizado há 5 min');
    expect(formatLastSync('2026-12-21T08:27:00', now)).toBe('Sincronizado há 2 h');
    expect(formatLastSync('2026-12-20T10:27:00', now)).toBe('Sincronizado em 20/12 às 10:27');
    expect(formatLastSync('data inválida', now)).toBe('');
  });
});

describe('0.8.1 — seção Conta e Google Drive', () => {
  it('sem botão Conectar com conta conectada/lembrada e sem texto de conta lembrada', () => {
    expect(app).not.toContain('Conta lembrada neste aparelho');
    expect(app).not.toContain('Última sincronização');
    // 0.8.2: conta conectada mostra Sair no cabeçalho, nunca Conectar.
    expect(app).toContain('const connected = driveConnected || drivePrefs.connected;');
    expect(app).toContain('? (\n                      <button className="btn danger-ghost"');
  });

  it('botões Baixar/Enviar todos e Sair vermelho no fim da seção', () => {
    expect(app).toContain('aria-label="Baixar todos os livros do Google Drive"');
    expect(app).toContain('aria-label="Enviar todos os livros para o Google Drive"'); // título da dica removido na 0.12.3
    expect(app).toContain("transferDrive('download')");
    expect(app).toContain("transferDrive('upload')");
    expect(app).toContain('className="btn danger-ghost"');
    expect(app).toContain('title="Sair do Google Drive"');
    // 0.8.2: Sair no cabeçalho da conta; ações agrupadas abaixo.
    const section = app.slice(app.indexOf('aria-label="Conta e Google Drive"'),
      app.indexOf('aria-label="Biblioteca"'));
    expect(section.indexOf('danger-ghost')).toBeLessThan(section.indexOf('settings-sync-main'));
    expect(section).toContain('Importar seletivo');
  });

  it('aviso ao concluir com horário nas duas direções', () => {
    expect(app).toContain('livro(s) baixado(s) do Google Drive às ${time}.');
    expect(app).toContain('livro(s) enviado(s) para o Google Drive às ${time}.');
  });
});
