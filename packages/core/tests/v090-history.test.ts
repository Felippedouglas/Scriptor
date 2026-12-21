import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_ACCEPT, BACKUP_EXTENSION, LEGACY_BACKUP_EXTENSION, backupFileName,
  isBackupFileName, parseBackup, serializeBackup,
} from '../src/backup';
import {
  GoogleDriveClient, driveFileName, isLegacyDriveFileName, legacyDriveFileName,
  mergeDriveBackups, projectIdFromDriveFileName,
} from '../src/drive';
import {
  AUTO_VERSION_IDLE_MS, MAX_AUTO_VERSIONS, addVersionSnapshot,
  createVersionSnapshot, evaluateAutoVersion, hasProjectChangedSinceVersion,
  latestVersion, maybeCreateAutoVersion, nextAutoVersionDelayMs,
  pruneAutoVersions, shouldCreateAutoVersion, summarizeChanges, versionKind,
} from '../src/history';
import { createProject, type Project, type VersionSnapshot } from '../src/types';

function bookWithText(words: number): Project {
  const p = createProject('Meu Livro', 'Autora');
  p.nodes[0].title = 'Capítulo 1';
  p.nodes[1].title = 'Cena 3';
  p.nodes[1].content = `<p>${Array.from({ length: words }, () => 'palavra').join(' ')}</p>`;
  p.cards = [{
    id: 'ficha-1', type: 'personagem', title: 'Lian', body: 'Protagonista.',
    linkedSceneIds: [], updatedAt: p.updatedAt,
  }];
  return p;
}

describe('arquivo próprio .scriptor (0.9.0)', () => {
  it('backup exportado usa .scriptor e a importação aceita .json antigo', () => {
    expect(BACKUP_EXTENSION).toBe('.scriptor');
    expect(LEGACY_BACKUP_EXTENSION).toBe('.json');
    expect(backupFileName(bookWithText(3))).toBe('meu-livro-backup.scriptor');
    expect(backupFileName('Sem Título!')).toContain('.scriptor');
    expect(isBackupFileName('meu-livro-backup.scriptor')).toBe(true);
    expect(isBackupFileName('meu-livro-backup.json')).toBe(true);
    expect(isBackupFileName('meu-livro-backup.txt')).toBe(false);
    expect(BACKUP_ACCEPT).toContain('.scriptor');
    expect(BACKUP_ACCEPT).toContain('.json');
  });

  it('lê backup antigo (.json) e preserva histórico com tipo e resumo', () => {
    const p = bookWithText(10);
    const auto = createVersionSnapshot(p, {
      kind: 'automatica', summary: '+10 palavras em Cena 3',
      createdAt: '2026-12-21T10:00:00.000Z',
    });
    const manual = createVersionSnapshot(p, {
      label: 'Antes da revisão', createdAt: '2026-12-20T10:00:00.000Z',
    });
    p.versions = [auto, manual];

    // Mesmo conteúdo, nome antigo ou novo: a leitura é pelo conteúdo.
    const restored = parseBackup(serializeBackup(p));
    expect(restored.versions).toHaveLength(2);
    expect(restored.versions[0].kind).toBe('automatica');
    expect(restored.versions[0].summary).toBe('+10 palavras em Cena 3');
    expect(restored.versions[0].data.title).toBe('Meu Livro');
    expect(versionKind(restored.versions[1])).toBe('manual');
  });

  it('backup antigo sem kind/summary continua válido (versão = manual)', () => {
    const p = bookWithText(5);
    const { versions: _v, ...data } = structuredClone(p);
    p.versions = [{
      id: 'v-antiga', label: 'Versão antiga',
      createdAt: '2026-12-01T10:00:00.000Z', data,
    }];
    const raw = JSON.parse(serializeBackup(p)) as {
      project: { versions: Record<string, unknown>[] };
    };
    delete raw.project.versions[0].kind;
    delete raw.project.versions[0].summary;
    const restored = parseBackup(JSON.stringify(raw));
    expect(restored.versions[0].kind).toBeUndefined();
    expect(restored.versions[0].summary).toBeUndefined();
    expect(versionKind(restored.versions[0])).toBe('manual');
  });
});

