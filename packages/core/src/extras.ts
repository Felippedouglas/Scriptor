/**
 * Ferramentas 0.12.0, inspiradas em apps de escrita consolidados:
 * POV por cena (Manuskript/yWriter), curva de tensão (Dabble),
 * plantios e recompensas, objetivo/conflito/desfecho da cena
 * (yWriter), mapa de relacionamentos por co-aparição (bibisco/
 * NovelPad), comparador de versões (Scrivener), calendário de
 * escrita, lista de verificação de publicação, glossário do mundo
 * e referências de pesquisa (Scrivener Research).
 */

import type { GlossaryTerm, Project, ResearchRef, StoryPromise } from './types';
import { uid } from './types';
import { countWords, htmlToText, orderedNodes } from './text';
import { pendingMarks } from './features';

const scenesOf = (p: Project) => orderedNodes(p.nodes).filter((n) => n.type === 'scene');

/* ---------- 1. POV por cena ---------- */

export interface PovStat {
  pov: string;
  scenes: number;
  words: number;
  /** Maior sequência de cenas seguidas sem trocar de narrador. */
  longestRun: number;
}

export function povReport(project: Project): { stats: PovStat[]; withoutPov: number } {
  const scenes = scenesOf(project);
  const byPov = new Map<string, PovStat>();
  let withoutPov = 0;
  let runPov = '';
  let run = 0;
  for (const scene of scenes) {
    const pov = (scene.pov ?? '').trim();
    if (!pov) { withoutPov++; runPov = ''; run = 0; continue; }
    const stat = byPov.get(pov) ?? { pov, scenes: 0, words: 0, longestRun: 0 };
    stat.scenes++;
    stat.words += countWords(scene.content);
    run = pov === runPov ? run + 1 : 1;
    runPov = pov;
    stat.longestRun = Math.max(stat.longestRun, run);
    byPov.set(pov, stat);
  }
  return { stats: [...byPov.values()].sort((a, b) => b.words - a.words), withoutPov };
}

/* ---------- 2. Curva de tensão ---------- */

export interface TensionPoint { sceneId: string; title: string; tension: number | null }

export function tensionCurve(project: Project): {
  points: TensionPoint[]; rated: number; flatStretches: number;
} {
  const points = scenesOf(project).map((s) => ({
    sceneId: s.id, title: s.title,
    tension: typeof s.tension === 'number' ? s.tension : null,
  }));
  let flatStretches = 0;
  let flat = 0;
  for (const point of points) {
    flat = point.tension !== null && point.tension <= 2 ? flat + 1 : 0;
    if (flat === 3) flatStretches++;
  }
  return { points, rated: points.filter((p) => p.tension !== null).length, flatStretches };
}

/* ---------- 3. Plantios e recompensas ---------- */

export interface PromiseStatus {
  promise: StoryPromise;
  plantedTitle?: string;
  resolvedTitle?: string;
  /** Cenas entre o plantio e o fim do livro, se ainda sem recompensa. */
  scenesWaiting: number;
}

export function promiseReport(project: Project): PromiseStatus[] {
  const scenes = scenesOf(project);
  const indexOf = new Map(scenes.map((s, i) => [s.id, i]));
  const titleOf = new Map(scenes.map((s) => [s.id, s.title]));
  return (project.promises ?? []).map((promise) => {
    const planted = promise.plantedSceneId ? indexOf.get(promise.plantedSceneId) : undefined;
    return {
      promise,
      plantedTitle: promise.plantedSceneId ? titleOf.get(promise.plantedSceneId) : undefined,
      resolvedTitle: promise.resolvedSceneId ? titleOf.get(promise.resolvedSceneId) : undefined,
      scenesWaiting: !promise.resolvedSceneId && planted !== undefined
        ? Math.max(0, scenes.length - 1 - planted) : 0,
    };
  });
}

export function normalizePromises(raw: unknown): StoryPromise[] {
  if (!Array.isArray(raw)) return [];
  const out: StoryPromise[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.title !== 'string' || !r.title.trim()) continue;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : uid(),
      title: r.title.slice(0, 200),
      plantedSceneId: typeof r.plantedSceneId === 'string' ? r.plantedSceneId : undefined,
      resolvedSceneId: typeof r.resolvedSceneId === 'string' ? r.resolvedSceneId : undefined,
      note: typeof r.note === 'string' ? r.note.slice(0, 500) : undefined,
    });
  }
  return out;
}

/* ---------- 4. Objetivo, conflito e desfecho ---------- */

export function scenesWithoutGoal(project: Project): { sceneId: string; title: string }[] {
  return scenesOf(project)
    .filter((s) => !(s.goal ?? '').trim())
    .map((s) => ({ sceneId: s.id, title: s.title }));
}

/* ---------- 5. Mapa de relacionamentos (co-aparição) ---------- */

export interface RelationshipPair { a: string; b: string; scenesTogether: number }

