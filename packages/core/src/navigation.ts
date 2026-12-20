/**
 * Pilha de navegação interna para o botão voltar (Android) e para o
 * histórico do navegador (web/PWA). A ordem de prioridade é:
 * fechar folha/modal/menu → voltar de tela interna → biblioteca → sair.
 */
export interface BackState {
  overlayOpen: boolean;
  focusMode: boolean;
  view: 'library' | 'projectTrash' | 'settings' | 'book';
  tab: string;
  toolView: string;
  cardFilter: string | null;
}

export type BackAction =
  | 'close-overlay'
  | 'exit-focus'
  | 'clear-card-filter'
  | 'tool-index'
  | 'library'
  | 'exit';

export function decideBack(state: BackState): BackAction {
  if (state.overlayOpen) return 'close-overlay';
  if (state.focusMode) return 'exit-focus';
  if (state.view === 'projectTrash' || state.view === 'settings') return 'library';
  if (state.view === 'book') {
    // Tela interna de Ferramentas (incl. Fichas aberta por Ferramentas)
    // volta ao índice; sublista de Fichas volta à lista completa.
    if (state.tab === 'ferramentas' && state.toolView !== 'indice') {
      if (state.toolView === 'fichas' && state.cardFilter) return 'clear-card-filter';
      return 'tool-index';
    }
    if (state.tab === 'fichas' && state.cardFilter) return 'clear-card-filter';
    return 'library';
  }
  return 'exit';
}

/** Limiar de arrasto da folha inferior: distância ou velocidade fecha. */
export function shouldCloseSheet(deltaY: number, velocityPxPerMs: number): boolean {
  return deltaY > 80 || (deltaY > 24 && velocityPxPerMs > 0.5);
}
