import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { createProject, type BookNode, type Project } from '../src/types';
import { createBookPage } from '../src/pages';
import { exportDocx, exportEpub, exportHtml, exportPdf, pdfTocPageNumbers } from '../src/export';
import { exportMarkdown, exportTxt } from '../src/text';
import { APP_VERSION } from '../src/updates';

const node = (partial: Partial<BookNode> & Pick<BookNode, 'id' | 'type' | 'title'>): BookNode => ({
  parentId: null, content: '', status: 'rascunho', order: 0, ...partial,
});

/** Livro com páginas de abertura/encerramento e um prólogo longo. */
function book(): Project {
  const p = createProject('AIG — Órfãos do Mundo', 'Felippe D.');
  const folha = { ...createBookPage(p, 'folha-de-rosto', () => 'folha') };
  const ded = { ...createBookPage(p, 'dedicatoria', () => 'ded'), content: '<p><em>Para quem ficou.</em></p>' };
  const epi = {
    ...createBookPage(p, 'epigrafe', () => 'epi'),
    content: '<p style="text-align:right"><em>“Ninguém percebe o fim do mundo no dia em que ele começa.”</em></p>',
  };
  const sumario = { ...createBookPage(p, 'sumario', () => 'sumario') };
  const contracapa = {
    ...createBookPage(p, 'contracapa', () => 'contra'),
    content: '<p>Texto da contracapa escrito pelo autor.</p>',
  };
  const longText = Array.from({ length: 60 }, (_, i) =>
    `<p>Parágrafo ${i + 1} do prólogo, com texto suficiente para ocupar várias linhas da página impressa e empurrar o capítulo seguinte para depois.</p>`).join('');
  p.nodes = [
    folha, ded, epi, sumario,
    node({ id: 'prologo', type: 'chapter', title: 'Prólogo', order: 0 }),
    node({ id: 'cena-prologo', parentId: 'prologo', type: 'scene', title: 'O primeiro registro', content: longText }),
    node({ id: 'cap1', type: 'chapter', title: 'Capítulo 1', order: 1 }),
    node({ id: 'cena1', parentId: 'cap1', type: 'scene', title: 'Cena 1', content: '<p>Começo do capítulo um.</p>' }),
    node({ id: 'cap2', type: 'chapter', title: 'Capítulo 2', order: 2 }),
    node({ id: 'cena2', parentId: 'cap2', type: 'scene', title: 'Cena 2', content: '<p>Começo do capítulo dois.</p>' }),
    contracapa,
  ];
  return p;
}

describe('0.12.5 — páginas sem rótulo impresso e sumário paginado', () => {
  it('versão 0.12.5', () => { expect(APP_VERSION).toBe('0.12.5'); });

  it('HTML: sem título de página do livro, conteúdo preservado, sumário com âncoras', () => {
    const html = exportHtml(book());
    for (const label of ['Folha de rosto', 'Epígrafe', 'Contracapa']) {
      expect(html).not.toContain(`>${label}</h2>`);
    }
    expect(html).toContain('Para quem ficou.');
    expect(html).toContain('Ninguém percebe o fim do mundo');
    expect(html).toContain('Texto da contracapa escrito pelo autor.');
    expect(html).toContain('<h2 class="chapter">Prólogo</h2>');
    // Sumário navegável, sem número de página inventado.
    expect(html).toContain('<a href="#prologo">Prólogo</a>');
    expect(html).not.toContain('class="toc-page"');
    expect(html).toContain('@media print');
  });

  it('TXT/Markdown: sem rótulo da página, capítulos mantêm título', () => {
    const txt = exportTxt(book());
    expect(txt).not.toContain('FOLHA DE ROSTO');
    expect(txt).not.toContain('EPÍGRAFE');
    expect(txt).not.toContain('CONTRACAPA');
    expect(txt).toContain('Para quem ficou.');
    expect(txt).toContain('PRÓLOGO');
    const md = exportMarkdown(book());
    expect(md).not.toContain('### Folha de rosto');
    expect(md).not.toContain('### Epígrafe');
    expect(md).not.toContain('### Sumário');
    expect(md).toContain('### Prólogo');
    expect(md).toContain('Para quem ficou.');
  });

  it('EPUB: arquivo da página sem título impresso; sumário liga para as seções', async () => {
    const blob = await exportEpub(book());
    const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
    // Ordem das seções: folha, dedicatória, epígrafe, sumário, prólogo…
    const epigrafe = await zip.file('OEBPS/chapter-3.xhtml')!.async('string');
    expect(epigrafe).not.toContain('<h2');
    expect(epigrafe).toContain('Ninguém percebe o fim do mundo');
    const sumario = await zip.file('OEBPS/chapter-4.xhtml')!.async('string');
    expect(sumario).not.toContain('<h2');
    expect(sumario).toContain('<a href="chapter-5.xhtml">Prólogo</a>');
    expect(sumario).not.toContain('class="toc-page"');
    const prologo = await zip.file('OEBPS/chapter-5.xhtml')!.async('string');
    expect(prologo).toContain('<h2 class="chapter">Prólogo</h2>');
  });

  it('DOCX: sem título de página, rodapé com PAGE e sumário com PAGEREF', async () => {
    const blob = await exportDocx(book());
    const zip = await JSZip.loadAsync(new Uint8Array(await blob.arrayBuffer()));
    const document = await zip.file('word/document.xml')!.async('string');
    expect(document).not.toContain('>Folha de rosto</w:t>');
    // "Epígrafe"/"Contracapa" só como entrada do sumário, nunca como
    // título impresso na própria página.
    expect(document.split('>Epígrafe</w:t>').length - 1).toBe(1);
    expect(document.split('>Contracapa</w:t>').length - 1).toBe(1);
    expect(document).toContain('Para quem ficou.');
    expect(document).toContain('>Prólogo</w:t>');
    // Sumário: entrada + campo PAGEREF para o marcador da seção.
    expect(document).toContain('PAGEREF secao_5');
    expect(document).toContain('<w:bookmarkStart w:id="5" w:name="secao_5"/>');
    expect(document).toContain('w:leader="dot"');
    // Cada seção começa em página nova (8 seções no livro de teste).
    expect(document.split('pageBreakBefore').length - 1).toBe(8);
    const footer = await zip.file('word/footer1.xml')!.async('string');
    expect(footer).toContain(' PAGE ');
    const settings = await zip.file('word/settings.xml')!.async('string');
    expect(settings).toContain('updateFields');
    expect(document).toContain('footerReference');
  });

  it('PDF: números do sumário batem com a paginação real', async () => {
    const proj = book();
    const numbers = await pdfTocPageNumbers(proj);
    // Capa sem número, título = 1, folha = 2, dedicatória = 3,
    // epígrafe = 4, sumário = 5, prólogo = 6.
    expect(numbers.get('ded')).toBe(3);
    expect(numbers.get('epi')).toBe(4);
    expect(numbers.get('prologo')).toBe(6);
    // Prólogo longo ocupa várias páginas: capítulo 1 vem bem depois,
    // e capítulo 2/contracapa na sequência, um por página nova.
    const cap1 = numbers.get('cap1')!;
    const cap2 = numbers.get('cap2')!;
    const contra = numbers.get('contra')!;
    expect(cap1).toBeGreaterThan(8);
    expect(cap2).toBe(cap1 + 1);
    expect(contra).toBe(cap2 + 1);

    const blob = await exportPdf(proj);
    const doc = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
    // Páginas físicas = capa + páginas numeradas (última é a contracapa).
    expect(doc.getPageCount()).toBe(contra + 1);
  });
});
