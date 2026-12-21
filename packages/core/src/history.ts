import type {
  BookNode, Card, Project, TimelineEvent, VersionKind, VersionSnapshot,
} from './types';
import { nowIso, uid } from './types';
import { countWords } from './text';

/**
 * Histórico de versões do livro (0.9.0): versões automáticas criadas
 * quando a escrita pausa, com resumo do que mudou, ao lado das versões
 * manuais guardadas pela pessoa.
 *
 * Lógica pura, sem interface nem armazenamento: a interface registra o
 * instante da última edição, agenda um temporizador com
 * `nextAutoVersionDelayMs` (ou chama `maybeCreateAutoVersion` de tempos
 * em tempos) e salva o projeto devolvido. As versões viajam dentro do
 * projeto, então backup `.scriptor` e Drive levam o histórico junto.
 */

/** Pausa na escrita para criar uma versão automática (2 minutos). */
export const AUTO_VERSION_IDLE_MS = 2 * 60_000;
/** Quantidade máxima de versões automáticas guardadas por livro. */
export const MAX_AUTO_VERSIONS = 30;

/** Projeto sem a lista de versões (estado guardado num snapshot). */
export type ProjectSnapshotData = Omit<Project, 'versions'>;

/** Origem da versão; ausente (backup antigo) conta como manual. */
export function versionKind(version: VersionSnapshot): VersionKind {
  return version.kind === 'automatica' ? 'automatica' : 'manual';
}

export function isAutoVersion(version: VersionSnapshot): boolean {
  return versionKind(version) === 'automatica';
}

/** Versão mais recente (manual ou automática), ou null se não houver. */
export function latestVersion(versions: VersionSnapshot[]): VersionSnapshot | null {
  let latest: VersionSnapshot | null = null;
  for (const version of versions) {
    if (!latest || version.createdAt > latest.createdAt) latest = version;
  }
  return latest;
}

/**
 * Impressão do conteúdo relevante do livro, para decidir se houve
 * alteração desde a última versão. Ignora o que não é conteúdo:
 * `updatedAt`, configurações de leitura, estatísticas por dia,
 * marcações de revisão, lixeira e a própria lista de versões.
 */
export function projectContentFingerprint(
  project: Project | ProjectSnapshotData,
): string {
  const nodes = [...project.nodes]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((n) => [
      n.id, n.parentId, n.type, n.title, n.content, n.status,
      n.notes ?? '', n.startingPoint === true, n.order,
    ]);
  const cards = [...project.cards]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => [c.id, c.type, c.title, c.body, [...c.linkedSceneIds].sort()]);
  const events = [...project.events]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => [e.id, e.date, e.title, e.description, e.order ?? null]);
  return JSON.stringify([
    project.title, project.author, project.subtitle, project.coverDataUrl,
    nodes, cards, events,
  ]);
}

/** Houve alteração de conteúdo desde a versão dada (sem versão = sim). */
export function hasProjectChangedSinceVersion(
  project: Project,
  version: VersionSnapshot | null | undefined,
): boolean {
  if (!version) return true;
  return projectContentFingerprint(project) !== projectContentFingerprint(version.data);
}

const NODE_LABEL: Record<
  BookNode['type'],
  { singular: string; plural: string; renamed: string; feminine: boolean }
> = {
  part: { singular: 'parte', plural: 'partes', renamed: 'renomeada', feminine: true },
  chapter: { singular: 'capítulo', plural: 'capítulos', renamed: 'renomeado', feminine: false },
  scene: { singular: 'cena', plural: 'cenas', renamed: 'renomeada', feminine: true },
  page: { singular: 'página', plural: 'páginas', renamed: 'renomeada', feminine: true },
};

function counted(count: number, singular: string, plural: string, suffix: string): string {
  return count === 1 ? `1 ${singular} ${suffix}` : `${count} ${plural} ${suffix}`;
}

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Resumo curto do que mudou entre um estado anterior e o atual, para
 * mostrar na lista de versões. Ex.: "+120 palavras em Cena 3, 1 ficha
 * alterada, capítulo renomeado: "Início" → "A partida"". Sem estado
 * anterior, é a versão inicial; sem diferenças, "Sem alterações".
 */
