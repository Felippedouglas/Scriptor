import { normalizeTags } from './features';
import type { Card, Project, TimelineEvent, TrashItem, VersionSnapshot } from './types';
import { BOOK_FONTS, nowIso, uid } from './types';
import { sanitizeSceneHtml, slugify } from './text';
import { normalizeReviewMarks } from './review';
import { normalizeWritingDays } from './tools';
import { normalizeGenres } from './genres';
import { normalizePageKind } from './pages';
import { normalizeGlossary, normalizePromises, normalizeResearch } from './extras';

/**
 * Formato de backup do Scriptor (versionado). É o mesmo arquivo usado na
 * exportação/importação manual e na sincronização com o Google Drive de
 * cada usuário (ponto de extensão: ver docs/ARQUITETURA.md).
 *
 * Desde a 0.9.0 o arquivo tem extensão própria, `.scriptor` (o conteúdo
 * continua sendo o JSON versionado abaixo, com o histórico/versões do
 * livro dentro). Backups antigos `.json` continuam sendo importados —
 * a leitura é pelo conteúdo, não pela extensão.
 */

/** Extensão do arquivo próprio do Scriptor (backup exportado e Drive). */
export const BACKUP_EXTENSION = '.scriptor';
/** Extensão dos backups antigos, ainda aceita na importação. */
export const LEGACY_BACKUP_EXTENSION = '.json';
/** Tipo MIME do arquivo `.scriptor` (JSON por dentro). */
export const BACKUP_MIME_TYPE = 'application/vnd.scriptor.project+json';
/** Valor para o atributo `accept` do seletor de arquivo de importação. */
export const BACKUP_ACCEPT =
  `${BACKUP_EXTENSION},${LEGACY_BACKUP_EXTENSION},${BACKUP_MIME_TYPE},application/json`;

/** Nome sugerido do backup exportado: `<titulo>-backup.scriptor`. */
export function backupFileName(project: Pick<Project, 'title'> | string): string {
  const title = typeof project === 'string' ? project : project.title;
  return `${slugify(title) || 'livro'}-backup${BACKUP_EXTENSION}`;
}

/** Verdadeiro para nomes de backup novos (`.scriptor`) e antigos (`.json`). */
export function isBackupFileName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return lower.endsWith(BACKUP_EXTENSION) || lower.endsWith(LEGACY_BACKUP_EXTENSION);
}
export interface ScriptorBackup {
  format: 'scriptor-backup';
  version: 1;
  exportedAt: string;
  project: Project;
}

export function makeBackup(project: Project): ScriptorBackup {
  return {
    format: 'scriptor-backup',
    version: 1,
    exportedAt: nowIso(),
    project: structuredClone(project),
  };
}

