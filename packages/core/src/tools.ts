import type { Card, Project, WritingDay } from './types';
import { countWords, htmlToText, orderedNodes } from './text';

/**
 * Ferramentas de escrita da 0.8.0 (lógica pura, sem interface):
 * estatísticas com meta diária, análise de repetições/frases longas e
 * mapa de presença de personagens/locais. Sprint e leitura em voz alta
 * vivem na interface (temporizador e voz do aparelho).
 */

/* ---------------- Estatísticas e meta diária ---------------- */

/** Data local no formato AAAA-MM-DD (o dia da pessoa, não UTC). */
export function localDateKey(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Registra palavras escritas hoje. Só soma crescimento líquido do texto
 * (apagar e reescrever não infla o dia além do que foi acrescentado).
 */
export function recordWriting(
  days: WritingDay[] | undefined,
  addedWords: number,
  today = localDateKey(),
): WritingDay[] {
  const list = [...(days ?? [])];
  if (addedWords <= 0) return list;
  const idx = list.findIndex((d) => d.date === today);
  if (idx >= 0) list[idx] = { date: today, words: list[idx].words + addedWords };
  else list.push({ date: today, words: addedWords });
  return list.sort((a, b) => a.date.localeCompare(b.date)).slice(-365);
}

export function normalizeWritingDays(raw: unknown): WritingDay[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, number>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<WritingDay>;
    if (typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    if (typeof d.words !== 'number' || !Number.isFinite(d.words) || d.words < 0) continue;
    byDate.set(d.date, Math.max(byDate.get(d.date) ?? 0, Math.round(d.words)));
  }
  return [...byDate.entries()]
    .map(([date, words]) => ({ date, words }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-365);
}

export interface WritingStats {
  todayWords: number;
  /** Últimos 14 dias (inclui hoje), do mais antigo ao mais recente. */
  lastDays: WritingDay[];
  /** Dias seguidos escrevendo até hoje (ou até ontem, se hoje ainda não). */
  streak: number;
  activeDays: number;
  averagePerActiveDay: number;
  bestDay: WritingDay | null;
}

export function writingStats(days: WritingDay[] | undefined, today = localDateKey()): WritingStats {
  const map = new Map((days ?? []).map((d) => [d.date, d.words]));
  const lastDays: WritingDay[] = [];
  const base = new Date(`${today}T12:00:00`);
  for (let i = 13; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    lastDays.push({ date: key, words: map.get(key) ?? 0 });
  }
  let streak = 0;
  const cursor = new Date(base);
  if (!map.get(localDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while ((map.get(localDateKey(cursor)) ?? 0) > 0) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const active = (days ?? []).filter((d) => d.words > 0);
  const total = active.reduce((s, d) => s + d.words, 0);
  return {
    todayWords: map.get(today) ?? 0,
    lastDays,
    streak,
    activeDays: active.length,
    averagePerActiveDay: active.length ? Math.round(total / active.length) : 0,
    bestDay: active.length ? active.reduce((a, b) => (b.words > a.words ? b : a)) : null,
  };
}

/* ---------------- Análise de repetições e frases ---------------- */

const STOPWORDS = new Set(
  ('a o e de do da dos das em no na nos nas um uma uns umas que com por para se ao aos à às ' +
    'ele ela eles elas eu você nós meu minha seu sua este esta esse essa isso isto como mais ' +
    'mas foi era ser ter não sim já também muito quando onde quem lhe lhes me te nos vos ' +
    'sobre entre depois antes então apenas ainda assim porque pois ou nem sem sob até desde ' +
    'foi foram são está estão estava estavam tinha tinham havia há vai vão iria seria').split(' '),
);

export interface RepeatedWord { word: string; count: number }
export interface RepeatedPhrase { phrase: string; count: number }
export interface LongSentence { sceneId: string; sceneTitle: string; text: string; words: number }
export interface TextAnalysis {
  totalWords: number;
  sentences: number;
  averageSentenceWords: number;
  repeatedWords: RepeatedWord[];
  repeatedPhrases: RepeatedPhrase[];
  longSentences: LongSentence[];
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
}

/**
 * Análise de um conjunto de cenas (uma cena ou o livro inteiro):
 * palavras de conteúdo mais repetidas, expressões repetidas (2–3
 * palavras) e frases longas demais para revisar.
 */
export function analyzeText(
  scenes: { id: string; title: string; content: string }[],
  longSentenceLimit = 35,
): TextAnalysis {
  const wordCounts = new Map<string, number>();
  const phraseCounts = new Map<string, number>();
  const longSentences: LongSentence[] = [];
  let totalWords = 0;
  let sentenceCount = 0;
  let sentenceWords = 0;

  for (const scene of scenes) {
    const text = htmlToText(scene.content);
    const tokens = tokenize(text);
    totalWords += tokens.length;
    for (const token of tokens) {
      if (token.length < 3 || STOPWORDS.has(token)) continue;
      wordCounts.set(token, (wordCounts.get(token) ?? 0) + 1);
    }
    for (const size of [2, 3]) {
      for (let i = 0; i + size <= tokens.length; i++) {
        const gram = tokens.slice(i, i + size);
        if (gram.every((w) => STOPWORDS.has(w))) continue;
        const key = gram.join(' ');
        phraseCounts.set(key, (phraseCounts.get(key) ?? 0) + 1);
      }
    }
    for (const sentence of splitSentences(text)) {
      const words = countWords(sentence);
      if (!words) continue;
      sentenceCount++;
      sentenceWords += words;
      if (words > longSentenceLimit) {
        longSentences.push({ sceneId: scene.id, sceneTitle: scene.title, text: sentence, words });
      }
    }
  }

  const repeatedWords = [...wordCounts.entries()]
    .filter(([, count]) => count >= 3)
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 20);
  const repeatedPhrases = [...phraseCounts.entries()]
    .filter(([, count]) => count >= 3)
    .map(([phrase, count]) => ({ phrase, count }))
    .sort((a, b) => b.count - a.count || b.phrase.length - a.phrase.length)
    .filter((item, i, all) =>
      // Expressão de 2 palavras contida numa de 3 com a mesma contagem é ruído.
      !all.some((other, j) => j !== i && other.count === item.count && other.phrase.includes(item.phrase)))
    .slice(0, 15);

  return {
    totalWords,
    sentences: sentenceCount,
    averageSentenceWords: sentenceCount ? Math.round((sentenceWords / sentenceCount) * 10) / 10 : 0,
    repeatedWords,
    repeatedPhrases,
    longSentences: longSentences.sort((a, b) => b.words - a.words).slice(0, 30),
  };
}

/* ---------------- Mapa de presença ---------------- */

export interface PresenceEntry {
  card: Card;
  /** Cenas vinculadas à ficha ou onde o nome é mencionado. */
  sceneIds: string[];
  mentions: number;
  /** Índice (ordem de leitura) da última cena em que aparece; -1 se nunca. */
  lastSceneIndex: number;
  /** Cenas desde a última aparição (sumiço na história). */
  scenesSinceLast: number;
}

function mentionCount(text: string, name: string): number {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!escaped) return 0;
  const matches = text.match(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu'));
  return matches?.length ?? 0;
}

/**
 * Presença de personagens e locais: combina cenas vinculadas à ficha
 * com menções ao nome no texto (nome completo e primeiro nome, quando
 * o primeiro nome tem pelo menos 3 letras).
 */
export function presenceMap(project: Project): PresenceEntry[] {
  const scenes = orderedNodes(project.nodes).filter((n) => n.type === 'scene');
  const sceneTexts = scenes.map((s) => htmlToText(s.content));
  return project.cards
    .filter((c) => c.type === 'personagem' || c.type === 'local')
    .map((card) => {
      const name = card.title.trim();
      const firstName = name.split(/\s+/)[0] ?? '';
      const sceneIds: string[] = [];
      let mentions = 0;
      let lastSceneIndex = -1;
      scenes.forEach((scene, i) => {
        const full = mentionCount(sceneTexts[i], name);
        const first = firstName && firstName !== name && firstName.length >= 3
          ? mentionCount(sceneTexts[i], firstName)
          : 0;
        // Menções ao nome completo já contam o primeiro nome; usa o maior.
        const count = Math.max(full, first);
        mentions += count;
        if (count > 0 || card.linkedSceneIds.includes(scene.id)) {
          sceneIds.push(scene.id);
          lastSceneIndex = i;
        }
      });
      return {
        card,
        sceneIds,
        mentions,
        lastSceneIndex,
        scenesSinceLast: lastSceneIndex < 0 ? scenes.length : scenes.length - 1 - lastSceneIndex,
      };
    })
    .sort((a, b) => b.sceneIds.length - a.sceneIds.length || b.mentions - a.mentions);
}