describe('nome no Drive: .scriptor novo, .json antigo reconhecido', () => {
  it('gera o nome novo e reconhece os dois na leitura', () => {
    expect(driveFileName('abc123')).toBe('scriptor-abc123.scriptor');
    expect(legacyDriveFileName('abc123')).toBe('scriptor-abc123.json');
    expect(projectIdFromDriveFileName('scriptor-abc123.scriptor')).toBe('abc123');
    expect(projectIdFromDriveFileName('scriptor-abc123.json')).toBe('abc123');
    expect(projectIdFromDriveFileName('outro.scriptor')).toBeNull();
    expect(projectIdFromDriveFileName('scriptor-abc123.txt')).toBeNull();
    expect(isLegacyDriveFileName('scriptor-abc123.json')).toBe(true);
    expect(isLegacyDriveFileName('scriptor-abc123.scriptor')).toBe(false);
  });

  it('livro com arquivo antigo e novo aparece uma vez só na listagem', () => {
    const merged = mergeDriveBackups([[
      { fileId: 'novo', projectId: 'a', name: 'scriptor-a.scriptor', modifiedTime: '2026-12-21T10:00:00Z' },
      { fileId: 'antigo', projectId: 'a', name: 'scriptor-a.json', modifiedTime: '2026-12-20T10:00:00Z' },
      { fileId: 'so-antigo', projectId: 'b', name: 'scriptor-b.json', modifiedTime: '2026-12-20T10:00:00Z' },
    ]]);
    expect(merged.map((f) => f.fileId).sort()).toEqual(['novo', 'so-antigo']);
    // Empate de data: o .scriptor vence o .json.
    const tie = mergeDriveBackups([[
      { fileId: 'antigo', projectId: 'a', name: 'scriptor-a.json', modifiedTime: '2026-12-21T10:00:00Z' },
      { fileId: 'novo', projectId: 'a', name: 'scriptor-a.scriptor', modifiedTime: '2026-12-21T10:00:00Z' },
    ]]);
    expect(tie).toHaveLength(1);
    expect(tie[0].fileId).toBe('novo');
  });
});

describe('migração do arquivo antigo no envio ao Drive', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function connectedClient(fetchMock: ReturnType<typeof vi.fn>): GoogleDriveClient {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key.includes('token')
        ? JSON.stringify({ token: 'token-teste', expiresAt: Date.now() + 3_600_000 })
        : JSON.stringify({ name: 'Teste', email: 't@example.com', picture: null })),
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    vi.stubGlobal('fetch', fetchMock);
    return new GoogleDriveClient('client-id');
  }

  const jsonResponse = (data: unknown) => ({
    ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data),
  });

  it('atualiza e renomeia o .json existente, sem criar outro arquivo', async () => {
    const p = bookWithText(3);
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/files?q=')) return jsonResponse({ files: [{ id: 'pasta' }] });
      return jsonResponse({
        id: 'arquivo-antigo', name: driveFileName(p.id),
        modifiedTime: '2026-12-21T12:00:00Z',
      });
    });
    const client = connectedClient(fetchMock);
    const sent = await client.uploadBackup(p, 'arquivo-antigo');
    expect(sent.name).toBe(`scriptor-${p.id}.scriptor`);
    const upload = calls.find((c) => c.url.includes('uploadType=multipart'))!;
    expect(upload.init?.method).toBe('PATCH');
    expect(upload.url).toContain('/files/arquivo-antigo');
    expect(String(upload.init?.body)).toContain(`"name":"scriptor-${p.id}.scriptor"`);
  });

  it('sem fileId conhecido, encontra o .json antigo e migra em vez de duplicar', async () => {
    const p = bookWithText(3);
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (decodeURIComponent(url).includes("name = 'Scriptor'")) {
        return jsonResponse({ files: [{ id: 'pasta' }] });
      }
      if (url.includes('/files?q=')) {
        return jsonResponse({
          files: [{
            id: 'arquivo-antigo', name: legacyDriveFileName(p.id),
            modifiedTime: '2026-12-20T10:00:00Z',
          }],
        });
      }
      return jsonResponse({
        id: 'arquivo-antigo', name: driveFileName(p.id),
        modifiedTime: '2026-12-21T12:00:00Z',
      });
    });
    const client = connectedClient(fetchMock);
    const sent = await client.uploadBackup(p);
    expect(sent.fileId).toBe('arquivo-antigo');
    const uploads = calls.filter((c) => c.url.includes('uploadType=multipart'));
    expect(uploads).toHaveLength(1);
    expect(uploads[0].init?.method).toBe('PATCH');
  });
});

