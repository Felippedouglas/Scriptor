import type { BookNode, Card, Project, WritingDay } from './types';
import { uid } from './types';
import {
  countWords, descendantsOf, htmlToMarkdown, htmlToText, orderedNodes, slugify,
} from './text';

/**
 * Ferramentas de escrita (lógica pura, sem interface):
 * estatísticas com meta diária, análise de repetições/frases longas e
 * mapa de presença de personagens/locais (0.8.0); tempo de leitura,
 * diálogo x narração, ritmo por capítulo, nomes sem ficha, meta do
 * livro, duplicar cena, exportar trecho, variedade de frases, cenas
 * fora da média e previsão pelo ritmo (0.9.0). Sprint e leitura em
 * voz alta vivem na interface (temporizador e voz do aparelho).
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
    .slice(0, 60)
    .filter((item, i, all) =>
      // Expressão de 2 palavras contida numa de 3 com a mesma contagem é ruído.
      // Corta para o topo antes do filtro: em livro grande o filtro
      // sobre todas as expressões travava a interface por segundos.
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

/* ---------------- Base comum das ferramentas 0.9.0 ---------------- */

/** Cena avulsa aceita pelas análises (mesmo formato usado em analyzeText). */
export interface SceneLike { id: string; title: string; content: string }

function scenesOf(input: Project | SceneLike[]): SceneLike[] {
  if (Array.isArray(input)) return input;
  return orderedNodes(input.nodes).filter((n) => n.type === 'scene');
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function percent(part: number, total: number): number {
  return total > 0 ? round1((part / total) * 100) : 0;
}

/** Palavras sem contar travessão/hífen solto como palavra. */
function proseWords(text: string): number {
  return countWords(text.replace(/(^|\s)[—–-]+(?=\s|$)/g, ' '));
}

function ancestorOfType(
  project: Project,
  node: BookNode,
  type: BookNode['type'],
): BookNode | null {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>([node.id]);
  let current = node.parentId ? byId.get(node.parentId) : undefined;
  while (current && !seen.has(current.id)) {
    if (current.type === type) return current;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return null;
}

/* ---------------- Tempo estimado de leitura ---------------- */

export interface ChapterReadingTime {
  /** Id do capítulo; null = cenas fora de qualquer capítulo. */
  chapterId: string | null;
  title: string;
  words: number;
  sceneCount: number;
  minutes: number;
}

export interface ReadingTime {
  wordsPerMinute: number;
  totalWords: number;
  totalMinutes: number;
  chapters: ChapterReadingTime[];
}

/**
 * Tempo estimado de leitura do livro e de cada capítulo.
 * `wordsPerMinute` inválido (≤ 0) volta ao padrão de 200.
 * Configuração sugerida para a interface: settings.readingWordsPerMinute.
 */
export function readingTime(project: Project, wordsPerMinute = 200): ReadingTime {
  const wpm = Number.isFinite(wordsPerMinute) && wordsPerMinute > 0 ? wordsPerMinute : 200;
  const rhythm = chapterRhythm(project);
  return {
    wordsPerMinute: wpm,
    totalWords: rhythm.totalWords,
    totalMinutes: round1(rhythm.totalWords / wpm),
    chapters: rhythm.chapters.map((c) => ({
      chapterId: c.id,
      title: c.title,
      words: c.words,
      sceneCount: c.sceneCount,
      minutes: round1(c.words / wpm),
    })),
  };
}

/** "45 min", "1 h 20 min", "2 h" — para exibir o tempo de leitura. */
export function formatReadingTime(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 1) return minutes > 0 ? 'menos de 1 min' : '0 min';
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/* ---------------- Diálogo x narração ---------------- */

export interface SceneDialogueRatio {
  sceneId: string;
  sceneTitle: string;
  totalWords: number;
  dialogueWords: number;
  narrationWords: number;
  dialoguePercent: number;
  narrationPercent: number;
}

export interface DialogueRatio {
  totalWords: number;
  dialogueWords: number;
  narrationWords: number;
  dialoguePercent: number;
  narrationPercent: number;
  scenes: SceneDialogueRatio[];
}

/**
 * Diálogo x narração. Conta como diálogo: linha/parágrafo começando
 * com travessão (— ou –), alternando fala e atribuição a cada novo
 * travessão ("— Vem cá — disse ela. — Agora."), e trechos entre
 * aspas (“ ”, " " ou « ») em qualquer linha. O resto é narração.
 */
export function dialogueRatio(input: Project | SceneLike[]): DialogueRatio {
  const scenes = scenesOf(input).map((scene) => {
    let dialogueWords = 0;
    let narrationWords = 0;
    for (const rawLine of htmlToText(scene.content).split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^[—–]/.test(line)) {
        const segments = line.replace(/^[—–]\s*/, '').split(/\s+[—–]\s+|\s+[—–]$/);
        segments.forEach((segment, i) => {
          if (i % 2 === 0) dialogueWords += proseWords(segment);
          else narrationWords += proseWords(segment);
        });
      } else {
        let quoted = 0;
        for (const match of line.matchAll(/“([^”]*)”|"([^"]*)"|«([^»]*)»/g)) {
          quoted += proseWords(match[1] ?? match[2] ?? match[3] ?? '');
        }
        dialogueWords += quoted;
        narrationWords += Math.max(0, proseWords(line) - quoted);
      }
    }
    const totalWords = dialogueWords + narrationWords;
    return {
      sceneId: scene.id,
      sceneTitle: scene.title,
      totalWords,
      dialogueWords,
      narrationWords,
      dialoguePercent: percent(dialogueWords, totalWords),
      narrationPercent: percent(narrationWords, totalWords),
    };
  });
  const dialogueWords = scenes.reduce((s, c) => s + c.dialogueWords, 0);
  const narrationWords = scenes.reduce((s, c) => s + c.narrationWords, 0);
  const totalWords = dialogueWords + narrationWords;
  return {
    totalWords,
    dialogueWords,
    narrationWords,
    dialoguePercent: percent(dialogueWords, totalWords),
    narrationPercent: percent(narrationWords, totalWords),
    scenes,
  };
}

