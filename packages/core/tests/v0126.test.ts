import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/updates';
import { parseBackup, serializeBackup } from '../src/backup';
import { createProject } from '../src/types';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const plugin = readFileSync(new URL(
  '../../../apps/mobile/android/app/src/main/java/app/scriptor/estudio/ScriptorUpdatePlugin.java',
  import.meta.url), 'utf8');

// Felipe, 2026-12-24: exportou o backup e baixou a versão anterior
// importada do Drive. Causa: já existia arquivo com o mesmo nome em
// Downloads; o Android salvou o novo como "nome (1).json", mas o app
// anunciava o nome pedido — ele abria o arquivo antigo. E o botão
// "Baixar backup" de Versões baixava pelo navegador, fora de Downloads.
describe('0.12.6 — backup exportado é o livro atual, com o nome real', () => {
  it('versão 0.12.6', () => { expect(APP_VERSION).toBe('0.12.6'); });

  it('backup serializa o estado atual, não o importado', () => {
    const imported = createProject('Livro', 'Autor');
    const roundTrip = parseBackup(serializeBackup(imported));
    roundTrip.nodes.find((n) => n.type === 'scene')!.content = '<p>Texto novo depois de importar.</p>';
    const exported = parseBackup(serializeBackup(roundTrip));
    expect(exported.nodes.find((n) => n.type === 'scene')!.content).toContain('Texto novo depois de importar.');
  });

  it('Android devolve o nome real gravado em Downloads', () => {
    expect(plugin).toContain('MediaStore.Downloads.DISPLAY_NAME');
    expect(plugin).toContain('resolver.query(uri');
    expect(plugin).toContain('result.put("fileName", savedName)');
  });

  it('backup de Versões usa o mesmo caminho da exportação', () => {
    expect(app).toContain("runExport('Backup', () => new Blob([serializeBackup(p)]");
    expect(app).not.toContain('downloadFile(`${slugify(p.title)}.json`');
  });
});
