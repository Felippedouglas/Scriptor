/**
 * Última posição de escrita por livro (0.11.0).
 *
 * Ao abrir um livro, o editor volta ao capítulo/cena onde a pessoa
 * parou — inclusive depois de fechar o aplicativo. A posição (cena e
 * deslocamento do cursor no texto) fica neste aparelho, fora do
 * backup: é onde a pessoa está lendo/escrevendo, não conteúdo do
 * livro. Se a cena guardada foi excluída, volta à primeira cena na
 * ordem de leitura.
 */

import type { BookNode } from './types';
import { orderedNodes } from './text';

export interface ReadingPosition {
  sceneId: string;
  /** Deslocamento do cursor em caracteres de texto puro da cena. */
  caret: number;
}

export type ReadingPositions = Record<string, ReadingPosition>;

export const READING_POSITION_KEY = 'scriptor-last-position-v1';

/** Valida o mapa vindo do armazenamento local (descarta lixo). */
export function parseReadingPositions(raw: string | null): ReadingPositions {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ReadingPositions = {};
    for (const [projectId, value] of Object.entries(parsed)) {
      const v = value as Partial<ReadingPosition> | null;
      if (v && typeof v.sceneId === 'string' && v.sceneId) {
        out[projectId] = {
          sceneId: v.sceneId,
          caret: typeof v.caret === 'number' && Number.isFinite(v.caret) && v.caret > 0
            ? Math.floor(v.caret) : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Cena onde o livro abre: a guardada, se ainda existe; senão a
 * primeira cena na ordem de leitura (undefined em livro sem cenas,
 * como o layout em branco recém-criado).
 */
export function resolveLastScene(
  nodes: BookNode[],
  savedSceneId: string | undefined,
): BookNode | undefined {
  const editable = orderedNodes(nodes).filter((n) => n.type === 'scene' || n.type === 'page');
  return editable.find((n) => n.id === savedSceneId)
    ?? editable.find((n) => n.type === 'scene') ?? editable[0];
}