export function serializeBackup(project: Project): string {
  return JSON.stringify(makeBackup(project), null, 2);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateProject(v: unknown): Project {
  if (!isRecord(v)) throw new Error('Backup inválido: projeto ausente.');
  const p = v as Partial<Project>;
  if (typeof p.title !== 'string' || !Array.isArray(p.nodes)) {
    throw new Error('Backup inválido: estrutura do livro não reconhecida.');
  }
  for (const node of p.nodes) {
    if (!isRecord(node) || typeof node.id !== 'string' || typeof node.title !== 'string') {
      throw new Error('Backup inválido: item de estrutura corrompido.');
    }
  }
  const now = nowIso();
  return {
    id: typeof p.id === 'string' && p.id ? p.id : uid(),
    title: p.title,
    author: typeof p.author === 'string' ? p.author : '',
    subtitle: typeof p.subtitle === 'string' ? p.subtitle : '',
    // Capa só como imagem embutida; qualquer outra URL é descartada.
    coverDataUrl: typeof p.coverDataUrl === 'string'
      && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(p.coverDataUrl)
      ? p.coverDataUrl : null,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : now,
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : now,
    deletedAt: null,
    settings: {
      font: typeof p.settings?.font === 'string' && BOOK_FONTS.includes(p.settings.font)
        ? p.settings.font : 'Georgia',
      fontSize: typeof p.settings?.fontSize === 'number' && Number.isFinite(p.settings.fontSize)
        ? Math.min(26, Math.max(14, Math.round(p.settings.fontSize))) : 18,
      indent: ['nenhum', 'pequeno', 'medio', 'grande'].includes(p.settings?.indent ?? '')
        ? p.settings!.indent : 'medio',
      dailyGoal: typeof p.settings?.dailyGoal === 'number' && p.settings.dailyGoal > 0 ? Math.round(p.settings.dailyGoal) : undefined,
      bookGoal: typeof p.settings?.bookGoal === 'number' && p.settings.bookGoal > 0 ? Math.round(p.settings.bookGoal) : undefined,
      deadline: typeof p.settings?.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.settings.deadline) ? p.settings.deadline : undefined,
    },
    nodes: p.nodes.map((n, i) => ({
      id: n.id,
      parentId: typeof n.parentId === 'string' ? n.parentId : null,
      type: n.type === 'part' || n.type === 'chapter' || n.type === 'page' ? n.type : 'scene',
      title: n.title,
      content: typeof n.content === 'string' ? sanitizeSceneHtml(n.content) : '',
      status: ['ideia', 'revisao', 'pronto', 'final'].includes(n.status) ? n.status : 'rascunho',
      notes: typeof n.notes === 'string' ? n.notes : undefined,
      startingPoint: n.startingPoint === true ? true : undefined,
      tags: normalizeTags(n.tags),
      pageKind: normalizePageKind(n.pageKind),
      pov: typeof n.pov === 'string' ? n.pov.slice(0, 120) : undefined,
      tension: typeof n.tension === 'number' && n.tension >= 1 && n.tension <= 5
        ? Math.round(n.tension) : undefined,
      goal: typeof n.goal === 'string' ? n.goal.slice(0, 500) : undefined,
      conflict: typeof n.conflict === 'string' ? n.conflict.slice(0, 500) : undefined,
      outcome: typeof n.outcome === 'string' ? n.outcome.slice(0, 500) : undefined,
      storyWhen: typeof n.storyWhen === 'string' ? n.storyWhen.slice(0, 120) : undefined,
      order: typeof n.order === 'number' ? n.order : i,
    })),
    cards: normalizeCards(p.cards),
    events: normalizeEvents(p.events),
    trash: normalizeTrash(p.trash),
    versions: normalizeVersions(p.versions),
    reviewMarks: normalizeReviewMarks(p.reviewMarks),
    writingDays: normalizeWritingDays(p.writingDays),
    genres: normalizeGenres(p.genres),
    promises: normalizePromises(p.promises),
    glossary: normalizeGlossary(p.glossary),
    research: normalizeResearch(p.research),
  };
}


function normalizeCards(raw: unknown): Card[] {
  if (!Array.isArray(raw)) return [];
  const out: Card[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.title !== 'string') continue;
    out.push({
      id: typeof item.id === 'string' && item.id ? item.id : uid(),
      type: item.type === 'local' || item.type === 'nota' ? item.type : 'personagem',
      title: item.title,
      body: typeof item.body === 'string' ? item.body : '',
      linkedSceneIds: Array.isArray(item.linkedSceneIds)
        ? item.linkedSceneIds.filter((x): x is string => typeof x === 'string') : [],
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : nowIso(),
    });
  }
  return out;
}

function normalizeEvents(raw: unknown): TimelineEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: TimelineEvent[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.title !== 'string') continue;
    out.push({
      id: typeof item.id === 'string' && item.id ? item.id : uid(),
      date: typeof item.date === 'string' ? item.date : '',
      title: item.title,
      description: typeof item.description === 'string' ? item.description : '',
      order: typeof item.order === 'number' ? item.order : undefined,
    });
  }
  return out;
}

function normalizeTrash(raw: unknown): TrashItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is TrashItem =>
    isRecord(item)
    && (item.kind === 'estrutura' || item.kind === 'ficha' || item.kind === 'evento')
    && typeof item.label === 'string'
    && item.payload !== undefined);
}