describe('decisão de versão automática', () => {
  const editedAt = Date.parse('2026-12-21T10:00:00.000Z');

  it('não cria enquanto a pessoa ainda está digitando', () => {
    const p = bookWithText(20);
    const decision = evaluateAutoVersion({
      project: p, lastEditedAt: editedAt, now: editedAt + 30_000,
    });
    expect(decision.create).toBe(false);
    expect(decision.reason).toBe('aguardando-pausa');
    expect(nextAutoVersionDelayMs({
      project: p, lastEditedAt: editedAt, now: editedAt + 30_000,
    })).toBe(AUTO_VERSION_IDLE_MS - 30_000);
  });

  it('cria após a pausa se houve alteração desde a última versão', () => {
    const p = bookWithText(20);
    p.versions = [createVersionSnapshot(
      { ...structuredClone(p), versions: [] } as Project,
      { kind: 'automatica', createdAt: '2026-12-21T09:00:00.000Z' },
    )];
    p.nodes[1].content = `<p>${'palavra '.repeat(140)}</p>`;
    expect(shouldCreateAutoVersion({
      project: p, lastEditedAt: editedAt, now: editedAt + AUTO_VERSION_IDLE_MS,
    })).toBe(true);
    const result = maybeCreateAutoVersion({
      project: p, lastEditedAt: editedAt, now: editedAt + AUTO_VERSION_IDLE_MS + 1,
    });
    expect(result.snapshot?.kind).toBe('automatica');
    expect(result.snapshot?.summary).toContain('+120 palavras em Cena 3');
    expect(result.project.versions[0].id).toBe(result.snapshot?.id);
    expect('versions' in (result.snapshot?.data ?? {})).toBe(false);
    // Projeto original não é alterado.
    expect(p.versions).toHaveLength(1);
  });

  it('não cria sem alteração, mesmo após pausa longa', () => {
    const p = bookWithText(20);
    p.versions = [createVersionSnapshot(p, {
      kind: 'manual', createdAt: '2026-12-21T09:30:00.000Z',
    })];
    // Só updatedAt/configuração mudaram: não é conteúdo.
    p.updatedAt = '2026-12-21T10:05:00.000Z';
    p.settings.fontSize = 20;
    const decision = evaluateAutoVersion({
      project: p, lastEditedAt: editedAt, now: editedAt + 3_600_000,
    });
    expect(decision.create).toBe(false);
    expect(decision.reason).toBe('sem-alteracoes');
    expect(hasProjectChangedSinceVersion(p, latestVersion(p.versions))).toBe(false);
    expect(nextAutoVersionDelayMs({
      project: p, lastEditedAt: editedAt, now: editedAt + 3_600_000,
    })).toBeNull();
  });

  it('não cria sem edição registrada na sessão', () => {
    const decision = evaluateAutoVersion({
      project: bookWithText(20), lastEditedAt: null, now: editedAt,
    });
    expect(decision.create).toBe(false);
    expect(decision.reason).toBe('sem-edicao');
  });
});

