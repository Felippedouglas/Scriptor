import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { APP_VERSION } from '../src/updates';
import { parseBackup, prepareImportedProject, serializeBackup } from '../src/backup';
import { createProject } from '../src/types';
import { exportDocx, exportEpub, exportHtml, exportPdf } from '../src/export';
import { exportMarkdown, exportTxt, projectFromDocx, projectFromManuscript } from '../src/text';
import { driveFileName, projectIdFromDriveFileName } from '../src/drive';
import { normalizeMimeType } from '../src/files';

const app = readFileSync(new URL('../src/ui/App.tsx', import.meta.url), 'utf8');
const components = readFileSync(new URL('../src/ui/components.tsx', import.meta.url), 'utf8');

// Felipe, 2026-12-28: erro nas importações/exportações, suspeita de
// resíduo .scriptor→.json. Auditoria: nenhum resíduo da extensão;
// erros reais eram PDF com emoji, importação MD apagando cenas,
// DOCX sem importação, downloads secundários fora do caminho nativo
// e MIME com charset para o Android.
function sample() {
  const p = createProject('AIG — Órfãos do Mundo', 'Felippe D.');
  p.nodes.find((n) => n.type === 'scene')!.content =
    '<p>Em 2045, uma <strong>pesquisadora</strong> encontra o padrão 😀.</p><p>Segundo parágrafo.</p>';
  return p;
}

describe('0.12.7 — importações e exportações auditadas', () => {
  it('versão 0.12.7', () => { expect(APP_VERSION).toBe('0.12.7'); });

  it('backup .json ida-e-volta', () => {
    const p = sample();
    const back = prepareImportedProject(parseBackup(serializeBackup(p)), new Set([p.id]));
    expect(back.nodes.find((n) => n.type === 'scene')!.content).toContain('pesquisadora');
  });

  it('Drive só reconhece .json', () => {
    expect(driveFileName('abc')).toBe('scriptor-abc.json');
    expect(projectIdFromDriveFileName('scriptor-abc.json')).toBe('abc');
    expect(projectIdFromDriveFileName('scriptor-abc.scriptor')).toBeNull();
  });

  it('TXT e Markdown exportados reimportam sem perder o texto', () => {
    const p = sample();
    for (const text of [exportTxt(p), exportMarkdown(p)]) {
      const back = projectFromManuscript('x', text);
      expect(JSON.stringify(back.nodes)).toContain('pesquisadora');
      expect(JSON.stringify(back.nodes)).toContain('Segundo parágrafo');
    }
  });

  it('HTML, EPUB e DOCX exportam o conteúdo', async () => {
    const p = sample();
    expect(exportHtml(p)).toContain('pesquisadora');
    const epub = await JSZip.loadAsync(await (await exportEpub(p)).arrayBuffer());
    expect(Object.keys(epub.files).length).toBeGreaterThan(3);
    const docx = await JSZip.loadAsync(await (await exportDocx(p)).arrayBuffer());
    expect(await docx.file('word/document.xml')!.async('string')).toContain('pesquisadora');
  });

  it('DOCX exportado reimporta capítulos e texto', async () => {
    const p = sample();
    const back = await projectFromDocx('AIG', await (await exportDocx(p)).arrayBuffer());
    expect(JSON.stringify(back.nodes)).toContain('pesquisadora');
  });

  it('PDF não quebra com emoji no texto, título e autor', async () => {
    const p = sample();
    p.title = 'Livro 😀 teste';
    p.author = 'Autor 😀';
    const blob = await exportPdf(p);
    expect(Buffer.from(await blob.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('MIME sem charset para o Android', () => {
    expect(normalizeMimeType('text/plain;charset=utf-8')).toBe('text/plain');
    expect(normalizeMimeType('text/markdown;charset=utf-8')).toBe('text/markdown');
    expect(normalizeMimeType('')).toBe('application/octet-stream');
  });

  it('seletor de manuscrito amplo e validado por extensão', () => {
    expect(app).toContain("pickFile('*/*', importManuscriptFile)");
    expect(app).toContain('projectFromDocx');
    expect(app).toContain('Formato não aceito. Importe um arquivo .txt, .md ou .docx.');
  });

  it('downloads secundários usam o caminho de Downloads', () => {
    expect(components).toContain('saveExportedFile(filename, blob)');
    expect(components).not.toContain('a.download = filename');
  });
});
