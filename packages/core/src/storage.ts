import type { AppState } from './types';
import { emptyState } from './types';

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

export class LocalStorageAdapter implements StorageAdapter {
  load(): AppState {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return emptyState();
      const parsed = JSON.parse(raw) as AppState;
      if (parsed.version !== 1 || !Array.isArray(parsed.projects)) return emptyState();
      return { ...emptyState(), ...parsed };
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
