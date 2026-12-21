import type { Project } from './types';
import { countWords, htmlToText, orderedNodes } from './text';
import { localDateKey, splitSentences } from './tools';

/**
 * Ferramentas 0.11.0 inspiradas em apps de escrita consolidados:
 * quadro de cenas (Scrivener/NovelPad), linhas narrativas (Dabble
 * Plot Grid), pendências no texto, consistência de nomes, revisão de
 * estilo (ProWritingAid), legibilidade e páginas, prazo do livro
 * (NaNoWriMo/Novlr), gerador de nomes, entrevista do personagem
 * (bibisco) e sinopse exportável (Scrivener Outliner/Compile).
 */

const scenesOf = (p: Project) => orderedNodes(p.nodes).filter((n) => n.type === 'scene');

/* 1. Quadro de cenas (corkboard) */
export interface CorkCard {
  sceneId: string; title: string; chapterTitle: string | null;
  synopsis: string; status: string; words: number; tags: string[];
}
export function corkboard(p: Project): CorkCard[] {
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  return scenesOf(p).map((s) => {
    let chapterTitle: string | null = null;
    let cur = s.parentId ? byId.get(s.parentId) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (cur.type === 'chapter') { chapterTitle = cur.title; break; }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    const text = htmlToText(s.content).replace(/\s+/g, ' ').trim();
    return {
      sceneId: s.id, title: s.title, chapterTitle,
      synopsis: (s.notes?.trim() || text).slice(0, 220),
      status: s.status, words: countWords(s.content), tags: normalizeTags(s.tags),
    };
  });
}

/* 2. Linhas narrativas (etiquetas de cena) */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== 'string') continue;
    const tag = t.trim().slice(0, 40);
    if (tag && !out.some((x) => x.toLowerCase() === tag.toLowerCase())) out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}
export function parseTags(input: string): string[] {
  return normalizeTags(input.split(/[,;]/));
}
export interface PlotThread { tag: string; sceneIds: string[]; words: number; firstIndex: number; lastIndex: number }
export function plotThreads(p: Project): PlotThread[] {
  const scenes = scenesOf(p);
  const map = new Map<string, PlotThread>();
  scenes.forEach((s, i) => {
    for (const tag of normalizeTags(s.tags)) {
      const t = map.get(tag.toLowerCase()) ?? { tag, sceneIds: [], words: 0, firstIndex: i, lastIndex: i };
      t.sceneIds.push(s.id); t.words += countWords(s.content); t.lastIndex = i;
      map.set(tag.toLowerCase(), t);
    }
  });
  return [...map.values()].sort((a, b) => b.sceneIds.length - a.sceneIds.length);
}

/* 3. Pendências deixadas no texto */
export interface PendingMark { sceneId: string; sceneTitle: string; mark: string; context: string }
export function pendingMarks(p: Project): PendingMark[] {
  const out: PendingMark[] = [];
  const re = /\[(?:todo|pesquisar|revisar|verificar|nome|data)[^\]]*\]|XXX+|\bTODO\b|\?\?\?+/gi;
  for (const s of scenesOf(p)) {
    const text = htmlToText(s.content);
    for (const m of text.matchAll(re)) {
      const i = m.index ?? 0;
      out.push({
        sceneId: s.id, sceneTitle: s.title, mark: m[0],
        context: text.slice(Math.max(0, i - 50), i + m[0].length + 50).replace(/\s+/g, ' ').trim(),
      });
    }
  }
  return out;
}

/* 4. Consistência de nomes (grafias parecidas) */
function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length][b.length];
}
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export interface NameVariant { a: string; b: string; countA: number; countB: number }
export function nameVariants(p: Project): NameVariant[] {
  const counts = new Map<string, number>();
  for (const s of scenesOf(p)) {
    for (const m of htmlToText(s.content).matchAll(/(?<![\p{L}])[\p{Lu}][\p{Ll}]{2,}(?![\p{L}])/gu)) {
      counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
    }
  }
  const names = [...counts.keys()];
  const out: NameVariant[] = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = names[i]; const b = names[j];
    if (a[0] !== b[0] || Math.abs(a.length - b.length) > 2) continue;
    const d = editDistance(norm(a), norm(b));
    const prefix = norm(a).startsWith(norm(b)) || norm(b).startsWith(norm(a));
    if (d > 0 && (d <= (Math.max(a.length, b.length) >= 7 ? 2 : 1) || (prefix && d <= 2))) {
      out.push({ a, b, countA: counts.get(a)!, countB: counts.get(b)! });
    }
  }
  return out.sort((x, y) => (y.countA + y.countB) - (x.countA + x.countB)).slice(0, 30);
}

