/**
 * Páginas de abertura e encerramento do livro (0.12.0).
 *
 * Além de partes, capítulos e cenas, um livro costuma ter páginas
 * próprias antes e depois da história: folha de rosto, créditos,
 * dedicatória, epígrafe, sumário, prefácio, agradecimentos, sobre o
 * autor e contracapa. Cada uma nasce com um modelo pronto para
 * editar à vontade no editor, entra na estrutura na posição usual
 * (início ou fim) e sai nas exportações na ordem da estrutura.
 * O sumário é gerado automaticamente a partir da estrutura.
 */

import type { BookNode, PageKind, Project } from './types';
import { escapeHtml, orderedNodes } from './text';

export interface BookPageKind {
  id: PageKind;
  label: string;
  hint: string;
  /** Onde a página entra ao ser criada. */
  position: 'inicio' | 'fim';
}

export const BOOK_PAGES: BookPageKind[] = [
  { id: 'folha-de-rosto', label: 'Folha de rosto', hint: 'Título, subtítulo e autor, como na abertura do livro impresso.', position: 'inicio' },
  { id: 'creditos', label: 'Créditos e direitos', hint: 'Copyright, edição, ISBN e ficha catalográfica, quando houver.', position: 'inicio' },
  { id: 'dedicatoria', label: 'Dedicatória', hint: 'Para quem o livro é dedicado.', position: 'inicio' },
  { id: 'epigrafe', label: 'Epígrafe', hint: 'Uma citação que abre o livro e conversa com a história.', position: 'inicio' },
  { id: 'sumario', label: 'Sumário', hint: 'Lista de partes e capítulos, gerada automaticamente da estrutura.', position: 'inicio' },
  { id: 'prefacio', label: 'Prefácio', hint: 'Apresentação do livro, do autor ou de outra pessoa.', position: 'inicio' },
  { id: 'agradecimentos', label: 'Agradecimentos', hint: 'Quem ajudou o livro a existir.', position: 'fim' },
  { id: 'sobre-o-autor', label: 'Sobre o autor', hint: 'Apresentação de quem escreveu: quem é, o que já fez.', position: 'fim' },
  { id: 'contracapa', label: 'Contracapa', hint: 'Texto da quarta capa: gancho da história, sem entregar o final.', position: 'fim' },
];

const BY_ID = new Map(BOOK_PAGES.map((p) => [p.id, p]));

export function bookPageKind(id: string | undefined): BookPageKind | undefined {
  return id ? BY_ID.get(id as PageKind) : undefined;
}

export function normalizePageKind(raw: unknown): PageKind | undefined {
  return typeof raw === 'string' && BY_ID.has(raw as PageKind) ? (raw as PageKind) : undefined;
}

const center = (text: string) => `<p style="text-align:center">${text}</p>`;
const right = (text: string) => `<p style="text-align:right">${text}</p>`;
const para = (text: string) => `<p>${text}</p>`;