export function relationshipMap(project: Project): {
  pairs: RelationshipPair[]; isolated: string[];
} {
  const characters = project.cards.filter((c) => c.type === 'personagem');
  const scenes = scenesOf(project);
  const appearsIn = new Map<string, Set<string>>();
  for (const card of characters) {
    const set = new Set(card.linkedSceneIds);
    const name = card.title.trim().toLowerCase();
    if (name) {
      for (const scene of scenes) {
        if (htmlToText(scene.content).toLowerCase().includes(name)) set.add(scene.id);
      }
    }
    appearsIn.set(card.title, set);
  }
  const pairs: RelationshipPair[] = [];
  const connected = new Set<string>();
  for (let i = 0; i < characters.length; i++) {
    for (let j = i + 1; j < characters.length; j++) {
      const a = characters[i].title;
      const b = characters[j].title;
      const together = [...(appearsIn.get(a) ?? [])]
        .filter((id) => appearsIn.get(b)?.has(id)).length;
      if (together > 0) {
        pairs.push({ a, b, scenesTogether: together });
        connected.add(a); connected.add(b);
      }
    }
  }
  pairs.sort((x, y) => y.scenesTogether - x.scenesTogether);
  return {
    pairs,
    isolated: characters.map((c) => c.title).filter((t) => !connected.has(t)),
  };
}

/* ---------- 6. Comparador de versões (diff de palavras) ---------- */

export interface DiffPart { text: string; kind: 'same' | 'added' | 'removed' }

/** Diff por palavras (LCS) entre dois textos puros, com limite de tamanho. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const a = before.split(/\s+/).filter(Boolean).slice(0, 2000);
  const b = after.split(/\s+/).filter(Boolean).slice(0, 2000);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (text: string, kind: DiffPart['kind']) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += ` ${text}`;
    else parts.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { push(a[i], 'same'); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push(a[i], 'removed'); i++; }
    else { push(b[j], 'added'); j++; }
  }
  while (i < a.length) push(a[i++], 'removed');
  while (j < b.length) push(b[j++], 'added');
  return parts;
}

/* ---------- 7. Calendário de escrita ---------- */

export interface CalendarDay { date: string; words: number; level: 0 | 1 | 2 | 3 | 4 }

/** Últimas `weeks` semanas de escrita, um quadrado por dia. */
export function writingCalendar(project: Project, weeks = 17, today = new Date()): CalendarDay[] {
  const byDate = new Map((project.writingDays ?? []).map((d) => [d.date, d.words]));
  const days: CalendarDay[] = [];
  const total = weeks * 7;
  for (let offset = total - 1; offset >= 0; offset--) {
    const d = new Date(today);
    d.setDate(d.getDate() - offset);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const words = byDate.get(date) ?? 0;
    const level = words === 0 ? 0 : words < 250 ? 1 : words < 750 ? 2 : words < 1500 ? 3 : 4;
    days.push({ date, words, level: level as CalendarDay['level'] });
  }
  return days;
}

/* ---------- 8. Lista de verificação de publicação ---------- */

export interface PublishCheck { label: string; done: boolean; hint: string }

export function publishChecklist(project: Project): PublishCheck[] {
  const pages = new Set(project.nodes.filter((n) => n.type === 'page').map((n) => n.pageKind));
  const scenes = scenesOf(project);
  const pendingReview = (project.reviewMarks ?? []).filter((m) => !m.resolvedAt).length;
  const drafts = scenes.filter((s) => s.status === 'ideia' || s.status === 'rascunho').length;
  return [
    { label: 'Capa do livro', done: Boolean(project.coverDataUrl), hint: 'Envie uma capa em Ferramentas → Livro.' },
    { label: 'Nome do autor', done: Boolean(project.author.trim()), hint: 'Preencha o autor em Ferramentas → Livro.' },
    { label: 'Sumário', done: pages.has('sumario'), hint: 'Adicione a página de sumário na Estrutura.' },
    { label: 'Dedicatória ou epígrafe', done: pages.has('dedicatoria') || pages.has('epigrafe'), hint: 'Páginas de abertura dão acabamento ao livro.' },
    { label: 'Sobre o autor', done: pages.has('sobre-o-autor'), hint: 'Apresentação de quem escreveu, no fim do livro.' },
    { label: 'Contracapa', done: pages.has('contracapa'), hint: 'O texto que vende o livro para quem ainda não leu.' },
    { label: 'Sem pendências no texto', done: pendingMarks(project).length === 0, hint: 'Resolva marcas como [pesquisar] e XXX.' },
    { label: 'Revisão concluída', done: pendingReview === 0, hint: `${pendingReview} marcação(ões) de revisão em aberto.` },
    { label: 'Cenas fora do rascunho', done: drafts === 0 && scenes.length > 0, hint: `${drafts} cena(s) ainda em ideia/rascunho.` },
  ];
}

/* ---------- 9. Glossário do mundo ---------- */

export function glossaryMarkdown(project: Project): string {
  const terms = [...(project.glossary ?? [])].sort((a, b) => a.term.localeCompare(b.term, 'pt-BR'));
  return [`# Glossário — ${project.title}`, '',
    ...terms.map((t) => `**${t.term}** — ${t.definition}`), ''].join('\n');
}

export function normalizeGlossary(raw: unknown): GlossaryTerm[] {
  if (!Array.isArray(raw)) return [];
  const out: GlossaryTerm[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.term !== 'string' || !r.term.trim()) continue;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : uid(),
      term: r.term.slice(0, 120),
      definition: typeof r.definition === 'string' ? r.definition.slice(0, 1000) : '',
    });
  }
  return out;
}

/* ---------- 10. Referências de pesquisa ---------- */

export function normalizeResearch(raw: unknown): ResearchRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ResearchRef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.title !== 'string' || !r.title.trim()) continue;
    const url = typeof r.url === 'string' && /^https?:\/\//i.test(r.url.trim()) ? r.url.trim() : '';
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : uid(),
      title: r.title.slice(0, 200),
      url,
      note: typeof r.note === 'string' ? r.note.slice(0, 500) : undefined,
    });
  }
  return out;
}