/* ---------------- Ritmo por capítulo/parte ---------------- */

export interface ChapterRhythmEntry {
  /** Id do capítulo; null = cenas fora de qualquer capítulo. */
  id: string | null;
  title: string;
  partId: string | null;
  partTitle: string | null;
  words: number;
  sceneCount: number;
  averageSceneWords: number;
  percentOfBook: number;
}

export interface PartRhythmEntry {
  id: string;
  title: string;
  words: number;
  sceneCount: number;
  chapterCount: number;
  averageSceneWords: number;
  percentOfBook: number;
}

export interface ChapterRhythm {
  totalWords: number;
  totalScenes: number;
  averageChapterWords: number;
  maxChapterWords: number;
  chapters: ChapterRhythmEntry[];
  parts: PartRhythmEntry[];
}

/**
 * Palavras e cenas por capítulo e por parte, em ordem de leitura —
 * base para o gráfico de ritmo. Capítulos vazios entram com zero
 * (o buraco no ritmo também é informação).
 */
export function chapterRhythm(project: Project): ChapterRhythm {
  const ordered = orderedNodes(project.nodes);
  const scenes = ordered.filter((n) => n.type === 'scene');
  const sceneWords = new Map(scenes.map((s) => [s.id, countWords(s.content)]));
  const totalWords = [...sceneWords.values()].reduce((s, w) => s + w, 0);

  const byChapter = new Map<string | null, { words: number; sceneCount: number }>();
  const byPart = new Map<string, { words: number; sceneCount: number }>();
  for (const scene of scenes) {
    const words = sceneWords.get(scene.id) ?? 0;
    const chapterId = ancestorOfType(project, scene, 'chapter')?.id ?? null;
    const chapterAgg = byChapter.get(chapterId) ?? { words: 0, sceneCount: 0 };
    chapterAgg.words += words;
    chapterAgg.sceneCount++;
    byChapter.set(chapterId, chapterAgg);
    const part = ancestorOfType(project, scene, 'part');
    if (part) {
      const partAgg = byPart.get(part.id) ?? { words: 0, sceneCount: 0 };
      partAgg.words += words;
      partAgg.sceneCount++;
      byPart.set(part.id, partAgg);
    }
  }

  const chapters: ChapterRhythmEntry[] = ordered
    .filter((n) => n.type === 'chapter')
    .map((chapter) => {
      const agg = byChapter.get(chapter.id) ?? { words: 0, sceneCount: 0 };
      const part = ancestorOfType(project, chapter, 'part');
      return {
        id: chapter.id,
        title: chapter.title,
        partId: part?.id ?? null,
        partTitle: part?.title ?? null,
        words: agg.words,
        sceneCount: agg.sceneCount,
        averageSceneWords: agg.sceneCount ? Math.round(agg.words / agg.sceneCount) : 0,
        percentOfBook: percent(agg.words, totalWords),
      };
    });
  const orphan = byChapter.get(null);
  if (orphan) {
    chapters.push({
      id: null,
      title: 'Sem capítulo',
      partId: null,
      partTitle: null,
      words: orphan.words,
      sceneCount: orphan.sceneCount,
      averageSceneWords: orphan.sceneCount ? Math.round(orphan.words / orphan.sceneCount) : 0,
      percentOfBook: percent(orphan.words, totalWords),
    });
  }

  const parts: PartRhythmEntry[] = ordered
    .filter((n) => n.type === 'part')
    .map((part) => {
      const agg = byPart.get(part.id) ?? { words: 0, sceneCount: 0 };
      return {
        id: part.id,
        title: part.title,
        words: agg.words,
        sceneCount: agg.sceneCount,
        chapterCount: ordered.filter(
          (n) => n.type === 'chapter' && ancestorOfType(project, n, 'part')?.id === part.id,
        ).length,
        averageSceneWords: agg.sceneCount ? Math.round(agg.words / agg.sceneCount) : 0,
        percentOfBook: percent(agg.words, totalWords),
      };
    });

  return {
    totalWords,
    totalScenes: scenes.length,
    averageChapterWords: chapters.length ? Math.round(totalWords / chapters.length) : 0,
    maxChapterWords: chapters.reduce((m, c) => Math.max(m, c.words), 0),
    chapters,
    parts,
  };
}