/** Modelo inicial editável de cada página, já com dados do livro. */
export function pageTemplate(kind: PageKind, project: Pick<Project, 'title' | 'subtitle' | 'author'>): string {
  const title = escapeHtml(project.title || 'Sem título');
  const subtitle = escapeHtml(project.subtitle || '');
  const author = escapeHtml(project.author || '[Nome do autor]');
  const year = new Date().getFullYear();
  switch (kind) {
    case 'folha-de-rosto':
      return [
        center(`<strong>${title}</strong>`),
        ...(subtitle ? [center(`<em>${subtitle}</em>`)] : []),
        center(author),
      ].join('');
    case 'creditos':
      return [
        para(`© ${year} ${author}`),
        para('Todos os direitos reservados. Nenhuma parte deste livro pode ser reproduzida sem autorização do autor.'),
        para('[Edição, cidade e ano — ex.: 1ª edição, 2026]'),
        para('[ISBN, quando houver]'),
      ].join('');
    case 'dedicatoria':
      return right('<em>Para [nome], por [motivo].</em>');
    case 'epigrafe':
      return [
        right('<em>“[Citação que abre o livro.]”</em>'),
        right('— [Autor da citação]'),
      ].join('');
    case 'sumario':
      // O conteúdo real é gerado da estrutura ao exportar e ao
      // atualizar pelo menu da página; este texto é só o ponto de partida.
      return para('O sumário é gerado automaticamente a partir da estrutura do livro. Use “Atualizar sumário” nas opções desta página para ver como fica.');
    case 'prefacio':
      return [
        para('[Apresente o livro: como ele nasceu, o que o leitor vai encontrar e por que esta história precisava ser contada.]'),
        right(author),
      ].join('');
    case 'agradecimentos':
      return [
        para('A [nome], por [ajuda].'),
        para('A [nome], por [ajuda].'),
        para('E a você, que chegou até aqui: obrigado pela leitura.'),
      ].join('');
    case 'sobre-o-autor':
      return [
        para(`<strong>${author}</strong> [quem é, de onde é e o que faz].`),
        para('[Outros livros, projetos ou onde encontrar o autor.]'),
      ].join('');
    case 'contracapa':
      return [
        para('[O gancho: a situação que prende o leitor em duas ou três frases.]'),
        para('[O conflito central e o que está em jogo — sem entregar o final.]'),
        center(`<em>${title}</em>`),
      ].join('');
  }
}

/** Entradas do sumário: páginas, partes e capítulos em ordem de leitura. */
export function tocEntries(project: Project): { id: string; title: string; level: number }[] {
  const out: { id: string; title: string; level: number }[] = [];
  for (const node of orderedNodes(project.nodes)) {
    if (node.type === 'page') {
      if (node.pageKind === 'sumario' || node.pageKind === 'folha-de-rosto') continue;
      out.push({ id: node.id, title: node.title, level: 0 });
    } else if (node.type === 'part') {
      out.push({ id: node.id, title: node.title, level: 0 });
    } else if (node.type === 'chapter') {
      out.push({ id: node.id, title: node.title, level: 1 });
    }
  }
  return out;
}

export interface TocHtmlOptions {
  /** Página inicial de cada entrada (id do nó), quando o formato pagina. */
  pageNumbers?: ReadonlyMap<string, number>;
  /** Link de cada entrada (id do nó), em formatos navegáveis. */
  hrefFor?: (id: string) => string | undefined;
}

/** HTML do sumário gerado (usado no editor ao atualizar e nas exportações). */
export function tocHtml(project: Project, options: TocHtmlOptions = {}): string {
  const entries = tocEntries(project);
  if (entries.length === 0) return '<p></p>';
  return entries.map((e) => {
    const href = options.hrefFor?.(e.id);
    const title = href
      ? `<a href="${escapeHtml(href)}">${escapeHtml(e.title)}</a>`
      : escapeHtml(e.title);
    const page = options.pageNumbers?.get(e.id);
    const pageHtml = page !== undefined
      ? ` <span class="toc-page">${page}</span>`
      : '';
    const inner = e.level === 0 ? `<strong>${title}</strong>${pageHtml}` : `${title}${pageHtml}`;
    const indent = e.level === 0 ? '' : '&nbsp;&nbsp;&nbsp;&nbsp;';
    return `<p class="toc-entry">${indent}${inner}</p>`;
  }).join('');
}

/**
 * Cria o nó da página na posição usual: páginas de abertura entram
 * antes da história (na ordem canônica entre si) e as de
 * encerramento depois dela. A pessoa pode mover depois, como
 * qualquer item da estrutura.
 */
export function createBookPage(
  project: Project,
  kind: PageKind,
  makeId: () => string,
): BookNode {
  const spec = bookPageKind(kind) ?? BOOK_PAGES[0];
  const canonical = BOOK_PAGES.findIndex((p) => p.id === kind);
  const topLevel = project.nodes.filter((n) => n.parentId === null);
  const order = spec.position === 'inicio'
    ? -1000 + canonical
    : 1000 + canonical + topLevel.filter((n) => n.type === 'page').length;
  return {
    id: makeId(), parentId: null, type: 'page', pageKind: kind,
    title: spec.label, content: pageTemplate(kind, project),
    status: 'rascunho', order,
  };
}
