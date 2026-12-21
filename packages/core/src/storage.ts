import type { AppState, Project } from './types';
import { emptyState } from './types';
import { normalizeReviewMarks } from './review';
import { normalizeWritingDays } from './tools';

/**
 * Camada de dados isolada. A implementação web usa localStorage;
 * as cascas nativas (Tauri/Capacitor) poderão trocar por SQLite
 * implementando esta mesma interface, sem tocar na interface do app.
 */
export interface StorageAdapter {
  load(): AppState;
  save(state: AppState): void;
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
    coverDataUrl: typeof p.coverDataUrl === 'string' ? p.coverDataUrl : null,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString(),
    deletedAt: typeof p.deletedAt === 'string' ? p.deletedAt : null,
    settings: {
      font: typeof settings.font === 'string' ? settings.font : 'Georgia',
      fontSize: typeof settings.fontSize === 'number' ? settings.fontSize : 18,
      indent: ['nenhum', 'pequeno', 'medio', 'grande'].includes(settings.indent ?? '')
        ? (settings.indent as Project['settings']['indent'])
        : 'medio',
      dailyGoal: typeof settings.dailyGoal === 'number' && settings.dailyGoal > 0
        ? Math.round(settings.dailyGoal)
        : undefined,
    },
    nodes: asArray(p.nodes),
    cards: asArray(p.cards),
    events: asArray(p.events),
    trash: asArray(p.trash),
    versions: asArray(p.versions),
    reviewMarks: normalizeReviewMarks(p.reviewMarks),
    writingDays: normalizeWritingDays(p.writingDays),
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
  };
}

export class LocalStorageAdapter implements StorageAdapter {
  load(): AppState {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return emptyState();
      return normalizeState(JSON.parse(raw));
    } catch {
      return emptyState();
    }
  }

  save(state: AppState): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Armazenamento cheio/indisponível: o estado segue em memória.
    }
  }
}

export class MemoryAdapter implements StorageAdapter {
  private state: AppState = emptyState();
  load(): AppState {
    return structuredClone(this.state);
  }
  save(state: AppState): void {
    this.state = structuredClone(state);
  }
}
