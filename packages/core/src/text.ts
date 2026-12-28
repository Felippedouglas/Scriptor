import JSZip from 'jszip';
import type { BookNode, Project } from './types';
import { tocHtml } from './pages';
import { createProject, uid } from './types';

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
  '&mdash;': '—', '&ndash;': '–', '&hellip;': '…', '&lsquo;': '‘', '&rsquo;': '’',
  '&ldquo;': '“', '&rdquo;': '”', '&laquo;': '«', '&raquo;': '»', '&middot;': '·',
  '&bull;': '•', '&copy;': '©', '&reg;': '®', '&trade;': '™', '&deg;': '°',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (m, n) => {
      const code = Number(n);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => {
      const code = parseInt(n, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&[a-z]+;|&#39;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m);
}

/** Escapa para HTML/XML, incluindo aspas (atributos) e controles inválidos. */
export function escapeHtml(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'blockquote', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'div', 'span', 'mark',
]);

/**
 * Sanitiza o HTML de uma cena vindo de backup, sincronização ou
 * colagem: só as tags de formatação do editor sobrevivem, sem
 * atributos de evento, sem script/iframe e sem URLs javascript:.
 * O único atributo mantido é text-align (p/citação/títulos) e a
 * classe review-mark dos destaques de revisão.
 */
export function sanitizeSceneHtml(html: string): string {
  const withoutDangerous = html.replace(
    /<(script|style|iframe|object|embed|form|link|meta|title|noscript)\b[\s\S]*?(?:<\/\1\s*>|\/>)/gi, '');
  return withoutDangerous.replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi,
    (whole, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return '';
      if (whole.startsWith('</')) return `</${tag}>`;
      if (tag === 'br' || tag === 'hr') return `<${tag}>`;
      const align = /text-align:\s*(center|right|left)/i.exec(rawAttrs)?.[1]?.toLowerCase();
      const style = align && (tag === 'p' || tag === 'blockquote' || tag.startsWith('h'))
        ? ` style="text-align:${align}"` : '';
      const cls = tag === 'mark' && /review-mark/.test(rawAttrs) ? ' class="review-mark"' : '';
      return `<${tag}${style}${cls}>`;
    });
}

/** Texto puro a partir do HTML de uma cena. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<hr\s*\/?>/gi, '\n\n* * *\n\n')
    .replace(/<\/(p|blockquote|h[1-6]|li)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(withBreaks).replace(/\n{3,}/g, '\n\n').trim();
}

export function countWords(text: string): number {
  const plain = text.includes('<') ? htmlToText(text) : text;
  const words = plain.trim().split(/\s+/).filter(Boolean);
  return plain.trim() ? words.length : 0;
}

export function projectWordCount(project: Project): number {
  return project.nodes
    .filter((n) => n.type === 'scene')
    .reduce((sum, n) => sum + countWords(n.content), 0);
}

/** Nós em ordem de leitura (pai antes dos filhos, irmãos por `order`). */
export function orderedNodes(nodes: BookNode[]): BookNode[] {
  const byParent = new Map<string | null, BookNode[]>();
  for (const n of nodes) {
    const list = byParent.get(n.parentId) ?? [];
    list.push(n);
    byParent.set(n.parentId, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.order - b.order);
  const out: BookNode[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null) => {
    for (const n of byParent.get(parentId) ?? []) {
      if (visited.has(n.id)) continue; // ciclo de parentId não trava
      visited.add(n.id);
      out.push(n);
      walk(n.id);
    }
  };
  walk(null);
  // Nós órfãos (pai ausente) entram ao final, sem perda.
  const seen = new Set(out.map((n) => n.id));
  for (const n of nodes) if (!seen.has(n.id)) out.push(n);
  return out;
}

export function descendantsOf(nodes: BookNode[], id: string): BookNode[] {
  const out: BookNode[] = [];
  const visited = new Set<string>([id]);
  const walk = (parentId: string) => {
    for (const n of nodes.filter((x) => x.parentId === parentId)) {
      if (visited.has(n.id)) continue;
      visited.add(n.id);
      out.push(n);
      walk(n.id);
    }
  };
  walk(id);
  return out;
}

function inlineMarkdown(html: string): string {
  return decodeEntities(
    html
      .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**')
      .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  ).trim();
}

/** HTML de cena → Markdown simples (negrito, itálico, citação, separador). */
export function htmlToMarkdown(html: string): string {
  const blocks = html
    .replace(/<hr\s*\/?>/gi, '\n\n---\n\n')
    .split(/<\/(?:p|blockquote)>/i)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const isQuote = /<blockquote/i.test(chunk);
      const text = inlineMarkdown(chunk.replace(/<blockquote[^>]*>/gi, ''));
      if (!text) return '';
      return isQuote ? text.split('\n').map((l) => `> ${l}`).join('\n') : text;
    })
    .filter(Boolean);
  return blocks.join('\n\n');
}

