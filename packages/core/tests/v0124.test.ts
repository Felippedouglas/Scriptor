import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/updates';
import { BACKUP_ACCEPT, BACKUP_EXTENSION, isBackupFileName, parseBackup } from '../src/backup';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const files = readFileSync(new URL('../src/files.ts', import.meta.url), 'utf8');
const plugin = readFileSync(new URL(
  '../../../apps/mobile/android/app/src/main/java/app/scriptor/estudio/ScriptorUpdatePlugin.java',
  import.meta.url), 'utf8');
const rust = readFileSync(new URL(
  '../../../apps/desktop/src-tauri/src/lib.rs', import.meta.url), 'utf8');

// Felipe, 2026-12-23: difícil encontrar o arquivo exportado no aparelho;
// botão "Abrir pasta do arquivo"; seletor de importação só aceitava .json.
describe('0.12.4 — exportação encontrável', () => {
  it('versão 0.12.4', () => { expect(APP_VERSION).toBe('0.12.4'); });

  it('Android salva em Downloads (MediaStore), não no cache', () => {
    expect(plugin).toContain('MediaStore.Downloads');
    expect(plugin).not.toContain('getCacheDir(), "exports"');
    expect(plugin).toContain('shareExport');
    expect(plugin).toContain('openExportFolder');
  });

  it('desktop não sobrescreve e revela na pasta', () => {
    expect(rust).toContain('reveal_export_file');
    expect(rust).toContain('({i})');
  });

  it('conclusão mostra nome, local e ações', () => {
    expect(app).toContain('Salvo em: {saved.location}');
    expect(app).toContain('Abrir pasta do arquivo');
    expect(app).toContain('Compartilhar');
    expect(files).toContain('pasta de downloads do navegador');
  });

  it('backup é .json', () => {
    expect(BACKUP_EXTENSION).toBe('.json');
    expect(isBackupFileName('livro-backup.json')).toBe(true);
    expect(app).toContain('Baixar backup (.json)');
    expect(app).toContain('Backup (.json)');
  });

  it('seletor de backup amplo, validação por conteúdo', () => {
    expect(BACKUP_ACCEPT).toBe('*/*');
    expect(app).toContain('pickFile(BACKUP_ACCEPT');
    expect(() => parseBackup('não é backup')).toThrow();
  });
});
