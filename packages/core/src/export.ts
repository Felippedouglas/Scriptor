import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { BookNode, Project } from './types';
import { decodeEntities, escapeHtml, orderedNodes } from './text';
import { tocEntries, tocHtml, type TocHtmlOptions } from './pages';

/** Texto seguro para a fonte padrão do PDF (WinAnsi): símbolos
 *  comuns são mapeados e o restante (emoji, CJK…) é removido em
 *  vez de derrubar a exportação inteira. */
export function pdfSafeText(s: string): string {
  const map: Record<string, string> = {
    '→': '->', '←': '<-', '≤': '<=', '≥': '>=', '×': 'x', '✓': 'v',
  };
  return [...s].map((ch) => {
    if (map[ch]) return map[ch];
    const code = ch.codePointAt(0) ?? 0;
    return code <= 0xff || '—–‘’“”•…€™'.includes(ch) ? ch : '';
  }).join('');
}

/**
 * Exportação completa do livro, gerada no aparelho (sem servidor):
 * PDF, EPUB, DOCX e HTML, além de TXT/Markdown/JSON (text.ts/backup.ts).
 * Metadados registram o Scriptor como plataforma/gerador.
 */

export interface Run { text: string; bold: boolean; italic: boolean; href?: string }
export interface Block {
  kind: 'paragraph' | 'quote' | 'separator' | 'heading';
  align: 'left' | 'center' | 'right';
  runs: Run[];
}

const COVER_COLORS = [
  '#0b0e13', '#1d2733', '#2b2118', '#1e2b22',
  '#2b1e2e', '#33241a', '#14202b', '#3a2c14',
];

export function generatedCoverColor(project: Project): string {
  const seed = [...(project.id + project.title)].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return COVER_COLORS[seed % COVER_COLORS.length];
}

function parseRuns(html: string): Run[] {
  const runs: Run[] = [];
  let bold = 0;
  let italic = 0;
  const hrefs: string[] = [];
  const tokenRe = /<(\/?)(strong|b|em|i|br|a)\b([^>]*)>|<[^>]+>|[^<]+/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const [token, closing, tag, attrs] = m;
    if (tag) {
      const t = tag.toLowerCase();
      if (t === 'br') runs.push({ text: '\n', bold: bold > 0, italic: italic > 0 });
      else if (t === 'strong' || t === 'b') bold = Math.max(0, bold + (closing ? -1 : 1));
      else if (t === 'a') {
        if (closing) hrefs.pop();
        else {
          const href = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(attrs ?? '');
          hrefs.push(decodeEntities(href?.[1] ?? href?.[2] ?? ''));
        }
      } else italic = Math.max(0, italic + (closing ? -1 : 1));
    } else if (!token.startsWith('<')) {
      const text = decodeEntities(token);
      if (text) {
        const href = hrefs[hrefs.length - 1];
        runs.push({ text, bold: bold > 0, italic: italic > 0, ...(href ? { href } : {}) });
      }
    }
  }
  return runs;
}

/** HTML da cena → blocos (parágrafo/citação/separador), sem depender de DOM. */
export function parseBlocks(html: string): Block[] {
  // Conteúdo colado (Word/web) chega com div/li: vira parágrafo em
  // vez de sumir da exportação.
  html = html
    .replace(/<\/?(ul|ol|table|tbody|thead|tr)\b[^>]*>/gi, '')
    .replace(/<(div|li|td)\b[^>]*>/gi, '<p>')
    .replace(/<\/(div|li|td)>/gi, '</p>');
  const blocks: Block[] = [];
  const blockRe = /<(p|blockquote|h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;
  let m: RegExpExecArray | null;
  let matched = false;
  while ((m = blockRe.exec(html)) !== null) {
    matched = true;
    if (!m[1]) {
      blocks.push({ kind: 'separator', align: 'center', runs: [] });
      continue;
    }
    const tag = m[1].toLowerCase();
    const alignMatch = /text-align:\s*(center|right|left)/i.exec(m[2] ?? '');
    const runs = parseRuns(m[3] ?? '');
    if (runs.every((r) => !r.text.trim())) continue;
    blocks.push({
      kind: tag === 'blockquote' ? 'quote' : tag.startsWith('h') ? 'heading' : 'paragraph',
      align: (alignMatch?.[1]?.toLowerCase() as Block['align']) ?? 'left',
      runs,
    });
  }
  if (!matched) {
    const runs = parseRuns(html);
    if (runs.some((r) => r.text.trim())) blocks.push({ kind: 'paragraph', align: 'left', runs });
  }
  return blocks;
}

export interface Section { node: BookNode; scenes: BookNode[] }

/** Partes/capítulos (prólogo/epílogo são capítulos) com suas cenas, em ordem. */
export function bookSections(project: Project, tocOptions: TocHtmlOptions = {}): Section[] {
  const ordered = orderedNodes(project.nodes);
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const node of ordered) {
    if (node.type === 'page') {
      // Página do livro (dedicatória, sumário, sobre o autor…):
      // seção própria, na posição da estrutura. O sumário sai
      // gerado da estrutura, sempre atualizado.
      const page = node.pageKind === 'sumario'
        ? { ...node, content: tocHtml(project, tocOptions) }
        : node;
      current = { node: page, scenes: [page] };
      sections.push(current);
    } else if (node.type === 'part' || node.type === 'chapter') {
      current = { node, scenes: [] };
      sections.push(current);
    } else {
      if (!current) {
        current = { node: { ...node, type: 'chapter', title: project.title }, scenes: [] };
        sections.push(current);
      }
      current.scenes.push(node);
    }
  }
  return sections;
}