export function exportTxt(project: Project): string {
  const parts: string[] = [project.title];
  if (project.subtitle) parts.push(project.subtitle);
  if (project.author) parts.push(project.author);
  for (const node of orderedNodes(project.nodes)) {
    if (node.type === 'scene' || node.type === 'page') {
      // Página do livro sem o rótulo ("FOLHA DE ROSTO", "EPÍGRAFE"…):
      // só o conteúdo escrito, como no livro impresso.
      const text = htmlToText(node.pageKind === 'sumario' ? tocHtml(project) : node.content);
      if (text) parts.push(text);
    } else {
      parts.push(node.title.toUpperCase());
    }
  }
  return parts.join('\n\n') + '\n';
}

export function exportMarkdown(project: Project): string {
  const parts: string[] = [`# ${project.title}`];
  if (project.subtitle) parts.push(`*${project.subtitle}*`);
  if (project.author) parts.push(project.author);
  for (const node of orderedNodes(project.nodes)) {
    if (node.type === 'part') parts.push(`## ${node.title}`);
    else if (node.type === 'chapter') {
      parts.push(`### ${node.title}`);
    } else if (node.type === 'page') {
      // Sem título do rótulo da página: só o conteúdo escrito.
      const md = htmlToMarkdown(node.pageKind === 'sumario' ? tocHtml(project) : node.content);
      if (md) parts.push(md);
    } else {
      const md = htmlToMarkdown(node.content);
      if (md) parts.push(md);
    }
  }
  return parts.join('\n\n') + '\n';
}

/**
 * Busca e substituição no HTML das cenas, sem tocar nas tags.
 * Substituição literal (sem interpretar $&, $1 etc.).
 */
export function searchReplaceInHtml(
  html: string,
  search: string,
  replacement: string,
): { html: string; count: number } {
  if (!search) return { html, count: 0 };
  // Casa a forma escapada do termo (buscar "&" acha "&amp;", sem
  // quebrar a entidade) e insere a substituição escapada.
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const needle = esc(search);
  const safeReplacement = esc(replacement);
  let count = 0;
  const out = html
    .split(/(<[^>]+>)/g)
    .map((segment) => {
      if (segment.startsWith('<')) return segment;
      const pieces = segment.split(needle);
      count += pieces.length - 1;
      return pieces.join(safeReplacement);
    })
    .join('');
  return { html: out, count };
}

export function countOccurrences(project: Project, search: string): number {
  if (!search) return 0;
  return project.nodes
    .filter((n) => n.type === 'scene' || n.type === 'page')
    .reduce((sum, n) => sum + searchReplaceInHtml(n.content, search, search).count, 0);
}

export function replaceInProject(
  project: Project,
  search: string,
  replacement: string,
): { project: Project; count: number } {
  let count = 0;
  const nodes = project.nodes.map((n) => {
    if (n.type !== 'scene' && n.type !== 'page') return n;
    const result = searchReplaceInHtml(n.content, search, replacement);
    count += result.count;
    return result.count ? { ...n, content: result.html } : n;
  });
  return { project: { ...project, nodes }, count };
}

export function slugify(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '') || 'livro';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug) ? `${slug}-livro` : slug;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const date = d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `${date} · ${time}`;
}

/**
 * Importa um manuscrito TXT/Markdown: títulos Markdown (#, ##) viram
 * capítulos/cenas; sem títulos, o texto entra em um capítulo com uma cena.
 */
