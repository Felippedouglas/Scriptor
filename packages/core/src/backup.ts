import type { Project } from './types';
import { nowIso, uid } from './types';
import { normalizeReviewMarks } from './review';
import { normalizeWritingDays } from './tools';

/**
 * Formato de backup do Scriptor (versionado). É o mesmo arquivo usado na
 * exportação/importação manual e, futuramente, na sincronização com o
 * Google Drive de cada usuário (ponto de extensão: ver docs/ARQUITETURA.md).
 */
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
    id: typeof p.id === 'string' ? p.id : uid(),
    title: p.title,
    author: typeof p.author === 'string' ? p.author : '',
    subtitle: typeof p.subtitle === 'string' ? p.subtitle : '',
    coverDataUrl: typeof p.coverDataUrl === 'string' ? p.coverDataUrl : null,
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : now,
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : now,
    deletedAt: null,
    settings: {
      font: p.settings?.font ?? 'Georgia',
      fontSize: p.settings?.fontSize ?? 18,
      indent: p.settings?.indent ?? 'medio',
      dailyGoal: typeof p.settings?.dailyGoal === 'number' && p.settings.dailyGoal > 0 ? Math.round(p.settings.dailyGoal) : undefined,
    },
    nodes: p.nodes.map((n, i) => ({
      id: n.id,
      parentId: typeof n.parentId === 'string' ? n.parentId : null,
      type: n.type === 'part' || n.type === 'chapter' ? n.type : 'scene',
      title: n.title,
      content: typeof n.content === 'string' ? n.content : '',
      status: ['ideia', 'revisao', 'pronto', 'final'].includes(n.status) ? n.status : 'rascunho',
      notes: typeof n.notes === 'string' ? n.notes : undefined,
      startingPoint: n.startingPoint === true ? true : undefined,
      order: typeof n.order === 'number' ? n.order : i,
    })),
    cards: Array.isArray(p.cards) ? p.cards : [],
    events: Array.isArray(p.events) ? p.events : [],
    trash: Array.isArray(p.trash) ? p.trash : [],
    versions: Array.isArray(p.versions) ? p.versions : [],
    reviewMarks: normalizeReviewMarks(p.reviewMarks),
    writingDays: normalizeWritingDays(p.writingDays),
  };
}

/** Lê e valida um backup JSON. Lança Error com mensagem neutra se inválido. */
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
    throw new Error('Versão de backup não suportada.');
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
  return {
    ...project,
    id: uid(),
    title: `${project.title} (importado)`,
    nodes: project.nodes.map((n) => ({
      ...n,
      id: remap(n.id),
      parentId: n.parentId ? remap(n.parentId) : null,
    })),
    cards: project.cards.map((c) => ({
      ...c,
      id: uid(),
      linkedSceneIds: c.linkedSceneIds.map((id) => idMap.get(id) ?? id),
    })),
    events: project.events.map((e) => ({ ...e, id: uid() })),
    reviewMarks: (project.reviewMarks ?? []).map((m) => ({
      ...m,
      id: uid(),
      sceneId: idMap.get(m.sceneId) ?? m.sceneId,
    })),
    trash: [],
    versions: [],
    updatedAt: nowIso(),
  };
}
