import type { BookNode, Project } from './types';
import { createProject, uid } from './types';

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m);
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
  const walk = (parentId: string | null) => {
    for (const n of byParent.get(parentId) ?? []) {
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
  const walk = (parentId: string) => {
    for (const n of nodes.filter((x) => x.parentId === parentId)) {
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
    if (node.type === 'scene') {
      const text = htmlToText(node.content);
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
    else if (node.type === 'chapter') parts.push(`### ${node.title}`);
    else {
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
  let count = 0;
  const out = html
    .split(/(<[^>]+>)/g)
    .map((segment) => {
      if (segment.startsWith('<')) return segment;
      const pieces = segment.split(search);
      count += pieces.length - 1;
      return pieces.join(replacement);
    })
    .join('');
  return { html: out, count };
}

export function countOccurrences(project: Project, search: string): number {
  if (!search) return 0;
  return project.nodes
    .filter((n) => n.type === 'scene')
    .reduce((sum, n) => sum + searchReplaceInHtml(n.content, search, search).count, 0);
}

export function replaceInProject(
  project: Project,
  search: string,
  replacement: string,
): { project: Project; count: number } {
  let count = 0;
  const nodes = project.nodes.map((n) => {
    if (n.type !== 'scene') return n;
    const result = searchReplaceInHtml(n.content, search, replacement);
    count += result.count;
    return result.count ? { ...n, content: result.html } : n;
  });
  return { project: { ...project, nodes }, count };
}

export function slugify(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'livro'
  );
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
    if (scene) {
      scene.content = paragraphs.length
        ? paragraphs.map((para) => `<p>${escapeHtml(para)}</p>`).join('')
        : '<p></p>';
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