const INDENT_CM = { nenhum: 0, pequeno: 0.75, medio: 1.25, grande: 2 } as const;

function runsToHtml(runs: Run[]): string {
  return runs.map((r) => {
    let text = escapeHtml(r.text).replace(/\n/g, '<br/>');
    if (r.italic) text = `<em>${text}</em>`;
    if (r.bold) text = `<strong>${text}</strong>`;
    if (r.href) text = `<a href="${escapeHtml(r.href)}">${text}</a>`;
    return text;
  }).join('');
}

/**
 * Título impresso da seção. Páginas do livro (folha de rosto,
 * epígrafe, dedicatória, sumário, contracapa…) não levam o rótulo
 * impresso, como no livro físico: sai só o conteúdo que a pessoa
 * escreveu. Partes e capítulos mantêm o título.
 */
function sectionHeadingHtml(section: Section): string {
  if (section.node.type === 'page') return '';
  return section.node.type === 'part'
    ? `<h2 class="part">${escapeHtml(section.node.title)}</h2>`
    : `<h2 class="chapter">${escapeHtml(section.node.title)}</h2>`;
}

function blockToHtml(block: Block): string {
  if (block.kind === 'separator') return '<p class="separator">* * *</p>';
  const tag = block.kind === 'quote' ? 'blockquote' : block.kind === 'heading' ? 'h3' : 'p';
  const cls = block.align !== 'left' ? ` class="align-${block.align}"` : '';
  return `<${tag}${cls}>${runsToHtml(block.runs)}</${tag}>`;
}

/** Quebra o título da capa gerada em linhas curtas (sem cortar palavras). */
function coverTitleLines(title: string, maxChars = 18): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && last.length + 1 + word.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return (lines.length ? lines : ['']).slice(0, 5);
}