export function projectFromManuscript(name: string, text: string): Project {
  const project = createProject(name.trim() || 'Sem título');
  const nodes: BookNode[] = [];
  let chapter: BookNode | null = null;
  let scene: BookNode | null = null;
  let paragraphs: string[] = [];

  const flush = () => {
    // Só grava se há parágrafos novos: flush repetido (título ### após
    // texto) apagava o conteúdo já gravado da cena anterior.
    if (scene && paragraphs.length) {
      scene.content = paragraphs.map((para) => `<p>${escapeHtml(para)}</p>`).join('');
    }
    paragraphs = [];
  };
  const ensureScene = () => {
    if (!chapter) {
      chapter = {
        id: uid(), parentId: null, type: 'chapter', title: 'Capítulo 1',
        content: '', status: 'rascunho', order: nodes.filter((n) => !n.parentId).length,
      };
      nodes.push(chapter);
    }
    if (!scene) {
      scene = {
        id: uid(), parentId: chapter.id, type: 'scene', title: 'Cena 1',
        content: '<p></p>', status: 'rascunho',
        order: nodes.filter((n) => n.parentId === chapter!.id).length,
      };
      nodes.push(scene);
    }
  };

  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const title = heading[2].trim();
      if (heading[1].length <= 2) {
        chapter = {
          id: uid(), parentId: null, type: 'chapter', title,
          content: '', status: 'rascunho', order: nodes.filter((n) => !n.parentId).length,
        };
        nodes.push(chapter);
        scene = null;
      } else {
        ensureScene();
        flush();
        scene = {
          id: uid(), parentId: chapter!.id, type: 'scene', title,
          content: '<p></p>', status: 'rascunho',
          order: nodes.filter((n) => n.parentId === chapter!.id).length,
        };
        nodes.push(scene);
      }
    } else if (line) {
      ensureScene();
      paragraphs.push(line.replace(/^>\s?/, ''));
    }
  }
  flush();
  if (nodes.length === 0) ensureScene();
  return { ...project, nodes };
}

/**
 * Importa um manuscrito DOCX (Word e compatíveis): estilos de título
 * (Heading 1/2 ou Título 1/2) viram capítulos, Heading 3 vira cena;
 * negrito e itálico dos trechos são preservados. Sem títulos, o texto
 * entra em um capítulo com uma cena, como no TXT/Markdown.
 */
export async function projectFromDocx(name: string, data: ArrayBuffer): Promise<Project> {
  let xml: string;
  try {
    const zip = await JSZip.loadAsync(data);
    const doc = zip.file('word/document.xml');
    if (!doc) throw new Error('sem documento');
    xml = await doc.async('string');
  } catch {
    throw new Error('Arquivo inválido: não é um DOCX válido.');
  }
  const project = createProject(name.trim() || 'Sem título');
  const nodes: BookNode[] = [];
  let chapter: BookNode | null = null;
  let scene: BookNode | null = null;
  let paragraphs: string[] = [];
  const flush = () => {
    if (scene && paragraphs.length) scene.content = paragraphs.join('');
    paragraphs = [];
  };
  const ensureScene = () => {
    if (!chapter) {
      chapter = {
        id: uid(), parentId: null, type: 'chapter', title: 'Capítulo 1',
        content: '', status: 'rascunho', order: nodes.filter((n) => !n.parentId).length,
      };
      nodes.push(chapter);
    }
    if (!scene) {
      scene = {
        id: uid(), parentId: chapter.id, type: 'scene', title: 'Cena 1',
        content: '<p></p>', status: 'rascunho',
        order: nodes.filter((n) => n.parentId === chapter!.id).length,
      };
      nodes.push(scene);
    }
  };
  const runHtml = (runXml: string): string => {
    const bold = /<w:b(?:\s[^>]*)?\/?>/.test(runXml) && !/<w:b\s+w:val="(?:false|0)"/.test(runXml);
    const italic = /<w:i(?:\s[^>]*)?\/?>/.test(runXml) && !/<w:i\s+w:val="(?:false|0)"/.test(runXml);
    let text = '';
    for (const m of runXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/?>|<w:br\s*\/?>/g)) {
      text += m[1] !== undefined ? decodeEntities(m[1]) : ' ';
    }
    if (!text) return '';
    let html = escapeHtml(text);
    if (italic) html = `<em>${html}</em>`;
    if (bold) html = `<strong>${html}</strong>`;
    return html;
  };
  for (const paraMatch of xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    const para = paraMatch[1];
    const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(para)?.[1] ?? '';
    const runs = [...para.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)]
      .map((m) => runHtml(m[1])).join('');
    const plain = htmlToText(runs).trim();
    const heading = /^(?:heading|t[ií]tulo)\s*([123])$/i.exec(style.replace(/([a-z])([0-9])/i, '$1 $2'));
    if (heading && plain) {
      flush();
      if (heading[1] === '3') {
        ensureScene();
        scene = {
          id: uid(), parentId: chapter!.id, type: 'scene', title: plain,
          content: '<p></p>', status: 'rascunho',
          order: nodes.filter((n) => n.parentId === chapter!.id).length,
        };
        nodes.push(scene);
      } else {
        chapter = {
          id: uid(), parentId: null, type: 'chapter', title: plain,
          content: '', status: 'rascunho', order: nodes.filter((n) => !n.parentId).length,
        };
        nodes.push(chapter);
        scene = null;
      }
    } else if (plain) {
      ensureScene();
      paragraphs.push(`<p>${runs}</p>`);
    }
  }
  flush();
  if (nodes.length === 0) ensureScene();
  return { ...project, nodes };
}