export function summarizeChanges(
  previous: Project | ProjectSnapshotData | null | undefined,
  current: Project | ProjectSnapshotData,
): string {
  if (!previous) return 'Versão inicial do histórico';
  const parts: string[] = [];

  if (previous.title !== current.title) parts.push('título do livro alterado');
  if (previous.author !== current.author) parts.push('autor alterado');
  if (previous.subtitle !== current.subtitle) parts.push('subtítulo alterado');
  if (previous.coverDataUrl !== current.coverDataUrl) parts.push('capa alterada');

  const prevNodes = byId(previous.nodes);
  const currNodes = byId(current.nodes);
  const added = current.nodes.filter((n) => !prevNodes.has(n.id));
  const removed = previous.nodes.filter((n) => !currNodes.has(n.id));
  for (const type of ['part', 'chapter', 'scene'] as const) {
    const label = NODE_LABEL[type];
    const newCount = added.filter((n) => n.type === type).length;
    const goneCount = removed.filter((n) => n.type === type).length;
    if (newCount) {
      parts.push(counted(newCount, label.singular, label.plural,
        newCount === 1 ? (label.feminine ? 'nova' : 'novo') : (label.feminine ? 'novas' : 'novos')));
    }
    if (goneCount) {
      parts.push(counted(goneCount, label.singular, label.plural,
        goneCount === 1 ? (label.feminine ? 'removida' : 'removido') : (label.feminine ? 'removidas' : 'removidos')));
    }
  }

  const renamed: BookNode[] = [];
  const textChanged: { node: BookNode; delta: number }[] = [];
  let reorganized = false;
  let sceneDetailsChanged = 0;
  for (const node of current.nodes) {
    const before = prevNodes.get(node.id);
    if (!before) continue;
    if (before.title !== node.title) renamed.push(node);
    if (before.parentId !== node.parentId || before.order !== node.order) reorganized = true;
    if (node.type === 'scene') {
      if (before.content !== node.content) {
        textChanged.push({
          node,
          delta: countWords(node.content) - countWords(before.content),
        });
      } else if (before.status !== node.status || (before.notes ?? '') !== (node.notes ?? '')
        || (before.startingPoint === true) !== (node.startingPoint === true)) {
        sceneDetailsChanged += 1;
      }
    }
  }
  for (const node of renamed.slice(0, 2)) {
    const before = prevNodes.get(node.id)!;
    const label = NODE_LABEL[node.type];
    parts.push(`${label.singular} ${label.renamed}: "${before.title}" → "${node.title}"`);
  }
  if (renamed.length > 2) parts.push(`mais ${renamed.length - 2} itens renomeados`);

  if (textChanged.length === 1) {
    const { node, delta } = textChanged[0];
    parts.push(delta !== 0
      ? `${delta > 0 ? '+' : ''}${delta} palavra${Math.abs(delta) === 1 ? '' : 's'} em ${node.title}`
      : `texto alterado em ${node.title}`);
  } else if (textChanged.length > 1) {
    const delta = textChanged.reduce((sum, c) => sum + c.delta, 0);
    parts.push(delta !== 0
      ? `${delta > 0 ? '+' : ''}${delta} palavras em ${textChanged.length} cenas`
      : `texto alterado em ${textChanged.length} cenas`);
  }
  if (sceneDetailsChanged) {
    parts.push(counted(sceneDetailsChanged, 'cena', 'cenas', sceneDetailsChanged === 1 ? 'atualizada' : 'atualizadas'));
  }
  if (reorganized) parts.push('estrutura reorganizada');

  parts.push(...summarizeCollection(
    previous.cards, current.cards, 'ficha', 'fichas',
    (a: Card, b: Card) => a.type !== b.type || a.title !== b.title || a.body !== b.body
      || a.linkedSceneIds.join(',') !== b.linkedSceneIds.join(','),
  ));
  parts.push(...summarizeCollection(
    previous.events, current.events, 'evento', 'eventos',
    (a: TimelineEvent, b: TimelineEvent) => a.date !== b.date || a.title !== b.title
      || a.description !== b.description || (a.order ?? null) !== (b.order ?? null),
  ));

  if (parts.length === 0) return 'Sem alterações';
  const shown = parts.slice(0, 5);
  if (parts.length > shown.length) shown.push('e outras alterações');
  return shown.join(', ');
}

function summarizeCollection<T extends { id: string }>(
  previous: T[],
  current: T[],
  singular: string,
  plural: string,
  changed: (before: T, now: T) => boolean,
): string[] {
  const prev = byId(previous);
  const curr = byId(current);
  const feminine = singular === 'ficha';
  const addedCount = current.filter((item) => !prev.has(item.id)).length;
  const removedCount = previous.filter((item) => !curr.has(item.id)).length;
  const changedCount = current.filter((item) => {
    const before = prev.get(item.id);
    return before !== undefined && changed(before, item);
  }).length;
  const out: string[] = [];
  if (addedCount) out.push(counted(addedCount, singular, plural, addedCount === 1 ? (feminine ? 'nova' : 'novo') : (feminine ? 'novas' : 'novos')));
  if (changedCount) out.push(counted(changedCount, singular, plural, changedCount === 1 ? (feminine ? 'alterada' : 'alterado') : (feminine ? 'alteradas' : 'alterados')));
  if (removedCount) out.push(counted(removedCount, singular, plural, removedCount === 1 ? (feminine ? 'removida' : 'removido') : (feminine ? 'removidas' : 'removidos')));
  return out;
}

/**
 * Mantém no máximo `maxAuto` versões automáticas (as mais recentes) e
 * nunca apaga versões manuais. Preserva a ordem da lista recebida.
 */
export function pruneAutoVersions(
  versions: VersionSnapshot[],
  maxAuto: number = MAX_AUTO_VERSIONS,
): VersionSnapshot[] {
  const autos = versions
    .filter(isAutoVersion)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (autos.length <= maxAuto) return versions;
  const keep = new Set(autos.slice(0, Math.max(0, maxAuto)).map((v) => v.id));
  return versions.filter((v) => !isAutoVersion(v) || keep.has(v.id));
}