/* ---------------- Nomes próprios sem ficha ---------------- */

export interface NameWithoutCard {
  name: string;
  count: number;
  sceneCount: number;
  sceneIds: string[];
}

const NON_NAMES = new Set(
  ('janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro ' +
    'segunda terça quarta quinta sexta sábado domingo capítulo parte cena prólogo epílogo').split(' '),
);

function normalizeName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function isSentenceStart(text: string, index: number): boolean {
  const prefix = text.slice(0, index);
  if (!prefix.trim() || /\n\s*$/.test(prefix)) return true;
  const trimmed = prefix.replace(/\s+$/, '');
  const last = trimmed.slice(-1);
  if ('.!?…'.includes(last)) return true;
  if ('—–"“«‘('.includes(last)) {
    const before = trimmed.slice(0, -1).replace(/\s+$/, '');
    return !before || /\n$/.test(before) || '.!?…:'.includes(before.slice(-1));
  }
  return false;
}

/**
 * Nomes próprios frequentes sem ficha: palavras capitalizadas no meio
 * da frase (início de frase/parágrafo/diálogo não conta, para não
 * confundir palavra comum com nome), agrupando formas compostas
 * ("Lian Serath", "Maria de Lourdes"). Forma completa e forma curta
 * contam separado. Exclui o que já tem ficha — título inteiro ou
 * qualquer palavra do título ("Lian" some se existe "Lian Serath").
 */