function generatedCoverSvg(project: Project): string {
  const bg = generatedCoverColor(project);
  const author = escapeHtml(project.author.trim());
  const lines = coverTitleLines(project.title);
  const fontSize = lines.length > 3 ? 46 : 58;
  const lineHeight = fontSize * 1.3;
  const firstY = 470 - ((lines.length - 1) * lineHeight) / 2;
  const title = lines.map((line, i) =>
    `<text x="400" y="${Math.round(firstY + i * lineHeight)}" text-anchor="middle" fill="#ece7db" font-family="Georgia, serif" font-size="${fontSize}" font-weight="bold">${escapeHtml(line)}</text>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">`
    + `<rect width="800" height="1200" fill="${bg}"/>`
    + `<rect x="44" y="44" width="712" height="1112" fill="none" stroke="#d9a441" stroke-width="2" opacity="0.55"/>`
    + `<rect x="352" y="300" width="96" height="4" fill="#d9a441"/>`
    + title
    + (author
      ? `<rect x="370" y="1004" width="60" height="3" fill="#d9a441"/>`
        + `<text x="400" y="1064" text-anchor="middle" fill="#ece7db" font-family="Georgia, serif" font-size="34" letter-spacing="2">${author}</text>`
      : '')
    + `</svg>`;
}

function coverDataUrl(project: Project): string {
  return project.coverDataUrl
    ?? `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(generatedCoverSvg(project))))}`;
}

function bookCss(project: Project): string {
  const indent = INDENT_CM[project.settings.indent];
  return `
    body { font-family: ${project.settings.font}, Georgia, serif; line-height: 1.7; margin: 0 auto; max-width: 42em; padding: 2em 1.2em; }
    h1 { text-align: center; } .author { text-align: center; }
    h2.part { text-align: center; letter-spacing: .2em; text-transform: uppercase; margin-top: 3em; }
    h2.chapter { text-align: center; margin-top: 2.5em; }
    p { margin: 0 0 .9em; text-indent: ${indent}cm; text-align: justify; }
    p.align-center { text-align: center; text-indent: 0; }
    p.align-right { text-align: right; text-indent: 0; }
    blockquote { margin: 0 0 .9em 1.5em; font-style: italic; }
    p.separator { text-align: center; text-indent: 0; letter-spacing: .5em; }
    p.toc-entry { text-indent: 0; text-align: left; }
    p.toc-entry .toc-page { float: right; }
    p.toc-entry a { color: inherit; text-decoration: none; }
    .cover { text-align: center; } .cover img { max-width: 100%; max-height: 100vh; width: auto; height: auto; object-fit: contain; }
    @media print {
      section { break-before: page; }
      @page { @bottom-center { content: counter(page); } }
    }
  `;
}

/** HTML completo e autossuficiente (capa embutida). */
export function exportHtml(project: Project): string {
  // HTML não pagina: o sumário liga para cada seção (âncora), sem
  // número de página inventado. Ao imprimir, cada seção começa em
  // página nova e o navegador numera (ver @media print no CSS).
  const sections = bookSections(project, { hrefFor: (id) => `#${id}` }).map((section) => {
    const body = section.scenes
      .map((scene) => parseBlocks(scene.content).map(blockToHtml).join('\n'))
      .join('\n');
    return `<section id="${escapeHtml(section.node.id)}">\n${sectionHeadingHtml(section)}\n${body}\n</section>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="generator" content="Scriptor"/>
<meta name="author" content="${escapeHtml(project.author)}"/>
<title>${escapeHtml(project.title)}</title>
<style>${bookCss(project)}</style>
</head>
<body>
<div class="cover"><img src="${coverDataUrl(project)}" alt="Capa de ${escapeHtml(project.title)}"/></div>
<h1>${escapeHtml(project.title)}</h1>
${project.subtitle ? `<p class="author">${escapeHtml(project.subtitle)}</p>` : ''}
${project.author ? `<p class="author">${escapeHtml(project.author)}</p>` : ''}
${sections}
</body>
</html>`;
}

/* ---------------- EPUB ---------------- */

function dataUrlParts(dataUrl: string): { mime: string; base64: string } | null {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl);
  return m ? { mime: m[1], base64: m[2] } : null;
}

export async function exportEpub(project: Project): Promise<Blob> {
  const zip = new JSZip();
  // mimetype primeiro e sem compressão (exigência do EPUB).
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);

  const cover = project.coverDataUrl ? dataUrlParts(project.coverDataUrl) : null;
  const coverExt = cover?.mime === 'image/png' ? 'png' : cover ? 'jpg' : 'svg';
  const coverMime = cover?.mime ?? 'image/svg+xml';
  if (cover) zip.file(`OEBPS/cover.${coverExt}`, cover.base64, { base64: true });
  else zip.file('OEBPS/cover.svg', generatedCoverSvg(project));

  // EPUB é texto corrido (sem página fixa): o sumário do livro liga
  // para o arquivo de cada seção, sem número de página inventado.
  const fileByNodeId = new Map(
    bookSections(project).map((section, i) => [section.node.id, `chapter-${i + 1}.xhtml`]),
  );
  const sections = bookSections(project, { hrefFor: (id) => fileByNodeId.get(id) });
  const chapterFiles = sections.map((section, i) => {
    const file = `chapter-${i + 1}.xhtml`;
    const body = section.scenes
      .map((scene) => parseBlocks(scene.content).map(blockToHtml).join('\n'))
      .join('\n');
    zip.file(`OEBPS/${file}`,
      `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR"><head><title>${escapeHtml(section.node.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${sectionHeadingHtml(section)}\n${body}</body></html>`);
    return { file, title: section.node.title };
  });

  zip.file('OEBPS/style.css', bookCss(project));
  zip.file('OEBPS/cover.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR"><head><title>Capa</title></head><body><div style="text-align:center"><img src="cover.${coverExt}" alt="Capa de ${escapeHtml(project.title)}" style="max-width:100%;max-height:100%;width:auto;height:auto"/></div></body></html>`);
  zip.file('OEBPS/title.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="pt-BR"><head><title>${escapeHtml(project.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body><h1>${escapeHtml(project.title)}</h1>${project.subtitle ? `<p class="author">${escapeHtml(project.subtitle)}</p>` : ''}${project.author ? `<p class="author">${escapeHtml(project.author)}</p>` : ''}</body></html>`);

  const navItems = chapterFiles.map((c) => `<li><a href="${c.file}">${escapeHtml(c.title)}</a></li>`).join('');
  zip.file('OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-BR"><head><title>Sumário</title></head><body><nav epub:type="toc"><h1>Sumário</h1><ol>${navItems}</ol></nav></body></html>`);
  const ncxItems = chapterFiles.map((c, i) =>
    `<navPoint id="nav-${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeHtml(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('');
  const bookId = `urn:scriptor:${project.id}`;
  zip.file('OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${bookId}"/></head><docTitle><text>${escapeHtml(project.title)}</text></docTitle><navMap>${ncxItems}</navMap></ncx>`);

  const manifest = [
    `<item id="cover-image" href="cover.${coverExt}" media-type="${coverMime}" properties="cover-image"/>`,
    '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
    '<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>',
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    ...chapterFiles.map((c, i) => `<item id="chapter-${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`),
  ].join('');
  const spine = [
    '<itemref idref="cover"/>', '<itemref idref="title"/>', '<itemref idref="nav"/>',
    ...chapterFiles.map((_, i) => `<itemref idref="chapter-${i + 1}"/>`),
  ].join('');
  zip.file('OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${bookId}</dc:identifier><dc:title>${escapeHtml(project.title)}</dc:title><dc:creator>${escapeHtml(project.author)}</dc:creator><dc:language>pt-BR</dc:language><meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta><meta name="generator" content="Scriptor"/></metadata><manifest>${manifest}</manifest><spine toc="ncx">${spine}</spine></package>`);

  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' });
}

/* ---------------- DOCX ---------------- */

function runsToDocx(runs: Run[]): string {
  return runs.map((r) => {
    const props = `${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}`;
    const parts = r.text.split('\n').map((part) =>
      `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeHtml(part)}</w:t></w:r>`);
    return parts.join('<w:r><w:br/></w:r>');
  }).join('');
}

/** Largura/altura reais de PNG ou JPEG a partir dos bytes. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  // PNG: assinatura + IHDR (largura/altura big-endian nos bytes 16–23).
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  // JPEG: procura um marcador SOF0–SOF15 (exceto DHT/JPG/DAC).
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 <= bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      const length = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + length;
    }
  }
  return null;
}

export async function exportDocx(project: Project): Promise<Blob> {
  const zip = new JSZip();
  const font = escapeHtml(project.settings.font);
  const indentTwips = Math.round(INDENT_CM[project.settings.indent] * 567);
  const cover = project.coverDataUrl ? dataUrlParts(project.coverDataUrl) : null;
  const coverExt = cover?.mime === 'image/png' ? 'png' : 'jpg';

  const paragraphs: string[] = [];
  const centered = (text: string, style: string) =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r></w:p>`;
  if (cover) {
    // Encaixa na caixa máxima preservando a proporção real da capa
    // (antes forçava 2:3 e deformava capas de outro formato).
    let cx = 4572000;
    let cy = 6858000;
    try {
      const bytes = Uint8Array.from(atob(cover.base64), (c) => c.charCodeAt(0));
      const size = imageSize(bytes);
      if (size && size.width > 0 && size.height > 0) {
        const scale = Math.min(cx / size.width, cy / size.height);
        cx = Math.round(size.width * scale);
        cy = Math.round(size.height * scale);
      }
    } catch { /* sem dimensões: mantém a caixa padrão */ }
    paragraphs.push(
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Capa"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="cover.${coverExt}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdCover" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
    );
  }
  const pageBreakBefore = (paragraph: string): string => paragraph.includes('<w:pPr>')
    ? paragraph.replace('<w:pPr>', '<w:pPr><w:pageBreakBefore/>')
    : paragraph.replace('<w:p>', '<w:p><w:pPr><w:pageBreakBefore/></w:pPr>');
  // Página de título separada da capa; cada seção começa em página
  // nova, como no PDF e no livro impresso.
  paragraphs.push(cover ? pageBreakBefore(centered(project.title, 'Title')) : centered(project.title, 'Title'));
  if (project.subtitle) paragraphs.push(centered(project.subtitle, 'Subtitle'));
  if (project.author) paragraphs.push(centered(project.author, 'Subtitle'));

  /* Marcador no início de cada seção: o sumário usa PAGEREF para o
   * Word calcular a página real de cada parte/capítulo/página —
   * a paginação do DOCX só existe quando o editor abre o arquivo,
   * então número fixo gravado aqui seria chute. */
  const sections = bookSections(project);
  const bookmarkByNodeId = new Map(sections.map((s, i) => [s.node.id, `secao_${i + 1}`]));
  const withBookmark = (paragraph: string, name: string, id: number): string => {
    const start = `<w:bookmarkStart w:id="${id}" w:name="${name}"/>`;
    const end = `<w:bookmarkEnd w:id="${id}"/>`;
    const pPrEnd = paragraph.indexOf('</w:pPr>');
    const insertAt = pPrEnd >= 0 ? pPrEnd + '</w:pPr>'.length : '<w:p>'.length;
    const withStart = paragraph.slice(0, insertAt) + start + paragraph.slice(insertAt);
    return withStart.replace(/<\/w:p>$/, `${end}</w:p>`);
  };
  const tocParagraph = (entry: { id: string; title: string; level: number }): string => {
    const bookmark = bookmarkByNodeId.get(entry.id);
    const bold = entry.level === 0 ? '<w:rPr><w:b/></w:rPr>' : '';
    const ind = entry.level === 0 ? '' : '<w:ind w:left="360"/>';
    // Largura útil A4 com as margens abaixo: 11906 - 1418*2 = 9070 twips.
    const tabs = '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9070"/></w:tabs>';
    const field = bookmark
      ? '<w:r><w:tab/></w:r>'
        + '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
        + `<w:r><w:instrText xml:space="preserve"> PAGEREF ${bookmark} \\h </w:instrText></w:r>`
        + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
        + '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
      : '';
    return `<w:p><w:pPr>${tabs}${ind}</w:pPr><w:r>${bold}<w:t xml:space="preserve">${escapeHtml(entry.title)}</w:t></w:r>${field}</w:p>`;
  };

  sections.forEach((section, sectionIndex) => {
    const own: string[] = [];
    // Página do livro não leva o rótulo impresso ("Folha de rosto",
    // "Epígrafe"…), como no livro físico: só o conteúdo escrito.
    if (section.node.type !== 'page') {
      own.push(centered(section.node.title, section.node.type === 'part' ? 'Heading1' : 'Heading2'));
    }
    if (section.node.pageKind === 'sumario') {
      own.push(...tocEntries(project).map(tocParagraph));
    } else {
      for (const scene of section.scenes) {
        for (const block of parseBlocks(scene.content)) {
          if (block.kind === 'separator') {
            own.push(centered('* * *', 'Normal'));
            continue;
          }
          const jc = block.align === 'center' ? 'center' : block.align === 'right' ? 'right' : 'both';
          const ind = block.align === 'left' && block.kind === 'paragraph' && indentTwips
            ? `<w:ind w:firstLine="${indentTwips}"/>` : '';
          const style = block.kind === 'quote' ? '<w:pStyle w:val="Quote"/>' : '';
          own.push(
            `<w:p><w:pPr>${style}<w:jc w:val="${jc}"/>${ind}</w:pPr>${runsToDocx(block.runs)}</w:p>`,
          );
        }
      }
    }
    const bookmark = bookmarkByNodeId.get(section.node.id)!;
    if (own.length === 0) own.push('<w:p></w:p>');
    own[0] = pageBreakBefore(withBookmark(own[0], bookmark, sectionIndex + 1));
    paragraphs.push(...own);
  });

  zip.file('[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${cover ? `<Default Extension="${coverExt}" ContentType="image/${coverExt === 'jpg' ? 'jpeg' : 'png'}"/>` : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file('_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>${cover ? `<Relationship Id="rIdCover" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cover.${coverExt}"/>` : ''}</Relationships>`);
  if (cover) zip.file(`word/media/cover.${coverExt}`, cover.base64, { base64: true });
  // Número de página no rodapé (campo PAGE, calculado pelo editor).
  zip.file('word/footer1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`);
  // Recalcular os campos (sumário PAGEREF) ao abrir no Word.
  zip.file('word/settings.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:updateFields w:val="true"/></w:settings>`);
  zip.file('word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="56"/></w:rPr></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:sz w:val="28"/><w:color w:val="595959"/></w:rPr></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>`
    + `<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:left="851"/></w:pPr><w:rPr><w:i/></w:rPr></w:style></w:styles>`);
  zip.file('word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join('')}<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1418" w:bottom="1701" w:left="1418" w:footer="708"/><w:titlePg/></w:sectPr></w:body></w:document>`);
  const now = new Date().toISOString();
  zip.file('docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeHtml(project.title)}</dc:title><dc:creator>${escapeHtml(project.author)}</dc:creator><cp:lastModifiedBy>Scriptor</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/* ---------------- PDF ---------------- */

const PAGE_W = 420; // A5
const PAGE_H = 595;
const MARGIN_X = 52;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 64;

function pdfFontNames(project: Project) {
  // Como no original: Georgia/Garamond/Times → Times; Arial/Verdana → Helvetica.
  const sans = /arial|verdana/i.test(project.settings.font);
  return sans
    ? { regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique, boldItalic: StandardFonts.HelveticaBoldOblique }
    : { regular: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic, boldItalic: StandardFonts.TimesRomanBoldItalic };
}

interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont }
const pickFont = (fonts: Fonts, run: Run) =>
  run.bold && run.italic ? fonts.boldItalic : run.bold ? fonts.bold : run.italic ? fonts.italic : fonts.regular;

function wrapRuns(runs: Run[], fonts: Fonts, size: number, maxWidth: number): { run: Run; text: string }[][] {
  const lines: { run: Run; text: string }[][] = [];
  let line: { run: Run; text: string }[] = [];
  let lineWidth = 0;
  const pushLine = () => { lines.push(line); line = []; lineWidth = 0; };
  for (const rawRun of runs) {
    // Sanitiza antes de medir: widthOfTextAtSize lança erro com
    // caractere fora do WinAnsi (emoji, CJK…), igual ao drawText.
    const run = { ...rawRun, text: pdfSafeText(rawRun.text) };
    const font = pickFont(fonts, run);
    for (const segment of run.text.split('\n')) {
      const words = segment.split(/(\s+)/).filter(Boolean);
      for (const word of words) {
        const width = font.widthOfTextAtSize(word, size);
        if (lineWidth + width > maxWidth && line.length > 0 && word.trim()) pushLine();
        if (!line.length && !word.trim()) continue;
        line.push({ run, text: word });
        lineWidth += width;
      }
      // quebra explícita entre segmentos (exceto após o último)
      if (segment !== run.text.split('\n').at(-1) && line.length) pushLine();
    }
  }
  if (line.length) pushLine();
  return lines.length ? lines : [[]];
}

interface PdfRender {
  bytes: Uint8Array;
  /** Página impressa (a da numeração no rodapé) onde cada seção começa. */
  sectionStartPages: Map<string, number>;
}

/**
 * Renderiza o PDF uma vez. A capa não é numerada; a página de título
 * é a página 1 e cada seção começa em página nova, com o número no
 * rodapé. `tocPageNumbers` alimenta o sumário impresso.
 */
async function renderPdf(
  project: Project,
  tocPageNumbers: ReadonlyMap<string, number>,
): Promise<PdfRender> {
  const doc = await PDFDocument.create();
  doc.setTitle(project.title);
  doc.setAuthor(project.author);
  doc.setCreator('Scriptor');
  doc.setProducer('Scriptor');
  const names = pdfFontNames(project);
  const fonts: Fonts = {
    regular: await doc.embedFont(names.regular),
    bold: await doc.embedFont(names.bold),
    italic: await doc.embedFont(names.italic),
    boldItalic: await doc.embedFont(names.boldItalic),
  };
  const size = Math.min(13, Math.max(10.5, project.settings.fontSize * 0.62));
  const lineHeight = size * 1.55;
  const indentPt = INDENT_CM[project.settings.indent] * 28.35;
  const textWidth = PAGE_W - MARGIN_X * 2;
  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN_TOP;
  let pageNumber = 0;

  const newPage = () => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN_TOP;
    pageNumber++;
    const label = String(pageNumber);
    page.drawText(pdfSafeText(label), {
      x: PAGE_W / 2 - fonts.regular.widthOfTextAtSize(label, 9) / 2,
      y: 36, size: 9, font: fonts.regular, color: rgb(0.35, 0.35, 0.35),
    });
  };
  const ensure = (needed: number) => { if (y - needed < MARGIN_BOTTOM) newPage(); };
  const drawCentered = (text: string, font: PDFFont, fontSize: number, gapAfter: number) => {
    ensure(fontSize + gapAfter);
    const lines = wrapRuns([{ text, bold: false, italic: false }], { ...fonts, regular: font }, fontSize, textWidth);
    for (const line of lines) {
      const lineText = line.map((s) => s.text).join('');
      page.drawText(pdfSafeText(lineText), {
        x: PAGE_W / 2 - font.widthOfTextAtSize(lineText, fontSize) / 2,
        y: y - fontSize, size: fontSize, font,
      });
      y -= fontSize * 1.3;
    }
    y -= gapAfter;
  };

  /* Capa */
  const cover = project.coverDataUrl ? dataUrlParts(project.coverDataUrl) : null;
  if (cover) {
    try {
      const bytes = Uint8Array.from(atob(cover.base64), (c) => c.charCodeAt(0));
      const image = cover.mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      // Capa ocupando a página inteira: escala pelo maior lado e
      // centraliza; o excesso é recortado pela própria página, sem
      // faixas brancas e sem distorcer a imagem.
      const scale = Math.max(PAGE_W / image.width, PAGE_H / image.height);
      page.drawImage(image, {
        x: (PAGE_W - image.width * scale) / 2,
        y: (PAGE_H - image.height * scale) / 2,
        width: image.width * scale,
        height: image.height * scale,
      });
    } catch { /* capa inválida: segue sem imagem */ }
  } else {
    const hex = generatedCoverColor(project);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(r, g, b) });
    // Mesma capa gerada da tela/SVG: moldura fina e filete dourado, sem anel.
    page.drawRectangle({
      x: 24, y: 24, width: PAGE_W - 48, height: PAGE_H - 48,
      borderColor: rgb(0.85, 0.64, 0.25), borderWidth: 1, opacity: 0.55,
    });
    page.drawRectangle({
      x: PAGE_W / 2 - 26, y: PAGE_H - 138, width: 52, height: 2.2,
      color: rgb(0.85, 0.64, 0.25),
    });
    y = PAGE_H - 180;
    const titleLines = wrapRuns([{ text: project.title, bold: true, italic: false }], fonts, 26, textWidth);
    for (const line of titleLines) {
      const lineText = line.map((s) => s.text).join('');
      page.drawText(pdfSafeText(lineText), {
        x: PAGE_W / 2 - fonts.bold.widthOfTextAtSize(lineText, 26) / 2,
        y, size: 26, font: fonts.bold, color: rgb(0.95, 0.93, 0.88),
      });
      y -= 34;
    }
    if (project.author) {
      page.drawRectangle({
        x: PAGE_W / 2 - 16, y: 118, width: 32, height: 1.6,
        color: rgb(0.85, 0.64, 0.25),
      });
      page.drawText(pdfSafeText(project.author), {
        x: PAGE_W / 2 - fonts.regular.widthOfTextAtSize(pdfSafeText(project.author), 14) / 2,
        y: 90, size: 14, font: fonts.regular, color: rgb(0.95, 0.93, 0.88),
      });
    }
  }

  /* Página de título */
  newPage();
  y = PAGE_H - 190;
  drawCentered(project.title, fonts.bold, 24, 14);
  if (project.subtitle) drawCentered(project.subtitle, fonts.italic, 13, 10);
  if (project.author) drawCentered(project.author, fonts.regular, 13, 0);

  /* Conteúdo */
  const sectionStartPages = new Map<string, number>();
  for (const section of bookSections(project)) {
    newPage();
    sectionStartPages.set(section.node.id, pageNumber);
    y = PAGE_H - 150;
    // Página do livro não leva o rótulo impresso ("Folha de rosto",
    // "Epígrafe"…), como no livro físico: só o conteúdo escrito.
    if (section.node.type !== 'page') {
      drawCentered(section.node.title, fonts.bold, section.node.type === 'part' ? 20 : 17, 26);
    }
    if (section.node.pageKind === 'sumario') {
      // Sumário impresso: entrada à esquerda, pontilhado e a página
      // inicial à direita (calculada na passada anterior).
      for (const entry of tocEntries(project)) {
        ensure(lineHeight);
        const font = entry.level === 0 ? fonts.bold : fonts.regular;
        const x0 = MARGIN_X + (entry.level === 0 ? 0 : 18);
        let label = pdfSafeText(entry.title);
        const maxLabelWidth = PAGE_W - MARGIN_X - x0 - 34;
        while (label.length > 1 && font.widthOfTextAtSize(label, size) > maxLabelWidth) {
          label = `${label.slice(0, -2).trimEnd()}…`;
        }
        page.drawText(label, { x: x0, y: y - size, size, font });
        const pageLabel = tocPageNumbers.get(entry.id);
        if (pageLabel !== undefined) {
          const num = String(pageLabel);
          const numX = PAGE_W - MARGIN_X - font.widthOfTextAtSize(num, size);
          const dotsStart = x0 + font.widthOfTextAtSize(label, size) + 6;
          const dotWidth = font.widthOfTextAtSize('.', size);
          const dotCount = Math.max(0, Math.floor((numX - 6 - dotsStart) / dotWidth));
          if (dotCount > 0) {
            page.drawText('.'.repeat(dotCount), { x: dotsStart, y: y - size, size, font });
          }
          page.drawText(num, { x: numX, y: y - size, size, font });
        }
        y -= lineHeight + size * 0.35;
      }
      continue;
    }
    for (const scene of section.scenes) {
      for (const block of parseBlocks(scene.content)) {
        if (block.kind === 'separator') {
          y -= 6;
          drawCentered('* * *', fonts.regular, size, 12);
          continue;
        }
        const quoteIndent = block.kind === 'quote' ? 22 : 0;
        const firstIndent = block.align === 'left' && block.kind === 'paragraph' ? indentPt : 0;
        const lines = wrapRuns(block.runs, fonts, size, textWidth - quoteIndent - firstIndent);
        lines.forEach((line, lineIndex) => {
          ensure(lineHeight);
          const lineWidth = line.reduce(
            (sum, s) => sum + pickFont(fonts, s.run).widthOfTextAtSize(s.text, size), 0);
          let x = MARGIN_X + quoteIndent + (lineIndex === 0 ? firstIndent : 0);
          if (block.align === 'center') x = PAGE_W / 2 - lineWidth / 2;
          if (block.align === 'right') x = PAGE_W - MARGIN_X - lineWidth;
          for (const segment of line) {
            const font = pickFont(fonts, segment.run);
            page.drawText(pdfSafeText(segment.text), { x, y: y - size, size, font });
            x += font.widthOfTextAtSize(segment.text, size);
          }
          y -= lineHeight;
        });
        y -= size * 0.55;
      }
    }
  }

  const bytes = await doc.save();
  return { bytes, sectionStartPages };
}

/**
 * PDF com sumário paginado de verdade: renderiza, anota a página
 * inicial de cada seção, regrava o sumário com esses números e
 * repete até os números pararem de mudar (o sumário mais longo pode
 * empurrar os capítulos seguintes). Na prática estabiliza na
 * segunda passada; o teto evita laço infinito.
 */
async function renderPdfWithToc(project: Project): Promise<PdfRender> {
  const entryIds = tocEntries(project).map((e) => e.id);
  let tocPageNumbers = new Map<string, number>();
  let render = await renderPdf(project, tocPageNumbers);
  for (let pass = 0; pass < 4; pass++) {
    const next = new Map<string, number>();
    for (const id of entryIds) {
      const start = render.sectionStartPages.get(id);
      if (start !== undefined) next.set(id, start);
    }
    const stable = next.size === tocPageNumbers.size
      && [...next].every(([id, page]) => tocPageNumbers.get(id) === page);
    tocPageNumbers = next;
    if (stable) break;
    render = await renderPdf(project, tocPageNumbers);
  }
  return render;
}

/** Página inicial impressa de cada entrada do sumário no PDF. */
export async function pdfTocPageNumbers(project: Project): Promise<Map<string, number>> {
  const render = await renderPdfWithToc(project);
  const out = new Map<string, number>();
  for (const entry of tocEntries(project)) {
    const start = render.sectionStartPages.get(entry.id);
    if (start !== undefined) out.set(entry.id, start);
  }
  return out;
}

export async function exportPdf(project: Project): Promise<Blob> {
  const { bytes } = await renderPdfWithToc(project);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
