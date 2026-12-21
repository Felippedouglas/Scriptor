import type { Project, ReviewMark } from './types';
import { nowIso, uid } from './types';
import { orderedNodes } from './text';

/**
 * Marcações de revisão: trechos que a pessoa seleciona para rever depois.
 *
 * A âncora é o próprio trecho (`quote`) mais o contexto ao redor
 * (`prefix`/`suffix`) e a posição aproximada (`start`, em caracteres do
 * texto puro da cena). Assim a marcação sobrevive a edições em outras
 * partes da cena e continua encontrável mesmo se o texto ao redor mudar
 * um pouco. O destaque visual (<mark>) existe só na tela do editor:
 * nunca é gravado no conteúdo da cena nem sai nas exportações.
 */

export const REVIEW_CONTEXT = 40;

export function createReviewMark(
  sceneId: string,
  plainText: string,
  start: number,
  end: number,
  note = '',
): ReviewMark | null {
  const quote = plainText.slice(start, end);
  if (!quote.trim()) return null;
  return {
    id: uid(),
    sceneId,
    quote,
    prefix: plainText.slice(Math.max(0, start - REVIEW_CONTEXT), start),
    suffix: plainText.slice(end, end + REVIEW_CONTEXT),
    start,
    note: note.trim() || undefined,
    createdAt: nowIso(),
  };
}

function contextScore(plainText: string, index: number, mark: ReviewMark): number {
  let score = 0;
  const before = plainText.slice(Math.max(0, index - mark.prefix.length), index);
  const after = plainText.slice(index + mark.quote.length, index + mark.quote.length + mark.suffix.length);
  // Prefixo/sufixo idênticos valem mais; proximidade da posição original desempata.
  if (mark.prefix && before === mark.prefix) score += 4;
  else if (mark.prefix && before.endsWith(mark.prefix.slice(-12))) score += 2;
  if (mark.suffix && after === mark.suffix) score += 4;
  else if (mark.suffix && after.startsWith(mark.suffix.slice(0, 12))) score += 2;
  return score;
}

/**
 * Localiza o trecho marcado no texto puro atual da cena.
 * Retorna [início, fim) ou null se o trecho não existe mais
 * (a marcação continua na lista, sinalizada como não localizada).
 */
export function findReviewRange(plainText: string, mark: ReviewMark): [number, number] | null {
  if (!mark.quote) return null;
  const candidates: number[] = [];
  let from = 0;
  for (;;) {
    const idx = plainText.indexOf(mark.quote, from);
    if (idx === -1) break;
    candidates.push(idx);
    from = idx + 1;
  }
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const idx of candidates) {
    const score = contextScore(plainText, idx, mark) * 100000 - Math.abs(idx - mark.start);
    if (score > bestScore) {
      bestScore = score;
      best = idx;
    }
  }
  return [best, best + mark.quote.length];
}

/** Remove destaques <mark> de revisão de um HTML, mantendo o texto. */
export function stripReviewMarks(html: string): string {
  // Remove só os destaques de revisão (abertura e fechamento em
  // pares); um <mark> colado de fora fica intacto e fechado.
  let open = 0;
  return html.replace(/<mark\b[^>]*>|<\/mark>/gi, (tag) => {
    if (tag.startsWith('</')) {
      if (open > 0) { open--; return ''; }
      return tag;
    }
    if (/class="[^"]*review-mark[^"]*"/.test(tag)) { open++; return ''; }
    return tag;
  });
}

/** Marcações pendentes (não resolvidas), na ordem de leitura do livro. */
export function pendingReviewMarks(project: Project): ReviewMark[] {
  const sceneOrder = new Map<string, number>();
  orderedNodes(project.nodes).forEach((n, i) => sceneOrder.set(n.id, i));
  return (project.reviewMarks ?? [])
    .filter((m) => !m.resolvedAt)
    .sort((a, b) => {
      const byScene = (sceneOrder.get(a.sceneId) ?? 9999) - (sceneOrder.get(b.sceneId) ?? 9999);
      if (byScene !== 0) return byScene;
      if (a.start !== b.start) return a.start - b.start;
      return a.createdAt.localeCompare(b.createdAt);
    });
}

/** Valida/normaliza marcações vindas de backup ou armazenamento antigo. */
export function normalizeReviewMarks(raw: unknown): ReviewMark[] {
  if (!Array.isArray(raw)) return [];
  const out: ReviewMark[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Partial<ReviewMark>;
    if (typeof m.sceneId !== 'string' || typeof m.quote !== 'string' || !m.quote) continue;
    out.push({
      id: typeof m.id === 'string' && m.id ? m.id : uid(),
      sceneId: m.sceneId,
      quote: m.quote,
      prefix: typeof m.prefix === 'string' ? m.prefix : '',
      suffix: typeof m.suffix === 'string' ? m.suffix : '',
      start: typeof m.start === 'number' && m.start >= 0 ? m.start : 0,
      note: typeof m.note === 'string' && m.note ? m.note : undefined,
      createdAt: typeof m.createdAt === 'string' ? m.createdAt : nowIso(),
      resolvedAt: typeof m.resolvedAt === 'string' ? m.resolvedAt : undefined,
    });
  }
  return out;
}