export function namesWithoutCards(
  project: Project,
  options: { minCount?: number; limit?: number } = {},
): NameWithoutCard[] {
  const minCount = Math.max(1, Math.floor(options.minCount ?? 2));
  const limit = Math.max(1, Math.floor(options.limit ?? 30));
  const cardTitles = new Set(project.cards.map((c) => normalizeName(c.title)));
  const cardWords = new Set(
    project.cards.flatMap((c) => normalizeName(c.title).split(/[^a-z0-9]+/).filter(Boolean)),
  );
  const found = new Map<string, { name: string; count: number; sceneIds: string[] }>();
  const tokenRe = /[\p{Lu}][\p{Ll}]+(?:['’][\p{Ll}]+)*(?:-[\p{Lu}\p{Ll}][\p{Ll}]+)*/gu;

  for (const scene of scenesOf(project)) {
    const text = htmlToText(scene.content);
    const tokens = [...text.matchAll(tokenRe)].map((m) => ({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      sentenceStart: isSentenceStart(text, m.index),
      embedded: m.index > 0 && /[\p{L}]/u.test(text[m.index - 1]),
    }));
    // Agrupa tokens capitalizados vizinhos em um nome composto.
    const groups: { name: string; sentenceStart: boolean; embedded: boolean }[] = [];
    tokens.forEach((token, i) => {
      const prev = tokens[i - 1];
      const gap = prev ? text.slice(prev.end, token.start) : '';
      const continues = prev && groups.length > 0
        && (/^ ?$/.test(gap) || /^ (de|da|do|das|dos) $/i.test(gap));
      if (continues) {
        const group = groups[groups.length - 1];
        group.name += gap + token.text;
      } else {
        groups.push({ name: token.text, sentenceStart: token.sentenceStart, embedded: token.embedded });
      }
    });
    for (const group of groups) {
      if (group.sentenceStart || group.embedded) continue;
      const key = normalizeName(group.name);
      const words = key.split(/[^a-z0-9]+/).filter(Boolean);
      if (words.length === 1 && NON_NAMES.has(words[0])) continue;
      if (cardTitles.has(key) || words.some((w) => cardWords.has(w))) continue;
      const entry = found.get(key) ?? { name: group.name, count: 0, sceneIds: [] };
      entry.count++;
      if (!entry.sceneIds.includes(scene.id)) entry.sceneIds.push(scene.id);
      found.set(key, entry);
    }
  }

  return [...found.values()]
    .filter((e) => e.count >= minCount)
    .map((e) => ({ name: e.name, count: e.count, sceneCount: e.sceneIds.length, sceneIds: e.sceneIds }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, limit);
}

/* ---------------- Meta total do livro ---------------- */

export interface BookGoalProgress {
  currentWords: number;
  goalWords: number;
  /** Percentual atingido (pode passar de 100). */
  percent: number;
  /** Percentual limitado a 100, para barra de progresso. */
  percentCapped: number;
  remainingWords: number;
  excessWords: number;
  reached: boolean;
}

/**
 * Progresso da meta total do livro. Meta ausente/inválida (≤ 0)
 * devolve percentuais zerados e reached=false.
 * Configuração sugerida para a interface: settings.bookGoalWords.
 */
export function bookGoalProgress(project: Project, goalWords: number): BookGoalProgress {
  const currentWords = scenesOf(project).reduce((s, scene) => s + countWords(scene.content), 0);
  const goal = Number.isFinite(goalWords) && goalWords > 0 ? Math.round(goalWords) : 0;
  const pct = goal > 0 ? round1((currentWords / goal) * 100) : 0;
  return {
    currentWords,
    goalWords: goal,
    percent: pct,
    percentCapped: Math.min(100, pct),
    remainingWords: goal > 0 ? Math.max(0, goal - currentWords) : 0,
    excessWords: goal > 0 ? Math.max(0, currentWords - goal) : 0,
    reached: goal > 0 && currentWords >= goal,
  };
}

/* ---------------- Duplicar cena ---------------- */

export interface DuplicateSceneResult {
  /** Nós novos (cópia da cena + descendentes, se houver), ids novos. */
  nodes: BookNode[];
  newSceneId: string;
  insertAfterId: string;
  /**
   * Nova ordem dos irmãos que precisam mudar para a cópia ficar logo
   * abaixo da original. Aplicar junto: project.nodes.map(n =>
   * renumbered... ) e acrescentar `nodes`.
   */
  renumberedSiblings: { id: string; order: number }[];
}

/**
 * Prepara a duplicação de uma cena logo abaixo da original, sem
 * alterar o projeto. A cópia ganha título " (cópia)", mantém texto,
 * status e notas, mas não herda o ponto de partida da história.
 * Devolve null se a cena não existir ou não for cena.
 */
export function duplicateSceneNodes(
  project: Project,
  sceneId: string,
): DuplicateSceneResult | null {
  const original = project.nodes.find((n) => n.id === sceneId);
  if (!original || original.type !== 'scene') return null;

  const siblings = project.nodes
    .filter((n) => n.parentId === original.parentId)
    .sort((a, b) => a.order - b.order);
  const originalIndex = siblings.findIndex((n) => n.id === sceneId);
  const renumberedSiblings = siblings
    .map((sibling, i) => ({ id: sibling.id, order: i <= originalIndex ? i : i + 1 }))
    .filter((entry, i) => entry.order !== siblings[i].order);

  const descendantIds = new Set(descendantsOf(project.nodes, sceneId).map((n) => n.id));
  const idMap = new Map<string, string>([[sceneId, uid()]]);
  const clones = orderedNodes(project.nodes)
    .filter((n) => n.id === sceneId || descendantIds.has(n.id))
    .map((node) => {
      if (!idMap.has(node.id)) idMap.set(node.id, uid());
      const isCopy = node.id === sceneId;
      return {
        ...node,
        id: idMap.get(node.id)!,
        parentId: isCopy ? node.parentId : (idMap.get(node.parentId ?? '') ?? node.parentId),
        title: isCopy ? `${node.title} (cópia)` : node.title,
        order: isCopy ? originalIndex + 1 : node.order,
        startingPoint: isCopy ? undefined : node.startingPoint,
      };
    });

  return {
    nodes: clones,
    newSceneId: idMap.get(sceneId)!,
    insertAfterId: sceneId,
    renumberedSiblings,
  };
}

/* ---------------- Exportar trecho (cena/capítulo) ---------------- */

export interface ExportedExcerpt {
  id: string;
  title: string;
  /** Base sugerida para o nome do arquivo (sem extensão). */
  fileNameBase: string;
  words: number;
  txt: string;
  markdown: string;
}

/** Texto puro e Markdown só de uma cena. Null se não existir/for outro tipo. */
export function exportSceneText(
  project: Project,
  sceneId: string,
  options: { includeTitle?: boolean } = {},
): ExportedExcerpt | null {
  const scene = project.nodes.find((n) => n.id === sceneId);
  if (!scene || scene.type !== 'scene') return null;
  const includeTitle = options.includeTitle ?? true;
  const text = htmlToText(scene.content);
  const md = htmlToMarkdown(scene.content);
  return {
    id: scene.id,
    title: scene.title,
    fileNameBase: slugify(scene.title),
    words: countWords(scene.content),
    txt: [includeTitle ? scene.title.toUpperCase() : '', text].filter(Boolean).join('\n\n') + '\n',
    markdown: [includeTitle ? `## ${scene.title}` : '', md].filter(Boolean).join('\n\n') + '\n',
  };
}

/**
 * Texto puro e Markdown só de um capítulo (aceita parte também,
 * exportando tudo abaixo dela), cenas em ordem de leitura.
 * Null se não existir ou for cena.
 */
export function exportChapterText(
  project: Project,
  chapterId: string,
  options: { includeTitles?: boolean } = {},
): ExportedExcerpt | null {
  const chapter = project.nodes.find((n) => n.id === chapterId);
  if (!chapter || chapter.type === 'scene') return null;
  const includeTitles = options.includeTitles ?? true;
  const descendantIds = new Set(descendantsOf(project.nodes, chapterId).map((n) => n.id));
  const inside = orderedNodes(project.nodes).filter((n) => descendantIds.has(n.id));

  const txtParts: string[] = includeTitles ? [chapter.title.toUpperCase()] : [];
  const mdParts: string[] = includeTitles ? [`## ${chapter.title}`] : [];
  let words = 0;
  const sceneCount = inside.filter((n) => n.type === 'scene').length;
  for (const node of inside) {
    if (node.type === 'scene') {
      words += countWords(node.content);
      if (includeTitles && sceneCount > 1) {
        txtParts.push(node.title.toUpperCase());
        mdParts.push(`### ${node.title}`);
      }
      const text = htmlToText(node.content);
      if (text) txtParts.push(text);
      const md = htmlToMarkdown(node.content);
      if (md) mdParts.push(md);
    } else if (includeTitles) {
      txtParts.push(node.title.toUpperCase());
      mdParts.push(`### ${node.title}`);
    }
  }
  return {
    id: chapter.id,
    title: chapter.title,
    fileNameBase: slugify(chapter.title),
    words,
    txt: txtParts.join('\n\n') + '\n',
    markdown: mdParts.join('\n\n') + '\n',
  };
}

/* ---------------- Variedade de frases ---------------- */

export interface SentenceBucket { count: number; percent: number }

export interface SentenceVarietyEntry {
  totalSentences: number;
  totalWords: number;
  averageWords: number;
  medianWords: number;
  short: SentenceBucket;
  medium: SentenceBucket;
  long: SentenceBucket;
}

export interface SentenceVariety extends SentenceVarietyEntry {
  scenes: (SentenceVarietyEntry & { sceneId: string; sceneTitle: string })[];
}

function sentenceEntry(lengths: number[], shortMax: number, longMin: number): SentenceVarietyEntry {
  const sorted = [...lengths].sort((a, b) => a - b);
  const totalWords = lengths.reduce((s, n) => s + n, 0);
  const bucket = (count: number): SentenceBucket => ({
    count,
    percent: percent(count, lengths.length),
  });
  return {
    totalSentences: lengths.length,
    totalWords,
    averageWords: lengths.length ? round1(totalWords / lengths.length) : 0,
    medianWords: lengths.length
      ? (sorted.length % 2
        ? sorted[(sorted.length - 1) / 2]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
      : 0,
    short: bucket(lengths.filter((n) => n <= shortMax).length),
    medium: bucket(lengths.filter((n) => n > shortMax && n < longMin).length),
    long: bucket(lengths.filter((n) => n >= longMin).length),
  };
}

/**
 * Ritmo da prosa: distribuição de frases curtas (≤ 10 palavras),
 * médias (11–24) e longas (≥ 25), por cena e no total.
 * Limites ajustáveis em options.
 */
export function sentenceVariety(
  input: Project | SceneLike[],
  options: { shortMax?: number; longMin?: number } = {},
): SentenceVariety {
  const shortMax = options.shortMax ?? 10;
  const longMin = Math.max(shortMax + 1, options.longMin ?? 25);
  const allLengths: number[] = [];
  const scenes = scenesOf(input).map((scene) => {
    const lengths = splitSentences(htmlToText(scene.content))
      .map((sentence) => proseWords(sentence))
      .filter((n) => n > 0);
    allLengths.push(...lengths);
    return { sceneId: scene.id, sceneTitle: scene.title, ...sentenceEntry(lengths, shortMax, longMin) };
  });
  return { ...sentenceEntry(allLengths, shortMax, longMin), scenes };
}

/* ---------------- Cenas fora da média ---------------- */

export interface SceneLengthOutlier {
  sceneId: string;
  sceneTitle: string;
  chapterId: string | null;
  chapterTitle: string | null;
  words: number;
  /** Quantas vezes a média da cena (0,5 = metade; 3 = o triplo). */
  ratioToAverage: number;
  kind: 'longa' | 'curta';
}

export interface SceneLengthOutliers {
  sceneCount: number;
  totalWords: number;
  averageWords: number;
  medianWords: number;
  outliers: SceneLengthOutlier[];
}

/**
 * Cenas muito mais longas/curtas que a média: pelo menos `factor`
 * vezes a média (padrão 2×) ou no máximo 1/`factor` dela. Com menos
 * de 4 cenas não há base para comparar e a lista vem vazia.
 */
export function sceneLengthOutliers(
  project: Project,
  options: { factor?: number } = {},
): SceneLengthOutliers {
  const factor = options.factor && options.factor > 1 ? options.factor : 2;
  const scenes = scenesOf(project) as BookNode[];
  const lengths = scenes.map((s) => countWords(s.content));
  const totalWords = lengths.reduce((s, n) => s + n, 0);
  const averageWords = scenes.length ? totalWords / scenes.length : 0;
  const sorted = [...lengths].sort((a, b) => a - b);
  const medianWords = sorted.length
    ? (sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : 0;

  const outliers: SceneLengthOutlier[] = [];
  if (scenes.length >= 4 && averageWords > 0) {
    scenes.forEach((scene, i) => {
      const words = lengths[i];
      const ratio = words / averageWords;
      if (ratio < factor && ratio > 1 / factor) return;
      const chapter = ancestorOfType(project, scene, 'chapter');
      outliers.push({
        sceneId: scene.id,
        sceneTitle: scene.title,
        chapterId: chapter?.id ?? null,
        chapterTitle: chapter?.title ?? null,
        words,
        ratioToAverage: Math.round(ratio * 100) / 100,
        kind: ratio >= factor ? 'longa' : 'curta',
      });
    });
    outliers.sort((a, b) =>
      Math.abs(Math.log(b.ratioToAverage || 0.01)) - Math.abs(Math.log(a.ratioToAverage || 0.01)));
  }
  return {
    sceneCount: scenes.length,
    totalWords,
    averageWords: Math.round(averageWords),
    medianWords,
    outliers,
  };
}

/* ---------------- Previsão pelo ritmo de escrita ---------------- */

export interface WritingPaceForecast {
  goalWords: number;
  currentWords: number;
  remainingWords: number;
  reached: boolean;
  /** Janela analisada, em dias (padrão 14). */
  windowDays: number;
  /** Dias da janela com escrita registrada. */
  activeDays: number;
  /** Média de palavras por dia corrido na janela recente. */
  dailyAverage: number;
  /** Dias estimados até a meta; null sem ritmo/meta, 0 se atingida. */
  daysRemaining: number | null;
  /** Data estimada AAAA-MM-DD; null sem ritmo/meta. */
  estimatedDate: string | null;
}

/**
 * Previsão de quando a meta total é atingida pelo ritmo recente:
 * média por dia corrido (dias sem escrever contam) nos últimos
 * `windowDays` dias. Histórico mais curto que a janela usa só os
 * dias desde o primeiro registro dentro dela.
 */
export function writingPaceForecast(
  days: WritingDay[] | undefined,
  goalWords: number,
  currentWords: number,
  options: { today?: string; windowDays?: number } = {},
): WritingPaceForecast {
  const today = options.today ?? localDateKey();
  const windowDays = Math.max(1, Math.floor(options.windowDays ?? 14));
  const goal = Number.isFinite(goalWords) && goalWords > 0 ? Math.round(goalWords) : 0;
  const current = Math.max(0, Math.round(currentWords || 0));
  const remainingWords = goal > 0 ? Math.max(0, goal - current) : 0;
  const reached = goal > 0 && current >= goal;

  const base = new Date(`${today}T12:00:00`);
  const windowStart = new Date(base);
  windowStart.setDate(windowStart.getDate() - (windowDays - 1));
  const startKey = localDateKey(windowStart);
  const recent = (days ?? []).filter((d) => d.date >= startKey && d.date <= today && d.words > 0);
  const recentWords = recent.reduce((s, d) => s + d.words, 0);
  const firstKey = recent.length ? recent.map((d) => d.date).sort()[0] : null;
  const effectiveDays = firstKey
    ? Math.min(windowDays, Math.round(
      (base.getTime() - new Date(`${firstKey}T12:00:00`).getTime()) / 86_400_000) + 1)
    : windowDays;
  const dailyAverageExact = recentWords > 0 ? recentWords / Math.max(1, effectiveDays) : 0;

  let daysRemaining: number | null = null;
  let estimatedDate: string | null = null;
  if (reached) {
    daysRemaining = 0;
    estimatedDate = today;
  } else if (goal > 0 && dailyAverageExact > 0) {
    daysRemaining = Math.ceil(remainingWords / dailyAverageExact);
    const estimate = new Date(base);
    estimate.setDate(estimate.getDate() + daysRemaining);
    estimatedDate = localDateKey(estimate);
  }

  return {
    goalWords: goal,
    currentWords: current,
    remainingWords,
    reached,
    windowDays,
    activeDays: recent.length,
    dailyAverage: round1(dailyAverageExact),
    daysRemaining,
    estimatedDate,
  };
}