export interface CreateVersionOptions {
  kind?: VersionKind;
  /** Nome da versão; padrão: "Versão automática"/"Versão manual". */
  label?: string;
  /** Resumo; padrão: calculado contra a versão mais recente do livro. */
  summary?: string;
  createdAt?: string;
  id?: string;
}

/** Cria o snapshot do estado atual do livro (sem alterar o projeto). */
export function createVersionSnapshot(
  project: Project,
  options: CreateVersionOptions = {},
): VersionSnapshot {
  const kind = options.kind ?? 'manual';
  const { versions: _ignored, ...data } = structuredClone(project);
  return {
    id: options.id ?? uid(),
    label: options.label?.trim()
      || (kind === 'automatica' ? 'Versão automática' : 'Versão manual'),
    createdAt: options.createdAt ?? nowIso(),
    kind,
    summary: options.summary ?? summarizeChanges(latestVersion(project.versions)?.data, project),
    data,
  };
}

/** Devolve o projeto com a versão no topo do histórico, já com o limite aplicado. */
export function addVersionSnapshot(
  project: Project,
  snapshot: VersionSnapshot,
  maxAuto: number = MAX_AUTO_VERSIONS,
): Project {
  return {
    ...project,
    versions: pruneAutoVersions([snapshot, ...project.versions], maxAuto),
  };
}

export type AutoVersionReason =
  | 'pronta'
  | 'aguardando-pausa'
  | 'sem-alteracoes'
  | 'sem-edicao';

export interface AutoVersionInput {
  project: Project;
  /** Instante da última edição nesta sessão (ms, ISO ou Date); null = não editou. */
  lastEditedAt: number | string | Date | null;
  /** Agora (ms ou Date); padrão: instante atual. */
  now?: number | Date;
  /** Pausa exigida; padrão AUTO_VERSION_IDLE_MS. */
  idleMs?: number;
}

export interface AutoVersionDecision {
  create: boolean;
  reason: AutoVersionReason;
  /** Resumo do que mudou (presente quando há alteração desde a última versão). */
  summary?: string;
  /** Tempo de pausa já decorrido desde a última edição, em ms. */
  idleForMs: number;
}

function toMs(value: number | string | Date | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime()
    : typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Decide se é hora de uma versão automática: houve edição, a escrita
 * pausou há pelo menos `idleMs` e o conteúdo mudou desde a versão mais
 * recente (manual ou automática — não duplica uma versão recém-guardada).
 */
export function evaluateAutoVersion(input: AutoVersionInput): AutoVersionDecision {
  const { project } = input;
  const idleMs = input.idleMs ?? AUTO_VERSION_IDLE_MS;
  const lastEditedMs = toMs(input.lastEditedAt);
  if (lastEditedMs === null) {
    return { create: false, reason: 'sem-edicao', idleForMs: 0 };
  }
  const nowMs = toMs(input.now) ?? Date.now();
  const idleForMs = Math.max(0, nowMs - lastEditedMs);
  const previous = latestVersion(project.versions);
  if (!hasProjectChangedSinceVersion(project, previous)) {
    return { create: false, reason: 'sem-alteracoes', idleForMs };
  }
  const summary = summarizeChanges(previous?.data, project);
  if (idleForMs < idleMs) {
    return { create: false, reason: 'aguardando-pausa', summary, idleForMs };
  }
  return { create: true, reason: 'pronta', summary, idleForMs };
}

/** Atalho booleano de `evaluateAutoVersion`. */
export function shouldCreateAutoVersion(input: AutoVersionInput): boolean {
  return evaluateAutoVersion(input).create;
}

/**
 * Em quantos ms a versão automática fica pronta (para agendar o
 * temporizador após cada edição); null se não há nada a guardar.
 */
export function nextAutoVersionDelayMs(input: AutoVersionInput): number | null {
  const decision = evaluateAutoVersion(input);
  if (decision.reason === 'pronta') return 0;
  if (decision.reason !== 'aguardando-pausa') return null;
  return Math.max(0, (input.idleMs ?? AUTO_VERSION_IDLE_MS) - decision.idleForMs);
}

export interface MaybeAutoVersionResult {
  /** Projeto com a versão automática (ou o mesmo, se não era hora). */
  project: Project;
  snapshot: VersionSnapshot | null;
  decision: AutoVersionDecision;
}

/**
 * Ponto de entrada para a interface: se a pausa e a alteração pedem,
 * devolve o projeto já com a versão automática no histórico (limite de
 * automáticas aplicado, manuais intactas); senão, o projeto como está.
 */
export function maybeCreateAutoVersion(
  input: AutoVersionInput & { maxAuto?: number },
): MaybeAutoVersionResult {
  const decision = evaluateAutoVersion(input);
  if (!decision.create) return { project: input.project, snapshot: null, decision };
  const snapshot = createVersionSnapshot(input.project, {
    kind: 'automatica',
    summary: decision.summary,
  });
  return {
    project: addVersionSnapshot(input.project, snapshot, input.maxAuto),
    snapshot,
    decision,
  };
}
