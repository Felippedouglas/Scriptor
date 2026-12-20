import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { decideBack, shouldCloseSheet, type BackState } from '../src/navigation';
import { exportDocx, exportEpub, exportHtml, exportPdf, parseBlocks } from '../src/export';
import { createProject, type Project } from '../src/types';

const base: BackState = {
  overlayOpen: false, focusMode: false, view: 'book',
  tab: 'editor', toolView: 'indice', cardFilter: null,
};

describe('pilha do botão voltar', () => {
  it('modal aberto fecha primeiro, mesmo dentro de ferramenta', () => {
    expect(decideBack({ ...base, overlayOpen: true, tab: 'ferramentas', toolView: 'fichas' }))
      .toBe('close-overlay');
  });
  it('tela interna de Ferramentas volta ao índice', () => {
    expect(decideBack({ ...base, tab: 'ferramentas', toolView: 'tempo' })).toBe('tool-index');
    expect(decideBack({ ...base, tab: 'ferramentas', toolView: 'fichas' })).toBe('tool-index');
  });
  it('sublista de Fichas volta à lista completa', () => {
    expect(decideBack({ ...base, tab: 'ferramentas', toolView: 'fichas', cardFilter: 'personagem' }))
      .toBe('clear-card-filter');
    expect(decideBack({ ...base, tab: 'fichas', cardFilter: 'local' })).toBe('clear-card-filter');
  });
  it('escrita volta à biblioteca; biblioteca sai', () => {
    expect(decideBack(base)).toBe('library');
    expect(decideBack({ ...base, view: 'projectTrash' })).toBe('library');
    expect(decideBack({ ...base, view: 'library' })).toBe('exit');
  });
  it('modo foco sai do foco antes de sair do livro', () => {
    expect(decideBack({ ...base, focusMode: true })).toBe('exit-focus');
  });
});

describe('arrasto da folha', () => {
  it('fecha por distância ou velocidade, senão volta', () => {
    expect(shouldCloseSheet(120, 0.1)).toBe(true);
    expect(shouldCloseSheet(40, 0.9)).toBe(true);
    expect(shouldCloseSheet(40, 0.2)).toBe(false);
    expect(shouldCloseSheet(10, 2)).toBe(false);
  });
});

function sampleBook(): Project {
  const project = createProject('Livro de Teste', 'Autora Exemplo');
  project.nodes = [
    { id: 'part1', parentId: null, type: 'part', title: 'Parte I', content: '', status: 'rascunho', order: 0 },
    { id: 'ch1', parentId: 'part1', type: 'chapter', title: 'Capítulo 1', content: '', status: 'rascunho', order: 0 },
    {
      id: 'sc1', parentId: 'ch1', type: 'scene', title: 'Cena 1', status: 'revisao', order: 0,
      content: '<p>Texto com <strong>negrito</strong> e <em>itálico</em> e acentuação.</p>'
        + '<p style="text-align: center">Centralizado</p><blockquote>Citação da cena</blockquote><hr><p>Depois do separador.</p>',
    },
    { id: 'ch2', parentId: null, type: 'chapter', title: 'Epílogo', content: '', status: 'pronto', order: 1 },
    { id: 'sc2', parentId: 'ch2', type: 'scene', title: 'Cena final', status: 'pronto', order: 0, content: '<p>Fim.</p>' },
  ];
  return project;
}

describe('exportação completa', () => {
  it('parseBlocks preserva negrito/itálico/alinhamento/citação/separador', () => {
    const blocks = parseBlocks(sampleBook().nodes[2].content);
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'paragraph', 'quote', 'separator', 'paragraph']);
    expect(blocks[0].runs.some((r) => r.bold && r.text === 'negrito')).toBe(true);
    expect(blocks[0].runs.some((r) => r.italic && r.text === 'itálico')).toBe(true);
    expect(blocks[1].align).toBe('center');
  });

  it('HTML contém capa, capítulos, metadados Scriptor e formatação', () => {
    const html = exportHtml(sampleBook());
    expect(html).toContain('content="Scriptor"');
    expect(html).toContain('Capítulo 1');
    expect(html).toContain('Epílogo');
    expect(html).toContain('<strong>negrito</strong>');
    expect(html).toContain('data:image/svg+xml');
  });

  it('EPUB válido: mimetype primeiro sem compressão, container, OPF, nav/NCX, capítulos', async () => {
    const blob = await exportEpub(sampleBook());
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Primeiro arquivo do zip é o mimetype, armazenado (método 0).
    const nameLen = bytes[26] | (bytes[27] << 8);
    const firstName = new TextDecoder().decode(bytes.slice(30, 30 + nameLen));
    expect(firstName).toBe('mimetype');
    expect(bytes[8] | (bytes[9] << 8)).toBe(0);
    const zip = await JSZip.loadAsync(bytes);
    for (const file of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml',
      'OEBPS/toc.ncx', 'OEBPS/cover.xhtml', 'OEBPS/title.xhtml', 'OEBPS/chapter-1.xhtml']) {
      expect(zip.file(file), file).toBeTruthy();
    }
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('Livro de Teste');
    expect(opf).toContain('Autora Exemplo');
    expect(opf).toContain('Scriptor');
  });

  it('DOCX válido: OOXML com document/styles/rels e metadados', async () => {
    const blob = await exportDocx(sampleBook());
    const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
    for (const file of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml',
      'word/styles.xml', 'word/_rels/document.xml.rels', 'docProps/core.xml']) {
      expect(zip.file(file), file).toBeTruthy();
    }
    const document = await zip.file('word/document.xml')!.async('string');
    expect(document).toContain('Capítulo 1');
    expect(document).toContain('<w:b/>');
    const core = await zip.file('docProps/core.xml')!.async('string');
    expect(core).toContain('Scriptor');
    expect(core).toContain('Autora Exemplo');
  });

  it('PDF começa com %PDF, tem páginas e metadados', async () => {
    const blob = await exportPdf(sampleBook());
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(4); // capa, título, capítulos
    expect(doc.getTitle()).toBe('Livro de Teste');
    expect(doc.getCreator()).toBe('Scriptor');
    expect(blob.size).toBeGreaterThan(3000);
  });
});