describe('resumo de mudanças', () => {
  it('resume palavras, ficha alterada e capítulo renomeado', () => {
    const before = bookWithText(10);
    const after = structuredClone(before);
    after.nodes[1].content = `<p>${'palavra '.repeat(130)}</p>`;
    after.nodes[0].title = 'A partida';
    after.cards[0].body = 'Protagonista, agora com passado revelado.';
    const summary = summarizeChanges(before, after);
    expect(summary).toContain('+120 palavras em Cena 3');
    expect(summary).toContain('1 ficha alterada');
    expect(summary).toContain('capítulo renomeado: "Capítulo 1" → "A partida"');
  });

  it('resume itens novos/removidos e texto que encolheu', () => {
    const before = bookWithText(50);
    const after = structuredClone(before);
    after.nodes[1].content = `<p>${'palavra '.repeat(20)}</p>`;
    after.nodes.push({
      id: 'cena-nova', parentId: after.nodes[0].id, type: 'scene',
      title: 'Cena 4', content: '<p></p>', status: 'rascunho', order: 1,
    });
    after.cards = [];
    after.events = [{
      id: 'ev-1', date: '2026-01-01', title: 'Queda', description: '',
    }];
    const summary = summarizeChanges(before, after);
    expect(summary).toContain('-30 palavras em Cena 3');
    expect(summary).toContain('1 cena nova');
    expect(summary).toContain('1 ficha removida');
    expect(summary).toContain('1 evento novo');
  });

  it('sem estado anterior é versão inicial; igual é sem alterações', () => {
    const p = bookWithText(5);
    expect(summarizeChanges(null, p)).toBe('Versão inicial do histórico');
    expect(summarizeChanges(p, structuredClone(p))).toBe('Sem alterações');
  });
});

describe('limite de versões automáticas', () => {
  function fakeVersion(id: string, kind: 'automatica' | 'manual', day: number): VersionSnapshot {
    const { versions: _v, ...data } = bookWithText(1);
    return {
      id, label: id, kind,
      createdAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
      data,
    };
  }

  it('mantém as últimas 30 automáticas e nunca apaga manuais', () => {
    const autos = Array.from({ length: 35 }, (_, i) =>
      fakeVersion(`auto-${i + 1}`, 'automatica', i + 1));
    const manuals = [
      fakeVersion('manual-antiga', 'manual', 1),
      fakeVersion('manual-nova', 'manual', 40),
    ];
    // Lista do mais novo para o mais antigo, como a interface guarda.
    const versions = [...autos].reverse().concat(manuals);
    const pruned = pruneAutoVersions(versions);
    expect(pruned.filter((v) => v.kind === 'automatica')).toHaveLength(MAX_AUTO_VERSIONS);
    expect(pruned.filter((v) => v.kind === 'manual')).toHaveLength(2);
    expect(pruned.some((v) => v.id === 'auto-35')).toBe(true);
    expect(pruned.some((v) => v.id === 'auto-6')).toBe(true);
    expect(pruned.some((v) => v.id === 'auto-5')).toBe(false);
    expect(pruned.some((v) => v.id === 'manual-antiga')).toBe(true);
  });

  it('adicionar automática além do limite poda as antigas, manuais ficam', () => {
    const p = bookWithText(1);
    p.versions = [
      fakeVersion('manual-1', 'manual', 1),
      ...Array.from({ length: MAX_AUTO_VERSIONS }, (_, i) =>
        fakeVersion(`auto-${i + 1}`, 'automatica', i + 2)),
    ];
    const snapshot = createVersionSnapshot(p, {
      kind: 'automatica', createdAt: '2026-03-01T00:00:00.000Z',
    });
    const next = addVersionSnapshot(p, snapshot);
    expect(next.versions.filter((v) => v.kind === 'automatica'))
      .toHaveLength(MAX_AUTO_VERSIONS);
    expect(next.versions[0].id).toBe(snapshot.id);
    expect(next.versions.some((v) => v.id === 'manual-1')).toBe(true);
    expect(next.versions.some((v) => v.id === 'auto-1')).toBe(false);
  });
});
