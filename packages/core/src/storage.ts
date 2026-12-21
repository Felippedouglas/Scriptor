import { normalizeTags } from './features';
import type { AppState, Project } from './types';
import { BOOK_FONTS, emptyState } from './types';
import { sanitizeSceneHtml } from './text';
import { normalizeReviewMarks } from './review';
import { normalizeWritingDays } from './tools';
import { normalizeGenres } from './genres';

/**
 * Camada de dados isolada. A implementação web usa localStorage;
 * as cascas nativas (Tauri/Capacitor) poderão trocar por SQLite
 * implementando esta mesma interface, sem tocar na interface do app.
 */
export interface StorageAdapter {
  load(): AppState;
  /** false se não conseguiu gravar (ex.: armazenamento cheio). */
  save(state: AppState): boolean;
}

const KEY = 'scriptor-state-v1';

const asArray = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

/**
 * Completa campos que faltarem num projeto salvo por versão antiga
 * (ou parcialmente corrompido), em vez de descartar o livro inteiro.
 */
export function normalizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<Project>;
  if (typeof p.id !== 'string' || !p.id) return null;
  const settings = (p.settings ?? {}) as Partial<Project['settings']>;
  return {
    id: p.id,
    title: typeof p.title === 'string' && p.title ? p.title : 'Sem título',
    author: typeof p.author === 'string' ? p.author : '',
    subtitle: typeof p.subtitle === 'string' ? p.subtitle : '',
    coverDataUrl: typeof p.coverDataUrl === 'string'
      && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(p.coverDataUrl)
      ? p.coverDataUrl : null,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
    deletedAt: typeof p.deletedAt === 'string' ? p.deletedAt : null,
    settings: {
      font: typeof settings.font === 'string' && BOOK_FONTS.includes(settings.font)
        ? settings.font : 'Georgia',
      fontSize: typeof settings.fontSize === 'number' && Number.isFinite(settings.fontSize)
        ? Math.min(26, Math.max(14, Math.round(settings.fontSize))) : 18,
      indent: ['nenhum', 'pequeno', 'medio', 'grande'].includes(settings.indent ?? '')
        ? (settings.indent as Project['settings']['indent'])
        : 'medio',
      dailyGoal: typeof settings.dailyGoal === 'number' && settings.dailyGoal > 0
        ? Math.round(settings.dailyGoal)
        : undefined,
      bookGoal: typeof settings.bookGoal === 'number' && settings.bookGoal > 0
        ? Math.round(settings.bookGoal)
        : undefined,
      deadline: typeof settings.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(settings.deadline)
        ? settings.deadline
        : undefined,
    },
    nodes: asArray<Project['nodes'][number]>(p.nodes)
      .filter((n) => n && typeof n.id === 'string' && typeof n.title === 'string')
      .map((n) => ({ ...n, content: typeof n.content === 'string' ? sanitizeSceneHtml(n.content) : '', tags: normalizeTags(n.tags) })),
    cards: asArray<Project['cards'][number]>(p.cards)
      .filter((c) => c && typeof c.title === 'string')
      .map((c) => ({
        ...c,
        body: typeof c.body === 'string' ? c.body : '',
        linkedSceneIds: Array.isArray(c.linkedSceneIds)
          ? c.linkedSceneIds.filter((x) => typeof x === 'string') : [],
      })),
    events: asArray<Project['events'][number]>(p.events)
      .filter((e) => e && typeof e.title === 'string'),
    trash: asArray(p.trash),
    versions: asArray(p.versions),
    reviewMarks: normalizeReviewMarks(p.reviewMarks),
    writingDays: normalizeWritingDays(p.writingDays),
    genres: normalizeGenres(p.genres),
  };
}

/** Estado salvo → estado válido, preservando todos os livros legíveis. */
export function normalizeState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object') return emptyState();
  const parsed = raw as Partial<AppState>;
  const projects = asArray<unknown>(parsed.projects)
    .map(normalizeProject)
    .filter((p): p is Project => p !== null);
  return {
    version: 1,
    theme: parsed.theme === 'light' ? 'light' : 'dark',
    projects,
    // Estado antigo sem o campo: quem já tem livros não é primeiro
    // acesso; biblioteca vazia sem o campo ainda vê o tutorial.
    tutorialSeen: typeof parsed.tutorialSeen === 'boolean'
      ? parsed.tutorialSeen
      : projects.length > 0,
  };
}

export class LocalStorageAdapter implements StorageAdapter {
  load(): AppState {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY);
      if (!raw) return emptyState();
      return normalizeState(JSON.parse(raw));
    } catch {
      // Dado corrompido vai para quarentena em vez de ser sobrescrito
      // pelo estado vazio no primeiro salvamento automático.
      try {
        if (raw && !localStorage.getItem(`${KEY}-quarantine`)) {
          localStorage.setItem(`${KEY}-quarantine`, raw);
        }
      } catch { /* sem espaço nem para a quarentena */ }
      return { ...emptyState(), tutorialSeen: true };
    }
  }

  save(state: AppState): boolean {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }
}

export class MemoryAdapter implements StorageAdapter {
  private state: AppState = emptyState();
  load(): AppState {
    return structuredClone(this.state);
  }
  save(state: AppState): boolean {
    this.state = structuredClone(state);
    return true;
  }
}
