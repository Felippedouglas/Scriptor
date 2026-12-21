import { normalizeGenres, type GenreId } from './genres';
import { bookLayout, buildLayout, type LayoutId } from './layouts';

export type { GenreId };

export type Theme = 'dark' | 'light';
export type NodeType = 'part' | 'chapter' | 'scene' | 'page';
/** Páginas de abertura/encerramento do livro (0.12.0). */
export type PageKind =
  | 'folha-de-rosto' | 'creditos' | 'dedicatoria' | 'epigrafe' | 'sumario'
  | 'prefacio' | 'agradecimentos' | 'sobre-o-autor' | 'contracapa';
export type SceneStatus = 'ideia' | 'rascunho' | 'revisao' | 'pronto' | 'final';
export type CardType = 'personagem' | 'local' | 'nota';
export type IndentSize = 'nenhum' | 'pequeno' | 'medio' | 'grande';

export interface BookSettings {
  font: string;
  fontSize: number;
  indent: IndentSize;
  /** Meta diária de palavras (0.8.0); ausente/0 = sem meta. */
  dailyGoal?: number;
  /** Meta total de palavras do livro (0.9.0); ausente/0 = sem meta. */
  bookGoal?: number;
  /** Data-alvo para terminar o livro (0.11.0), AAAA-MM-DD. */
  deadline?: string;
}

/** Palavras acrescentadas num dia (estatísticas de escrita, 0.8.0). */
export interface WritingDay {
  /** Data local AAAA-MM-DD. */
  date: string;
  words: number;
}

export interface BookNode {
  id: string;
  parentId: string | null;
  type: NodeType;
  title: string;
  /** HTML do texto da cena (vazio em partes/capítulos). */
  content: string;
  status: SceneStatus;
  order: number;
  /** Notas da cena (editor). */
  notes?: string;
  /** Cena marcada como ponto de partida da história. */
  startingPoint?: boolean;
  /** Linhas narrativas/etiquetas da cena (0.11.0). */
  tags?: string[];
  /** Tipo da página do livro, quando type é 'page' (0.12.0). */
  pageKind?: PageKind;
  /** Narrador/POV da cena (0.12.0). */
  pov?: string;
  /** Tensão da cena, 1–5 (0.12.0); ausente = não avaliada. */
  tension?: number;
  /** Objetivo, conflito e desfecho da cena (0.12.0). */
  goal?: string;
  conflict?: string;
  outcome?: string;
  /** Quando a cena acontece na história (0.12.0), texto livre. */
  storyWhen?: string;
}

/** Promessa narrativa: plantio e recompensa (0.12.0). */
export interface StoryPromise {
  id: string;
  title: string;
  plantedSceneId?: string;
  resolvedSceneId?: string;
  note?: string;
}

/** Termo do glossário do mundo (0.12.0). */
export interface GlossaryTerm {
  id: string;
  term: string;
  definition: string;
}

/** Referência de pesquisa: link e nota (0.12.0). */
export interface ResearchRef {
  id: string;
  title: string;
  url: string;
  note?: string;
}

export interface Card {
  id: string;
  type: CardType;
  title: string;
  body: string;
  linkedSceneIds: string[];
  updatedAt: string;
}

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  description: string;
  /** Ordem manual (Subir/Descer); ausente = ordem cronológica. */
  order?: number;
}

export type TrashKind = 'estrutura' | 'ficha' | 'evento';

export interface TrashItem {
  id: string;
  kind: TrashKind;
  label: string;
  deletedAt: string;
  /** Nós removidos (com descendentes), ficha ou evento, para restauração. */
  payload: BookNode[] | Card | TimelineEvent;
}

/** Origem de uma versão guardada no histórico do livro. */
export type VersionKind = 'automatica' | 'manual';

export interface VersionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  /**
   * Automática (criada pelo histórico ao pausar a escrita) ou manual
   * (guardada pela pessoa). Ausente em backups antigos = manual.
   */
  kind?: VersionKind;
  /** Resumo do que mudou desde a versão anterior (ex.: "+120 palavras em Cena 3"). */
  summary?: string;
  /** Cópia do projeto sem a lista de versões. */
  data: Omit<Project, 'versions'>;
}

export interface ReviewMark {
  id: string;
  sceneId: string;
  /** Trecho selecionado (texto puro). */
  quote: string;
  /** Contexto ao redor, para reencontrar o trecho após edições. */
  prefix: string;
  suffix: string;
  /** Posição aproximada no texto puro da cena. */
  start: number;
  note?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface Project {
  id: string;
  title: string;
  author: string;
  subtitle: string;
  coverDataUrl: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  settings: BookSettings;
  nodes: BookNode[];
  cards: Card[];
  events: TimelineEvent[];
  trash: TrashItem[];
  versions: VersionSnapshot[];
  /** Marcações de revisão (0.7.0); ausente em backups antigos. */
  reviewMarks?: ReviewMark[];
  /** Histórico de palavras por dia (0.8.0); ausente em backups antigos. */
  writingDays?: WritingDay[];
  /** Gêneros/tipos de escrita (0.10.0); ausente em livros antigos = padrão. */
  genres?: GenreId[];
  /** Plantios e recompensas (0.12.0). */
  promises?: StoryPromise[];
  /** Glossário do mundo (0.12.0). */
  glossary?: GlossaryTerm[];
  /** Referências de pesquisa (0.12.0). */
  research?: ResearchRef[];
}

export interface AppState {
  version: 1;
  theme: Theme;
  projects: Project[];
  /** Tutorial de primeiro acesso já visto/dispensado neste aparelho. */
  tutorialSeen?: boolean;
}

export const BOOK_FONTS = ['Georgia', 'Garamond', 'Times New Roman', 'Arial', 'Verdana'];

export function uid(): string {
  // Id também é nome de arquivo no Drive: colisão entre aparelhos
  // sobrescreveria outro livro. UUID quando disponível.
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
    + Math.random().toString(36).slice(2, 10);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createProject(
  title: string,
  author = '',
  genres: GenreId[] = [],
  layoutId: LayoutId = 'romance-classico',
): Project {
  const now = nowIso();
  const layout = bookLayout(layoutId);
  const { nodes, cards } = buildLayout(layout, uid, now);
  return {
    id: uid(),
    title: title.trim() || 'Sem título',
    author: author.trim(),
    subtitle: '',
    coverDataUrl: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    settings: {
      font: 'Georgia', fontSize: 18, indent: 'medio',
      ...(layout.suggestedGoal > 0 ? { bookGoal: layout.suggestedGoal } : {}),
    },
    nodes,
    cards,
    events: [],
    trash: [],
    versions: [],
    reviewMarks: [],
    writingDays: [],
    genres: normalizeGenres(genres),
  };
}

export function emptyState(): AppState {
  return { version: 1, theme: 'dark', projects: [], tutorialSeen: false };
}