/* 5. Revisão de estilo em português */
export interface StyleFinding { kind: string; label: string; count: number; examples: string[] }
const CLICHES = ['coração disparado', 'olhos brilhantes', 'sorriso de orelha a orelha', 'arrepio na espinha',
  'silêncio ensurdecedor', 'tempo parou', 'mundo desabou', 'lágrimas escorreram', 'peito apertado', 'frio na barriga'];
const FILTER_WORDS = ['parecia', 'parece', 'sentiu', 'sente', 'viu', 'olhou', 'percebeu', 'notou', 'pensou', 'soube', 'ouviu'];
export function styleCheck(p: Project): StyleFinding[] {
  const text = scenesOf(p).map((s) => htmlToText(s.content)).join('\n');
  const words = Math.max(1, countWords(text));
  const collect = (re: RegExp, limit = 6) => [...text.matchAll(re)].map((m) => m[0]);
  const mente = collect(/\b[\p{L}]+mente\b/giu);
  const passive = collect(/\b(?:foi|foram|era|eram|será|serão|é|são)\s+[\p{L}]+(?:ado|ada|ados|adas|ido|ida|idos|idas)\b/giu);
  const filter = FILTER_WORDS.flatMap((w) => collect(new RegExp(`\\b${w}\\b`, 'giu')));
  const cliches = CLICHES.flatMap((c) => collect(new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')));
  const per = (n: number) => `${n} (${(Math.round((n / words) * 1000 * 10) / 10).toLocaleString('pt-BR')} a cada mil palavras)`;
  return [
    { kind: 'mente', label: `Advérbios em -mente: ${per(mente.length)}`, count: mente.length, examples: [...new Set(mente.map((x) => x.toLowerCase()))].slice(0, 8) },
    { kind: 'passiva', label: `Possível voz passiva: ${per(passive.length)}`, count: passive.length, examples: [...new Set(passive.map((x) => x.toLowerCase()))].slice(0, 8) },
    { kind: 'filtro', label: `Palavras-filtro (parecia, sentiu, viu…): ${per(filter.length)}`, count: filter.length, examples: [...new Set(filter.map((x) => x.toLowerCase()))].slice(0, 8) },
    { kind: 'cliche', label: `Clichês conhecidos: ${cliches.length}`, count: cliches.length, examples: [...new Set(cliches.map((x) => x.toLowerCase()))].slice(0, 8) },
  ];
}

/* 6. Legibilidade e tamanho de manuscrito */
export interface Readability { score: number; label: string; words: number; sentences: number; pages: number; characters: number }
function syllables(word: string): number {
  return Math.max(1, (word.toLowerCase().match(/[aeiouáéíóúâêôãõàü]+/g) ?? []).length);
}
export function readability(p: Project): Readability {
  const text = scenesOf(p).map((s) => htmlToText(s.content)).join('\n');
  const tokens = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const sentences = Math.max(1, splitSentences(text).length);
  const syl = tokens.reduce((sum, w) => sum + syllables(w), 0);
  // Flesch adaptado ao português (Martins et al.).
  const score = tokens.length
    ? Math.max(0, Math.min(100, Math.round(248.835 - 1.015 * (tokens.length / sentences) - 84.6 * (syl / tokens.length))))
    : 0;
  const label = !tokens.length ? 'Sem texto ainda'
    : score >= 75 ? 'Leitura fácil' : score >= 50 ? 'Leitura média' : score >= 25 ? 'Leitura difícil' : 'Leitura muito difícil';
  return {
    score, label, words: tokens.length, sentences,
    pages: Math.ceil(tokens.length / 250), characters: text.length,
  };
}

/* 7. Prazo do livro */
export interface DeadlinePlan { daysLeft: number; remainingWords: number; wordsPerDay: number; overdue: boolean; reached: boolean }
export function deadlinePlan(p: Project, deadline: string, today = localDateKey()): DeadlinePlan | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const daysLeft = Math.round((new Date(`${deadline}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
  const current = scenesOf(p).reduce((s, n) => s + countWords(n.content), 0);
  const goal = p.settings.bookGoal ?? 0;
  const remainingWords = goal > 0 ? Math.max(0, goal - current) : 0;
  return {
    daysLeft, remainingWords, overdue: daysLeft < 0 && remainingWords > 0,
    reached: goal > 0 && remainingWords === 0,
    wordsPerDay: daysLeft > 0 ? Math.ceil(remainingWords / daysLeft) : remainingWords,
  };
}

/* 8. Gerador de nomes */
export type NameStyle = 'fantasia' | 'ficcao' | 'realista' | 'lugar';
const NAME_PARTS: Record<NameStyle, { start: string[]; mid: string[]; end: string[] }> = {
  fantasia: { start: ['Ae', 'Bel', 'Cor', 'Dra', 'El', 'Fa', 'Gal', 'Hel', 'Il', 'Ka', 'Lor', 'Mir', 'Nar', 'Or', 'Rha', 'Syl', 'Tha', 'Val', 'Zar'], mid: ['a', 'e', 'ia', 'o', 'u', 'ae', 'or', 'il'], end: ['dor', 'eth', 'ia', 'ion', 'is', 'mir', 'nor', 'ra', 'th', 'wyn', 'a', 'os'] },
  ficcao: { start: ['Ax', 'Cy', 'Dex', 'Echo', 'Juno', 'Kade', 'Lux', 'Neo', 'Nyx', 'Orion', 'Rex', 'Sol', 'Vega', 'Zed', 'Ivo', 'Mira'], mid: ['-', '', ''], end: ['7', '9', 'X', 'Prime', 'Voss', 'Kane', 'Rho', 'Tann', ''] },
  realista: { start: ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Felipe', 'Gabi', 'Heitor', 'Inês', 'João', 'Lara', 'Marcos', 'Nina', 'Otávio', 'Paula', 'Rafael', 'Sofia', 'Tiago', 'Valentina', 'Yasmin'], mid: [' '], end: ['Almeida', 'Barros', 'Cardoso', 'Duarte', 'Freitas', 'Gomes', 'Lima', 'Moraes', 'Nogueira', 'Pires', 'Ramos', 'Sales', 'Teixeira', 'Vieira'] },
  lugar: { start: ['Alto', 'Baixo', 'Bela', 'Boa', 'Campo', 'Costa', 'Monte', 'Nova', 'Pedra', 'Porto', 'Santa', 'São', 'Vale', 'Vila'], mid: [' '], end: ['Azul', 'Clara', 'do Sul', 'Grande', 'Nova', 'Verde', 'das Flores', 'do Norte', 'Alta', 'Serena'] },
};
export function generateNames(style: NameStyle, count = 12, random: () => number = Math.random): string[] {
  const parts = NAME_PARTS[style];
  const pick = (arr: string[]) => arr[Math.floor(random() * arr.length)];
  const out = new Set<string>();
  let guard = 0;
  while (out.size < count && guard++ < 200) {
    out.add(style === 'realista' || style === 'lugar'
      ? `${pick(parts.start)} ${pick(parts.end)}`
      : `${pick(parts.start)}${pick(parts.mid)}${pick(parts.end)}`);
  }
  return [...out];
}

/* 9. Entrevista do personagem (bibisco) */
export const CHARACTER_INTERVIEW = [
  'O que ele/ela mais quer na história?',
  'O que ele/ela mais teme perder?',
  'Qual é o maior defeito — e como ele atrapalha?',
  'Qual é a maior qualidade — e quando ela falha?',
  'Que segredo ele/ela esconde de todos?',
  'Como fala: frases curtas ou longas? Algum bordão?',
  'Como se veste e se move? Um gesto típico?',
  'Qual foi o momento que mais o/a marcou antes da história?',
  'Quem ele/ela ama, odeia e inveja — e por quê?',
  'O que ele/ela precisa aprender até o fim?',
];
export function characterInterviewTemplate(name: string): string {
  return CHARACTER_INTERVIEW.map((q) => `${q}\n`).join('\n');
}

/* 10. Sinopse / estrutura exportável */
export function outlineDocument(p: Project): { txt: string; markdown: string } {
  const cards = new Map(corkboard(p).map((c) => [c.sceneId, c]));
  const txt: string[] = [p.title.toUpperCase(), p.author, ''].filter(Boolean);
  const md: string[] = [`# ${p.title}`, p.author ? `*${p.author}*` : '', ''].filter(Boolean);
  for (const node of orderedNodes(p.nodes)) {
    if (node.type === 'part') { txt.push('', node.title.toUpperCase()); md.push('', `## ${node.title}`); }
    else if (node.type === 'chapter' || node.type === 'page') { txt.push('', node.title); md.push('', `### ${node.title}`); }
    else {
      const card = cards.get(node.id);
      const line = `- ${node.title} (${card?.words ?? 0} palavras${card?.tags.length ? `; ${card.tags.join(', ')}` : ''})`;
      txt.push(line); md.push(line);
      if (card?.synopsis) { txt.push(`  ${card.synopsis}`); md.push(`  ${card.synopsis}`); }
    }
  }
  return { txt: txt.join('\n') + '\n', markdown: md.join('\n') + '\n' };
}