function normalizeVersions(raw: unknown): VersionSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: VersionSnapshot[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isRecord(item.data) || !Array.isArray(item.data.nodes)) continue;
    try {
      const { versions: _ignored, ...data } = validateProject(item.data);
      out.push({
        id: typeof item.id === 'string' && item.id ? item.id : uid(),
        label: typeof item.label === 'string' ? item.label : 'Versão',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : nowIso(),
        // Histórico (0.9.0): automática/manual + resumo do que mudou.
        // Backups antigos não têm os campos — ficam ausentes (= manual).
        kind: item.kind === 'automatica' || item.kind === 'manual' ? item.kind : undefined,
        summary: typeof item.summary === 'string' && item.summary.trim()
          ? item.summary.trim().slice(0, 500) : undefined,
        data,
      });
    } catch { /* versão corrompida é descartada, o livro entra */ }
  }
  return out;
}

/**
 * Lê e valida o conteúdo de um backup (`.scriptor` novo ou `.json`
 * antigo — o conteúdo é o mesmo JSON versionado). Lança Error com
 * mensagem neutra se inválido.
 */
export function parseBackup(json: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Arquivo inválido: não é um backup do Scriptor.');
  }
  if (!isRecord(data) || data.format !== 'scriptor-backup') {
    throw new Error('Arquivo inválido: não é um backup do Scriptor.');
  }
  if (data.version !== 1) {
    throw new Error(typeof data.version === 'number' && data.version > 1
      ? 'Este backup é de uma versão mais nova do Scriptor. Atualize o aplicativo para importar.'
      : 'Versão de backup não suportada.');
  }
  return validateProject(data.project);
}

/**
 * Prepara um projeto importado para entrar na biblioteca sem colidir com
 * um projeto existente de mesmo id: gera ids novos para projeto e itens.
 */
export function prepareImportedProject(project: Project, existingIds: Set<string>): Project {
  if (!existingIds.has(project.id)) return project;
  const idMap = new Map<string, string>();
  const remap = (id: string) => {
    if (!idMap.has(id)) idMap.set(id, uid());
    return idMap.get(id)!;
  };
  const newId = uid();
  // Remapeia um projeto inteiro (o importado e cada versão guardada),
  // preservando versões e lixeira em vez de descartá-las.
  const remapProject = (p: Project, id: string): Project => ({
    ...p,
    id,
    nodes: p.nodes.map((n) => ({
      ...n,
      id: remap(n.id),
      parentId: n.parentId ? remap(n.parentId) : null,
    })),
    promises: (p.promises ?? []).map((pr) => ({
      ...pr,
      id: uid(),
      plantedSceneId: pr.plantedSceneId ? remap(pr.plantedSceneId) : undefined,
      resolvedSceneId: pr.resolvedSceneId ? remap(pr.resolvedSceneId) : undefined,
    })),
    cards: p.cards.map((c) => ({
      ...c,
      id: remap(c.id),
      linkedSceneIds: c.linkedSceneIds.map((x) => remap(x)),
    })),
    events: p.events.map((e) => ({ ...e, id: remap(e.id) })),
    reviewMarks: (p.reviewMarks ?? []).map((m) => ({
      ...m,
      id: uid(),
      sceneId: remap(m.sceneId),
    })),
    trash: p.trash.map((item) => ({
      ...item,
      id: uid(),
      payload: Array.isArray(item.payload)
        ? item.payload.map((n) => ({
          ...n,
          id: remap(n.id),
          parentId: n.parentId ? remap(n.parentId) : null,
        }))
        : { ...item.payload, id: remap(item.payload.id) },
    })),
    versions: [],
  });
  const versions = project.versions.map((v) => {
    const { versions: _ignored, ...data } = remapProject(
      { ...v.data, versions: [] } as Project, newId);
    return { ...v, id: uid(), data };
  });
  return {
    ...remapProject(project, newId),
    title: `${project.title} (importado)`,
    versions,
    updatedAt: nowIso(),
  };
}
