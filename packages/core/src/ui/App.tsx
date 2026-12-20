import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AppState, BookNode, Card, CardType, IndentSize, NodeType, Project, SceneStatus, TimelineEvent, TrashItem,
} from '../types';
import { BOOK_FONTS, createProject, nowIso, uid } from '../types';
import { LocalStorageAdapter, type StorageAdapter } from '../storage';
import { parseBackup, prepareImportedProject, serializeBackup } from '../backup';
import {
  countOccurrences, countWords, descendantsOf, exportMarkdown, exportTxt, formatDateTime,
  orderedNodes, projectWordCount, replaceInProject, slugify,
} from '../text';
import { ConfirmModal, Cover, Modal, Sheet, downloadFile, fileToCoverDataUrl } from './components';

type View = { kind: 'library' } | { kind: 'projectTrash' } | { kind: 'book'; id: string };
type Tab = 'estrutura' | 'editor' | 'fichas' | 'ferramentas';
type ToolView = 'indice' | 'livro' | 'tempo' | 'fichas' | 'buscar' | 'versoes' | 'exportar' | 'lixeira';

const CARD_LABELS: Record<CardType, { plural: string; singular: string; icon: string; desc: string }> = {
  personagem: { plural: 'Personagens', singular: 'Personagem', icon: '◉', desc: 'Quem vive a história' },
  local: { plural: 'Locais', singular: 'Local', icon: '⌖', desc: 'Onde a história acontece' },
  nota: { plural: 'Notas', singular: 'Nota', icon: '✎', desc: 'Ideias e referências' },
};
const STATUS_LABELS: Record<SceneStatus, string> = { rascunho: 'Rascunho', revisao: 'Em revisão', final: 'Final' };
const INDENT_LABELS: Record<IndentSize, string> = { nenhum: 'Sem recuo', pequeno: 'Pequeno', medio: 'Médio', grande: 'Grande' };

export function App({ storage }: { storage?: StorageAdapter }) {
  const adapter = useMemo(() => storage ?? new LocalStorageAdapter(), [storage]);
  const [state, setState] = useState<AppState>(() => adapter.load());
  const [view, setView] = useState<View>({ kind: 'library' });
  const [tab, setTab] = useState<Tab>('editor');
  const [toolView, setToolView] = useState<ToolView>('indice');
  const [cardFilter, setCardFilter] = useState<CardType | null>(null);
  const [sceneByProject, setSceneByProject] = useState<Record<string, string>>({});
  const [overlay, setOverlay] = useState<ReactNode>(null);
  const [toast, setToast] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      adapter.save(state);
      setSavedAt(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }, 350);
  }, [state, adapter]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  };
  const closeOverlay = () => setOverlay(null);

  const updateProject = (id: string, fn: (p: Project) => Project) =>
    setState((s) => ({
      ...s,
      projects: s.projects.map((p) =>
        p.id === id ? { ...fn(structuredClone(p)), updatedAt: nowIso() } : p,
      ),
    }));

  const project = view.kind === 'book' ? state.projects.find((p) => p.id === view.id) : undefined;

  const openBook = (id: string) => {
    setView({ kind: 'book', id });
    setTab('editor');
    setToolView('indice');
    setCardFilter(null);
  };

  const importBackupFile = async (file: File) => {
    try {
      const parsed = parseBackup(await file.text());
      const prepared = prepareImportedProject(parsed, new Set(state.projects.map((p) => p.id)));
      setState((s) => ({ ...s, projects: [prepared, ...s.projects] }));
      showToast(`Livro importado: ${prepared.title}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Arquivo inválido.');
    }
  };

  const pickFile = (accept: string, onFile: (f: File) => void) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) onFile(f);
    };
    input.click();
  };

  /* ---------------- Biblioteca ---------------- */

  const newBookModal = () => {
    let title = '';
    let author = '';
    setOverlay(
      <Modal title="Novo livro" onClose={closeOverlay}>
        <label htmlFor="nb-title">Nome do livro</label>
        <input id="nb-title" autoFocus onChange={(e) => (title = e.target.value)} placeholder="Sem título" />
        <label htmlFor="nb-author">Autor</label>
        <input id="nb-author" onChange={(e) => (author = e.target.value)} />
        <div className="modal-actions">
          <button className="btn" onClick={closeOverlay}>Cancelar</button>
          <button
            className="btn primary"
            onClick={() => {
              const p = createProject(title, author);
              setState((s) => ({ ...s, projects: [p, ...s.projects] }));
              closeOverlay();
              openBook(p.id);
            }}
          >
            Criar livro
          </button>
        </div>
      </Modal>,
    );
  };

  const bookMenu = (p: Project) =>
    setOverlay(
      <Sheet
        title={p.title}
        onClose={closeOverlay}
        items={[
          { label: 'Abrir livro', icon: '▸', onClick: () => openBook(p.id) },
          {
            label: 'Duplicar livro', icon: '⧉',
            onClick: () => {
              const copy = structuredClone(p);
              copy.id = uid();
              copy.title = `${p.title} (cópia)`;
              copy.createdAt = nowIso();
              copy.updatedAt = nowIso();
              copy.deletedAt = null;
              setState((s) => ({ ...s, projects: [copy, ...s.projects] }));
              showToast('Livro duplicado.');
            },
          },
          {
            label: 'Mover para a lixeira', icon: '🗑', danger: true,
            onClick: () =>
              setOverlay(
                <ConfirmModal
                  title="Mover para a lixeira"
                  message={`"${p.title}" sai da biblioteca e pode ser restaurado na lixeira.`}
                  confirmLabel="Mover"
                  danger
                  onClose={closeOverlay}
                  onConfirm={() => {
                    updateProject(p.id, (x) => ({ ...x, deletedAt: nowIso() }));
                    showToast('Livro movido para a lixeira.');
                  }}
                />,
              ),
          },
        ]}
      />,
    );

  const libraryMenu = () =>
    setOverlay(
      <Sheet
        title="Opções"
        onClose={closeOverlay}
        items={[
          { label: 'Importar backup', icon: '⇩', onClick: () => pickFile('.json,application/json', importBackupFile) },
          { label: 'Lixeira', icon: '🗑', onClick: () => setView({ kind: 'projectTrash' }) },
          {
            label: state.theme === 'dark' ? 'Tema claro' : 'Tema escuro', icon: '◐',
            onClick: () => setState((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' })),
          },
        ]}
      />,
    );

  const renderLibrary = () => {
    const books = state.projects.filter((p) => !p.deletedAt);
    return (
      <div className="page">
        <div className="eyebrow">SCRIPTOR</div>
        <h1 style={{ fontSize: 40, marginTop: 6 }}>Biblioteca</h1>
        <p className="muted" style={{ maxWidth: 640 }}>
          Aplicativo para escrever livros, com estrutura, editor, fichas, linha do tempo,
          backup automático e exportação.
        </p>
        <div className="library-head">
          <button className="btn primary" onClick={newBookModal}>+ Novo livro</button>
          <button className="icon-btn" aria-label="Opções da biblioteca" title="Opções" onClick={libraryMenu}>⋯</button>
        </div>
        {books.length === 0 ? (
          <div className="empty">Nenhum livro na biblioteca.</div>
        ) : (
          <div className="book-grid">
            {books.map((p) => (
              <div key={p.id} className="book-card" role="button" tabIndex={0}
                aria-label={`Abrir ${p.title}`}
                onClick={() => openBook(p.id)}
                onKeyDown={(e) => e.key === 'Enter' && openBook(p.id)}>
                <Cover project={p} />
                <div className="book-meta">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="book-name" title={p.title}>{p.title}</div>
                    <div className="book-date">Editado {formatDateTime(p.updatedAt)}</div>
                  </div>
                  <button className="mini-btn" aria-label={`Opções de ${p.title}`} title="Opções"
                    onClick={(e) => { e.stopPropagation(); bookMenu(p); }}>⋯</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  /* ---------------- Lixeira de projetos ---------------- */

  const renderProjectTrash = () => {
    const trashed = state.projects.filter((p) => p.deletedAt);
    return (
      <div className="page">
        <div className="back-row">
          <button className="icon-btn" aria-label="Voltar à biblioteca" onClick={() => setView({ kind: 'library' })}>←</button>
          <div style={{ flex: 1 }} />
          <button className="btn danger" disabled={trashed.length === 0}
            onClick={() =>
              setOverlay(
                <ConfirmModal title="Limpar lixeira"
                  message="Todos os projetos da lixeira serão excluídos definitivamente. Esta ação não pode ser desfeita."
                  confirmLabel="Excluir tudo" danger onClose={closeOverlay}
                  onConfirm={() => setState((s) => ({ ...s, projects: s.projects.filter((p) => !p.deletedAt) }))} />,
              )
            }>
            🗑 Limpar lixeira
          </button>
        </div>
        <h1 style={{ fontSize: 34 }}>🗑 Lixeira</h1>
        <p className="muted">{trashed.length} {trashed.length === 1 ? 'projeto excluído' : 'projetos excluídos'} · restauração disponível até a exclusão definitiva.</p>
        {trashed.length === 0 ? (
          <div className="empty">Lixeira vazia.</div>
        ) : (
          trashed.map((p) => (
            <div key={p.id} className="list-row">
              {p.coverDataUrl
                ? <img className="trash-cover" src={p.coverDataUrl} alt="" />
                : <div className="trash-cover" style={{ background: 'linear-gradient(160deg,#232a33,#0e1116)', border: '1px solid var(--border)' }} />}
              <div className="row-main">
                <div className="row-title" title={p.title}>{p.title}</div>
                <div className="row-desc">Excluído {formatDateTime(p.deletedAt!)}</div>
              </div>
              <button className="mini-btn" aria-label={`Opções de ${p.title}`} title="Opções"
                onClick={() =>
                  setOverlay(
                    <Sheet title={p.title} onClose={closeOverlay} items={[
                      { label: 'Restaurar livro', icon: '↩', onClick: () => { updateProject(p.id, (x) => ({ ...x, deletedAt: null })); showToast('Livro restaurado.'); } },
                      {
                        label: 'Excluir definitivamente', icon: '🗑', danger: true,
                        onClick: () =>
                          setOverlay(
                            <ConfirmModal title="Excluir definitivamente"
                              message={`"${p.title}" será excluído para sempre. Esta ação não pode ser desfeita.`}
                              confirmLabel="Excluir definitivamente" danger onClose={closeOverlay}
                              onConfirm={() => setState((s) => ({ ...s, projects: s.projects.filter((x) => x.id !== p.id) }))} />,
                          ),
                      },
                    ]} />,
                  )
                }>⋯</button>
            </div>
          ))
        )}
      </div>
    );
  };

  if (view.kind === 'library') return <>{renderLibrary()}{overlay}{toast && <div className="toast">{toast}</div>}</>;
  if (view.kind === 'projectTrash') return <>{renderProjectTrash()}{overlay}{toast && <div className="toast">{toast}</div>}</>;
  if (!project) {
    return (
      <div className="page">
        <div className="empty">Livro não encontrado.</div>
        <p><button className="btn" onClick={() => setView({ kind: 'library' })}>Voltar à biblioteca</button></p>
      </div>
    );
  }

  return (
    <Workspace
      key={project.id}
      project={project}
      tab={tab}
      setTab={setTab}
      toolView={toolView}
      setToolView={setToolView}
      cardFilter={cardFilter}
      setCardFilter={setCardFilter}
      sceneId={sceneByProject[project.id]}
      setSceneId={(id) => setSceneByProject((m) => ({ ...m, [project.id]: id }))}
      savedAt={savedAt}
      focusMode={focusMode}
      setFocusMode={setFocusMode}
      update={(fn) => updateProject(project.id, fn)}
      setOverlay={setOverlay}
      closeOverlay={closeOverlay}
      showToast={showToast}
      pickFile={pickFile}
      importBackupFile={importBackupFile}
      theme={state.theme}
      toggleTheme={() => setState((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
      back={() => setView({ kind: 'library' })}
      overlay={overlay}
      toast={toast}
    />
  );
}

interface WorkspaceProps {
  project: Project;
  tab: Tab; setTab: (t: Tab) => void;
  toolView: ToolView; setToolView: (t: ToolView) => void;
  cardFilter: CardType | null; setCardFilter: (c: CardType | null) => void;
  sceneId?: string; setSceneId: (id: string) => void;
  savedAt: string;
  focusMode: boolean; setFocusMode: (f: boolean) => void;
  update: (fn: (p: Project) => Project) => void;
  setOverlay: (n: ReactNode) => void; closeOverlay: () => void;
  showToast: (m: string) => void;
  pickFile: (accept: string, onFile: (f: File) => void) => void;
  importBackupFile: (f: File) => void;
  theme: string; toggleTheme: () => void;
  back: () => void;
  overlay: ReactNode; toast: string;
}

function Workspace(props: WorkspaceProps) {
  const { project: p, update, setOverlay, closeOverlay, showToast } = props;
  const scenes = p.nodes.filter((n) => n.type === 'scene');
  const scene = scenes.find((n) => n.id === props.sceneId) ?? scenes[0];
  const editorRef = useRef<HTMLDivElement>(null);
  const [cardQuery, setCardQuery] = useState('');

  useEffect(() => {
    if (editorRef.current && scene) editorRef.current.innerHTML = scene.content || '<p></p>';
    // Só recarrega ao trocar de cena; digitar não reinicia o cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);

  const saveEditor = () => {
    if (!scene || !editorRef.current) return;
    const html = editorRef.current.innerHTML;
    update((proj) => ({
      ...proj,
      nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, content: html } : n)),
    }));
  };

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    saveEditor();
  };

  const align = (value: 'left' | 'center' | 'right') => {
    const sel = window.getSelection();
    const root = editorRef.current;
    if (!sel || !root) return;
    const blocks = new Set<HTMLElement>();
    const collect = (node: Node | null) => {
      let el = node instanceof HTMLElement ? node : node?.parentElement;
      while (el && el !== root && !['P', 'BLOCKQUOTE', 'H1', 'H2', 'H3'].includes(el.tagName)) el = el.parentElement;
      if (el && el !== root) blocks.add(el);
    };
    collect(sel.anchorNode);
    collect(sel.focusNode);
    if (blocks.size === 0) {
      const first = root.querySelector('p');
      if (first) blocks.add(first as HTMLElement);
    }
    blocks.forEach((b) => (b.style.textAlign = value));
    saveEditor();
  };

  const promptModal = (title: string, label: string, initial: string, onSave: (v: string) => void) => {
    let value = initial;
    setOverlay(
      <Modal title={title} onClose={closeOverlay}>
        <label>{label}</label>
        <input autoFocus defaultValue={initial} onChange={(e) => (value = e.target.value)} />
        <div className="modal-actions">
          <button className="btn" onClick={closeOverlay}>Cancelar</button>
          <button className="btn primary" onClick={() => { closeOverlay(); onSave(value.trim()); }}>Salvar</button>
        </div>
      </Modal>,
    );
  };

  /* ---------- Estrutura ---------- */

  const addNode = (type: NodeType, parentId: string | null) => {
    const labels = { part: 'Nova parte', chapter: 'Novo capítulo', scene: 'Nova cena' };
    promptModal(labels[type], 'Nome', '', (title) => {
      const siblings = p.nodes.filter((n) => n.parentId === parentId);
      const node: BookNode = {
        id: uid(), parentId, type,
        title: title || labels[type].replace('Nova ', '').replace('Novo ', ''),
        content: type === 'scene' ? '<p></p>' : '', status: 'rascunho',
        order: siblings.length ? Math.max(...siblings.map((s) => s.order)) + 1 : 0,
      };
      update((proj) => ({ ...proj, nodes: [...proj.nodes, node] }));
      if (type === 'scene') { props.setSceneId(node.id); props.setTab('editor'); }
    });
  };

  const moveNode = (node: BookNode, dir: -1 | 1) => {
    update((proj) => {
      const siblings = proj.nodes.filter((n) => n.parentId === node.parentId).sort((a, b) => a.order - b.order);
      const idx = siblings.findIndex((n) => n.id === node.id);
      const other = siblings[idx + dir];
      if (!other) return proj;
      const orderOf = new Map(siblings.map((n, i) => [n.id, i]));
      orderOf.set(node.id, idx + dir);
      orderOf.set(other.id, idx);
      return { ...proj, nodes: proj.nodes.map((n) => (orderOf.has(n.id) ? { ...n, order: orderOf.get(n.id)! } : n)) };
    });
  };

  const deleteNode = (node: BookNode) => {
    const removed = [node, ...descendantsOf(p.nodes, node.id)];
    const removedIds = new Set(removed.map((n) => n.id));
    update((proj) => ({
      ...proj,
      nodes: proj.nodes.filter((n) => !removedIds.has(n.id)),
      trash: [{ id: uid(), kind: 'estrutura', label: node.title, deletedAt: nowIso(), payload: removed }, ...proj.trash],
    }));
    showToast('Item movido para a lixeira.');
  };

  const nodeMenu = (node: BookNode) =>
    setOverlay(
      <Sheet title={node.title} onClose={closeOverlay} items={[
        ...(node.type !== 'scene'
          ? [{ label: 'Nova cena aqui', icon: '+', onClick: () => addNode('scene', node.id) }]
          : []),
        ...(node.type === 'part'
          ? [{ label: 'Novo capítulo aqui', icon: '+', onClick: () => addNode('chapter', node.id) }]
          : []),
        {
          label: 'Renomear', icon: '✎',
          onClick: () => promptModal('Renomear', 'Nome', node.title, (title) => {
            if (title) update((proj) => ({ ...proj, nodes: proj.nodes.map((n) => (n.id === node.id ? { ...n, title } : n)) }));
          }),
        },
        { label: 'Mover para cima', icon: '↑', onClick: () => moveNode(node, -1) },
        { label: 'Mover para baixo', icon: '↓', onClick: () => moveNode(node, 1) },
        { label: 'Mover para a lixeira', icon: '🗑', danger: true, onClick: () => deleteNode(node) },
      ]} />,
    );

  const depthOf = (node: BookNode): number => {
    let depth = 0;
    let current: BookNode | undefined = node;
    while (current?.parentId) {
      depth++;
      current = p.nodes.find((n) => n.id === current!.parentId);
    }
    return depth;
  };

  const renderStructure = () => (
    <div>
      <div className="panel-head">
        <h2 style={{ fontSize: 19 }}>Estrutura</h2>
        <button className="icon-btn" aria-label="Adicionar à estrutura" title="Adicionar"
          onClick={() =>
            setOverlay(
              <Sheet title="Adicionar" onClose={closeOverlay} items={[
                { label: 'Nova parte', icon: '+', onClick: () => addNode('part', null) },
                { label: 'Novo capítulo', icon: '+', onClick: () => addNode('chapter', null) },
                { label: 'Nova cena', icon: '+', onClick: () => addNode('scene', null) },
              ]} />,
            )
          }>+</button>
      </div>
      {orderedNodes(p.nodes).map((node) => (
        <div key={node.id} className={`tree-row ${node.type}${scene?.id === node.id ? ' selected' : ''}`}
          style={{ paddingLeft: 8 + depthOf(node) * 18 }}>
          <button className="row-title" style={{ background: 'none', border: 'none', color: 'inherit', textAlign: 'left', padding: 0, font: 'inherit' }}
            onClick={() => {
              if (node.type === 'scene') { props.setSceneId(node.id); props.setTab('editor'); }
            }}>
            {node.title}
          </button>
          {node.type === 'scene' && <span className={`status-dot ${node.status}`} title={STATUS_LABELS[node.status]} />}
          <span className="row-actions">
            <button className="mini-btn" aria-label={`Opções de ${node.title}`} onClick={() => nodeMenu(node)}>⋯</button>
          </span>
        </div>
      ))}
      {p.nodes.length === 0 && <div className="empty">Estrutura vazia.</div>}
      <p className="muted small" style={{ marginTop: 16 }}>{projectWordCount(p)} palavras no livro</p>
    </div>
  );

  /* ---------- Editor ---------- */

  const editorOptions = () => {
    if (!scene) return;
    setOverlay(
      <Sheet title="Opções" onClose={closeOverlay}>
        <div className="sheet-section">Formatação</div>
        <button className="sheet-item" onClick={() => { closeOverlay(); exec('formatBlock', 'blockquote'); }}><span>❝</span>Citação</button>
        <button className="sheet-item" onClick={() => { closeOverlay(); exec('insertHTML', '<hr><p></p>'); }}><span>―</span>Separador</button>
        <div className="sheet-section">Texto</div>
        <label>Fonte do livro</label>
        <select value={p.settings.font} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, font: e.target.value } }))}>
          {BOOK_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <label>Tamanho da fonte</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn" aria-label="Diminuir fonte" onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, fontSize: Math.max(14, proj.settings.fontSize - 1) } }))}>A−</button>
          <span>{p.settings.fontSize}</span>
          <button className="btn" aria-label="Aumentar fonte" onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, fontSize: Math.min(26, proj.settings.fontSize + 1) } }))}>A+</button>
        </div>
        <label>Recuo de parágrafo</label>
        <select value={p.settings.indent} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, indent: e.target.value as IndentSize } }))}>
          {(Object.keys(INDENT_LABELS) as IndentSize[]).map((k) => <option key={k} value={k}>{INDENT_LABELS[k]}</option>)}
        </select>
        <div className="sheet-section">Cena</div>
        <label>Status da cena</label>
        <select value={scene.status} onChange={(e) => update((proj) => ({ ...proj, nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, status: e.target.value as SceneStatus } : n)) }))}>
          {(Object.keys(STATUS_LABELS) as SceneStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
        </select>
        <div className="sheet-sep" />
        <button className="sheet-item" onClick={() => { closeOverlay(); props.setFocusMode(true); }}><span>◎</span>Modo foco</button>
        <button className="sheet-item" onClick={props.toggleTheme}><span>◐</span>{props.theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</button>
      </Sheet>,
    );
  };

  const renderEditor = () => (
    <>
      <div className="format-strip" role="toolbar" aria-label="Formatação">
        <button className="fmt-btn" aria-label="Negrito" title="Negrito" onClick={() => exec('bold')}><strong>B</strong></button>
        <button className="fmt-btn" aria-label="Itálico" title="Itálico" onClick={() => exec('italic')}><em>I</em></button>
        <span className="sep" />
        <button className="fmt-btn" aria-label="Alinhar à esquerda" title="Alinhar à esquerda" onClick={() => align('left')}>☰</button>
        <button className="fmt-btn" aria-label="Centralizar" title="Centralizar" onClick={() => align('center')}>≡</button>
        <button className="fmt-btn" aria-label="Alinhar à direita" title="Alinhar à direita" onClick={() => align('right')}>☷</button>
        <span style={{ flex: 1 }} />
        <span className="muted small">{scene ? `${countWords(scene.content)} palavras` : ''}</span>
        <button className="fmt-btn" aria-label="Opções do editor" title="Opções" onClick={editorOptions}>⋯</button>
      </div>
      <div className="editor-scroll">
        {scene ? (
          <>
            <div className="scene-head">
              <div className="scene-title">{scene.title}</div>
              <div style={{ textAlign: 'center' }}><span className="scene-chip">{STATUS_LABELS[scene.status]}</span></div>
            </div>
            <div
              ref={editorRef}
              className="editor"
              data-indent={p.settings.indent}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label={`Texto da cena ${scene.title}`}
              style={{ fontFamily: p.settings.font, fontSize: p.settings.fontSize }}
              onInput={saveEditor}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); align('left'); }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') { e.preventDefault(); align('center'); }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') { e.preventDefault(); align('right'); }
              }}
            />
          </>
        ) : (
          <div className="content-page"><div className="empty">Nenhuma cena selecionada. Crie uma cena na Estrutura.</div></div>
        )}
      </div>
    </>
  );

  /* ---------- Fichas ---------- */

  const cardForm = (existing?: Card, presetType?: CardType) => {
    let title = existing?.title ?? '';
    let body = existing?.body ?? '';
    let type: CardType = existing?.type ?? presetType ?? 'personagem';
    const linked = new Set(existing?.linkedSceneIds ?? []);
    setOverlay(
      <Modal title={existing ? 'Editar ficha' : 'Nova ficha'} onClose={closeOverlay}>
        <label>Tipo</label>
        <select defaultValue={type} onChange={(e) => (type = e.target.value as CardType)}>
          {(Object.keys(CARD_LABELS) as CardType[]).map((k) => <option key={k} value={k}>{CARD_LABELS[k].singular}</option>)}
        </select>
        <label>Nome</label>
        <input autoFocus defaultValue={title} onChange={(e) => (title = e.target.value)} />
        <label>Descrição</label>
        <textarea rows={6} defaultValue={body} onChange={(e) => (body = e.target.value)} />
        {scenes.length > 0 && (
          <>
            <label>Cenas ligadas</label>
            {scenes.map((s) => (
              <label key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '6px 0', color: 'var(--text)', fontSize: 14 }}>
                <input type="checkbox" style={{ width: 'auto' }} defaultChecked={linked.has(s.id)}
                  onChange={(e) => (e.target.checked ? linked.add(s.id) : linked.delete(s.id))} />
                {s.title}
              </label>
            ))}
          </>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={closeOverlay}>Cancelar</button>
          <button className="btn primary" onClick={() => {
            closeOverlay();
            update((proj) => {
              const card: Card = {
                id: existing?.id ?? uid(), type, title: title.trim() || 'Sem nome',
                body, linkedSceneIds: [...linked], updatedAt: nowIso(),
              };
              return { ...proj, cards: existing ? proj.cards.map((c) => (c.id === card.id ? card : c)) : [card, ...proj.cards] };
            });
          }}>Salvar ficha</button>
        </div>
      </Modal>,
    );
  };

  const deleteCard = (card: Card) =>
    update((proj) => ({
      ...proj,
      cards: proj.cards.filter((c) => c.id !== card.id),
      trash: [{ id: uid(), kind: 'ficha', label: card.title, deletedAt: nowIso(), payload: card }, ...proj.trash],
    }));

  const renderCards = () => {
    const q = cardQuery.trim().toLowerCase();
    const visible = p.cards.filter(
      (c) => (!props.cardFilter || c.type === props.cardFilter) &&
        (!q || c.title.toLowerCase().includes(q) || c.body.toLowerCase().includes(q)),
    );
    return (
      <div className="content-page">
        <div className="panel-head">
          <h2 style={{ fontSize: 24 }}>Fichas</h2>
          <button className="btn primary" onClick={() => cardForm(undefined, props.cardFilter ?? undefined)}>+ Nova ficha</button>
        </div>
        <div className="search-row">
          <input type="search" placeholder="Buscar fichas" aria-label="Buscar fichas" value={cardQuery} onChange={(e) => setCardQuery(e.target.value)} />
        </div>
        {!q && (
          <div className="index-grid" style={{ marginBottom: 18 }}>
            {(Object.keys(CARD_LABELS) as CardType[]).map((k) => (
              <button key={k} className="index-card"
                onClick={() => props.setCardFilter(props.cardFilter === k ? null : k)}
                aria-pressed={props.cardFilter === k}>
                <span className="index-icon" aria-hidden="true">{CARD_LABELS[k].icon}</span>
                <span>
                  <span className="card-title">{CARD_LABELS[k].plural}</span>
                  <span className="card-desc" style={{ display: 'block' }}>{CARD_LABELS[k].desc}</span>
                </span>
                <span className="count-badge">{p.cards.filter((c) => c.type === k).length}</span>
              </button>
            ))}
          </div>
        )}
        {visible.length === 0 ? (
          <div className="empty">{q ? 'Nenhuma ficha encontrada.' : 'Nenhuma ficha neste grupo.'}</div>
        ) : (
          visible.map((card) => (
            <div key={card.id} className="list-row">
              <span className="index-icon" aria-hidden="true">{CARD_LABELS[card.type].icon}</span>
              <button className="row-main" style={{ background: 'none', border: 'none', color: 'inherit', textAlign: 'left', padding: 0, font: 'inherit' }}
                onClick={() => cardForm(card)}>
                <span className="row-title" style={{ display: 'block' }}>{card.title}</span>
                <span className="row-desc" style={{ display: 'block' }}>
                  {card.body || CARD_LABELS[card.type].singular}
                  {card.linkedSceneIds.length > 0 && ` · ${card.linkedSceneIds.length} cena(s) ligada(s)`}
                </span>
              </button>
              <button className="mini-btn" aria-label={`Opções de ${card.title}`}
                onClick={() =>
                  setOverlay(
                    <Sheet title={card.title} onClose={closeOverlay} items={[
                      { label: 'Editar ficha', icon: '✎', onClick: () => cardForm(card) },
                      { label: 'Mover para a lixeira', icon: '🗑', danger: true, onClick: () => { deleteCard(card); showToast('Ficha movida para a lixeira.'); } },
                    ]} />,
                  )
                }>⋯</button>
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div className={`workspace${props.focusMode ? ' focus-mode' : ''}`} data-tab={props.tab}>
      <header className="topbar">
        <button className="icon-btn" aria-label="Voltar à biblioteca" title="Biblioteca" onClick={props.back}>←</button>
        {p.coverDataUrl
          ? <img className="mini-cover" src={p.coverDataUrl} alt="" />
          : <div className="mini-cover-gen" aria-hidden="true"><span /></div>}
        <div className="topbar-title">
          <div className="name" title={p.title}>{p.title}</div>
          <div className="status">{props.savedAt ? `Salvo às ${props.savedAt}` : 'Salvamento automático ativo'}</div>
        </div>
        <button className="icon-btn" aria-label="Alternar tema" title="Tema" onClick={props.toggleTheme}>◐</button>
      </header>
      <div className="workspace-body" data-tab={props.tab}>
        <aside className="side-panel">
          {props.tab === 'estrutura' || props.tab === 'editor' ? renderStructure() : null}
          {props.tab === 'fichas' && <CardsPanel {...props} renderCards={renderCards} />}
          {props.tab === 'ferramentas' && <ToolsPanel {...props} renderCards={renderCards} scene={scene} />}
        </aside>
        <main className="main-panel">
          {props.tab === 'fichas' ? renderCards()
            : props.tab === 'ferramentas' ? <ToolsPanel {...props} renderCards={renderCards} scene={scene} />
            : renderEditor()}
        </main>
      </div>
      {props.focusMode && (
        <button className="btn focus-exit" onClick={() => props.setFocusMode(false)}>Sair do foco</button>
      )}
      <nav className="bottom-nav" aria-label="Navegação do livro">
        {([
          ['estrutura', '☰', 'Estrutura'],
          ['editor', '✎', 'Editor'],
          ['fichas', '◉', 'Fichas'],
          ['ferramentas', '⚙', 'Ferramentas'],
        ] as [Tab, string, string][]).map(([key, icon, label]) => (
          <button key={key} className={props.tab === key ? 'active' : ''} onClick={() => props.setTab(key)}>
            <span className="nav-icon" aria-hidden="true">{icon}</span>{label}
          </button>
        ))}
      </nav>
      {props.overlay}
      {props.toast && <div className="toast">{props.toast}</div>}
    </div>
  );
}

function CardsPanel(props: WorkspaceProps & { renderCards: () => ReactNode }) {
  // No PC, Fichas ocupa o painel principal; o lateral mostra o resumo.
  const p = props.project;
  return (
    <div>
      <div className="panel-head"><h2 style={{ fontSize: 19 }}>Fichas</h2></div>
      {(Object.keys(CARD_LABELS) as CardType[]).map((k) => (
        <button key={k} className="tree-row" onClick={() => props.setCardFilter(props.cardFilter === k ? null : k)}>
          <span aria-hidden="true">{CARD_LABELS[k].icon}</span>
          <span className="row-title">{CARD_LABELS[k].plural}</span>
          <span className="muted small">{p.cards.filter((c) => c.type === k).length}</span>
        </button>
      ))}
    </div>
  );
}

function ToolsPanel(props: WorkspaceProps & { renderCards: () => ReactNode; scene?: BookNode }) {
  const { project: p, update, setOverlay, closeOverlay, showToast } = props;
  const [eventQuery, setEventQuery] = useState('');
  const [search, setSearch] = useState('');
  const [replacement, setReplacement] = useState('');

  const back = (title: string) => (
    <div className="back-row">
      <button className="icon-btn" aria-label="Voltar a Ferramentas" onClick={() => props.setToolView('indice')}>←</button>
      <h2 style={{ fontSize: 22 }}>{title}</h2>
    </div>
  );

  if (props.toolView === 'fichas') return <>{props.renderCards()}</>;

  if (props.toolView === 'livro') {
    return (
      <div className="content-page">
        {back('Livro')}
        <div style={{ maxWidth: 220, marginBottom: 8 }}><Cover project={p} /></div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() =>
            props.pickFile('image/*', async (f) => {
              try {
                const dataUrl = await fileToCoverDataUrl(f);
                update((proj) => ({ ...proj, coverDataUrl: dataUrl }));
                showToast('Capa atualizada.');
              } catch { showToast('Imagem inválida.'); }
            })
          }>{p.coverDataUrl ? 'Trocar capa' : 'Enviar capa'}</button>
          {p.coverDataUrl && (
            <button className="btn danger" onClick={() => update((proj) => ({ ...proj, coverDataUrl: null }))}>Remover capa</button>
          )}
        </div>
        <label>Nome do livro</label>
        <input value={p.title} onChange={(e) => update((proj) => ({ ...proj, title: e.target.value }))} />
        <label>Subtítulo</label>
        <input value={p.subtitle} onChange={(e) => update((proj) => ({ ...proj, subtitle: e.target.value }))} />
        <label>Autor</label>
        <input value={p.author} onChange={(e) => update((proj) => ({ ...proj, author: e.target.value }))} />
        <label>Fonte do livro</label>
        <select value={p.settings.font} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, font: e.target.value } }))}>
          {BOOK_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <label>Recuo de parágrafo</label>
        <select value={p.settings.indent} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, indent: e.target.value as IndentSize } }))}>
          {(Object.keys(INDENT_LABELS) as IndentSize[]).map((k) => <option key={k} value={k}>{INDENT_LABELS[k]}</option>)}
        </select>
        <p className="muted small">{projectWordCount(p)} palavras · {p.nodes.filter((n) => n.type === 'chapter').length} capítulo(s) · {p.nodes.filter((n) => n.type === 'scene').length} cena(s)</p>
      </div>
    );
  }

  if (props.toolView === 'tempo') {
    const q = eventQuery.trim().toLowerCase();
    const events = [...p.events]
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((e) => !q || `${e.date} ${e.title} ${e.description}`.toLowerCase().includes(q));
    const eventForm = (existing?: TimelineEvent) => {
      let date = existing?.date ?? '';
      let title = existing?.title ?? '';
      let description = existing?.description ?? '';
      setOverlay(
        <Modal title={existing ? 'Editar evento' : 'Novo evento'} onClose={closeOverlay}>
          <label>Data</label>
          <input autoFocus defaultValue={date} placeholder="Ex.: 2045 ou 14/01/2100" onChange={(e) => (date = e.target.value)} />
          <label>Título</label>
          <input defaultValue={title} onChange={(e) => (title = e.target.value)} />
          <label>Descrição</label>
          <textarea rows={4} defaultValue={description} onChange={(e) => (description = e.target.value)} />
          <div className="modal-actions">
            <button className="btn" onClick={closeOverlay}>Cancelar</button>
            <button className="btn primary" onClick={() => {
              closeOverlay();
              update((proj) => {
                const ev: TimelineEvent = { id: existing?.id ?? uid(), date: date.trim(), title: title.trim() || 'Sem título', description };
                return { ...proj, events: existing ? proj.events.map((e) => (e.id === ev.id ? ev : e)) : [...proj.events, ev] };
              });
            }}>Salvar evento</button>
          </div>
        </Modal>,
      );
    };
    return (
      <div className="content-page">
        {back('Tempo')}
        <div className="search-row">
          <input type="search" placeholder="Buscar por data, pessoa ou lugar" aria-label="Buscar eventos"
            value={eventQuery} onChange={(e) => setEventQuery(e.target.value)} />
          <button className="btn primary" onClick={() => eventForm()}>+ Evento</button>
        </div>
        <p className="muted small">{p.events.length} evento(s) na linha do tempo</p>
        {events.length === 0 ? <div className="empty">{q ? 'Nenhum evento encontrado.' : 'Nenhum evento registrado.'}</div>
          : events.map((ev) => (
            <div key={ev.id} className="list-row">
              <div className="row-main">
                <div className="row-title">{ev.date ? `${ev.date} — ` : ''}{ev.title}</div>
                {ev.description && <div className="row-desc">{ev.description}</div>}
              </div>
              <button className="mini-btn" aria-label={`Opções de ${ev.title}`}
                onClick={() =>
                  setOverlay(
                    <Sheet title={ev.title} onClose={closeOverlay} items={[
                      { label: 'Editar evento', icon: '✎', onClick: () => eventForm(ev) },
                      {
                        label: 'Mover para a lixeira', icon: '🗑', danger: true,
                        onClick: () => {
                          update((proj) => ({
                            ...proj,
                            events: proj.events.filter((e) => e.id !== ev.id),
                            trash: [{ id: uid(), kind: 'evento', label: ev.title, deletedAt: nowIso(), payload: ev }, ...proj.trash],
                          }));
                          showToast('Evento movido para a lixeira.');
                        },
                      },
                    ]} />,
                  )
                }>⋯</button>
            </div>
          ))}
      </div>
    );
  }

  if (props.toolView === 'buscar') {
    const found = countOccurrences(p, search);
    return (
      <div className="content-page">
        {back('Buscar e substituir')}
        <label>Buscar</label>
        <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} />
        <label>Substituir por</label>
        <input value={replacement} onChange={(e) => setReplacement(e.target.value)} />
        <p className="muted small">{search ? `${found} ocorrência(s) nas cenas` : 'A busca vale para o texto de todas as cenas.'}</p>
        <button className="btn primary" disabled={!search || found === 0}
          onClick={() =>
            setOverlay(
              <ConfirmModal title="Substituir tudo"
                message={`${found} ocorrência(s) de "${search}" serão substituídas por "${replacement}".`}
                confirmLabel="Substituir" onClose={closeOverlay}
                onConfirm={() => {
                  const { project: next, count } = replaceInProject(p, search, replacement);
                  update(() => next);
                  showToast(`${count} substituição(ões) feita(s).`);
                }} />,
            )
          }>
          Substituir tudo
        </button>
      </div>
    );
  }

  if (props.toolView === 'versoes') {
    return (
      <div className="content-page">
        {back('Versões e backup')}
        <p className="muted small">Salvamento automático ativo neste aparelho. Versões registradas permitem voltar a um estado anterior do livro.</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '14px 0' }}>
          <button className="btn primary" onClick={() => {
            update((proj) => {
              const { versions: _v, ...data } = structuredClone(proj);
              return {
                ...proj,
                versions: [{ id: uid(), label: `Versão de ${formatDateTime(nowIso())}`, createdAt: nowIso(), data }, ...proj.versions],
              };
            });
            showToast('Versão registrada.');
          }}>Registrar versão</button>
          <button className="btn" onClick={() => downloadFile(`${slugify(p.title)}-backup.json`, serializeBackup(p), 'application/json')}>
            Exportar backup JSON
          </button>
          <button className="btn" onClick={() => props.pickFile('.json,application/json', props.importBackupFile)}>
            Importar backup
          </button>
        </div>
        {p.versions.length === 0 ? <div className="empty">Nenhuma versão registrada.</div>
          : p.versions.map((v) => (
            <div key={v.id} className="list-row">
              <div className="row-main">
                <div className="row-title">{v.label}</div>
                <div className="row-desc">{formatDateTime(v.createdAt)}</div>
              </div>
              <button className="mini-btn" aria-label={`Opções de ${v.label}`}
                onClick={() =>
                  setOverlay(
                    <Sheet title={v.label} onClose={closeOverlay} items={[
                      {
                        label: 'Restaurar esta versão', icon: '↩',
                        onClick: () =>
                          setOverlay(
                            <ConfirmModal title="Restaurar versão"
                              message="O livro volta ao estado desta versão. O estado atual continua no salvamento automático até a restauração."
                              confirmLabel="Restaurar" onClose={closeOverlay}
                              onConfirm={() => {
                                update((proj) => ({ ...structuredClone(v.data), versions: proj.versions, deletedAt: null }));
                                showToast('Versão restaurada.');
                              }} />,
                          ),
                      },
                      {
                        label: 'Excluir versão', icon: '🗑', danger: true,
                        onClick: () => update((proj) => ({ ...proj, versions: proj.versions.filter((x) => x.id !== v.id) })),
                      },
                    ]} />,
                  )
                }>⋯</button>
            </div>
          ))}
      </div>
    );
  }

  if (props.toolView === 'exportar') {
    const items: { label: string; desc: string; action?: () => void }[] = [
      { label: 'Texto (.txt)', desc: 'Livro completo em texto puro', action: () => downloadFile(`${slugify(p.title)}.txt`, exportTxt(p)) },
      { label: 'Markdown (.md)', desc: 'Com títulos, negrito, itálico e citações', action: () => downloadFile(`${slugify(p.title)}.md`, exportMarkdown(p), 'text/markdown;charset=utf-8') },
      { label: 'Backup (.json)', desc: 'Livro completo, com capa, fichas e linha do tempo', action: () => downloadFile(`${slugify(p.title)}-backup.json`, serializeBackup(p), 'application/json') },
      // Pontos de extensão: PDF, EPUB e DOCX entram em versão seguinte,
      // gerados a partir do mesmo modelo de dados (ver docs/ARQUITETURA.md).
      { label: 'PDF', desc: 'Em breve' },
      { label: 'EPUB', desc: 'Em breve' },
      { label: 'DOCX', desc: 'Em breve' },
    ];
    return (
      <div className="content-page">
        {back('Exportar')}
        <div className="index-grid">
          {items.map((item) => (
            <button key={item.label} className="index-card" disabled={!item.action} onClick={item.action}
              style={!item.action ? { opacity: 0.55 } : undefined}>
              <span className="index-icon" aria-hidden="true">⇩</span>
              <span>
                <span className="card-title">{item.label}</span>
                <span className="card-desc" style={{ display: 'block' }}>{item.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (props.toolView === 'lixeira') {
    const groups: { kind: TrashItem['kind']; label: string }[] = [
      { kind: 'estrutura', label: 'Estrutura' },
      { kind: 'ficha', label: 'Fichas' },
      { kind: 'evento', label: 'Linha do tempo' },
    ];
    const restore = (item: TrashItem) =>
      update((proj) => {
        const next = { ...proj, trash: proj.trash.filter((t) => t.id !== item.id) };
        if (item.kind === 'estrutura') {
          const nodes = item.payload as BookNode[];
          const ids = new Set(proj.nodes.map((n) => n.id));
          const restored = nodes
            .filter((n) => !ids.has(n.id))
            .map((n) => (n.parentId && !ids.has(n.parentId) && !nodes.some((x) => x.id === n.parentId)
              ? { ...n, parentId: null } : n));
          next.nodes = [...proj.nodes, ...restored];
        } else if (item.kind === 'ficha') {
          next.cards = [item.payload as Card, ...proj.cards];
        } else {
          next.events = [...proj.events, item.payload as TimelineEvent];
        }
        return next;
      });
    return (
      <div className="content-page">
        <div className="back-row">
          <button className="icon-btn" aria-label="Voltar a Ferramentas" onClick={() => props.setToolView('indice')}>←</button>
          <h2 style={{ fontSize: 22, flex: 1 }}>Lixeira</h2>
          <button className="btn danger" disabled={p.trash.length === 0}
            onClick={() =>
              setOverlay(
                <ConfirmModal title="Limpar lixeira"
                  message="Todos os itens da lixeira deste livro serão excluídos definitivamente."
                  confirmLabel="Excluir tudo" danger onClose={closeOverlay}
                  onConfirm={() => update((proj) => ({ ...proj, trash: [] }))} />,
              )
            }>🗑 Limpar lixeira</button>
        </div>
        {p.trash.length === 0 ? <div className="empty">Lixeira vazia.</div>
          : groups.map((group) => {
            const items = p.trash.filter((t) => t.kind === group.kind);
            if (items.length === 0) return null;
            return (
              <div key={group.kind}>
                <div className="group-label">{group.label}</div>
                {items.map((item) => (
                  <div key={item.id} className="list-row">
                    <div className="row-main">
                      <div className="row-title">{item.label}</div>
                      <div className="row-desc">Excluído {formatDateTime(item.deletedAt)}</div>
                    </div>
                    <button className="mini-btn" aria-label={`Opções de ${item.label}`}
                      onClick={() =>
                        setOverlay(
                          <Sheet title={item.label} onClose={closeOverlay} items={[
                            { label: 'Restaurar', icon: '↩', onClick: () => { restore(item); showToast('Item restaurado.'); } },
                            {
                              label: 'Excluir definitivamente', icon: '🗑', danger: true,
                              onClick: () => update((proj) => ({ ...proj, trash: proj.trash.filter((t) => t.id !== item.id) })),
                            },
                          ]} />,
                        )
                      }>⋯</button>
                  </div>
                ))}
              </div>
            );
          })}
      </div>
    );
  }

  const tools: { key: ToolView; icon: string; title: string; desc: string; count?: number }[] = [
    { key: 'livro', icon: '▤', title: 'Livro', desc: 'Dados, capa e diagramação' },
    { key: 'tempo', icon: '◷', title: 'Tempo', desc: 'Linha do tempo da história', count: p.events.length },
    { key: 'fichas', icon: '◉', title: 'Fichas', desc: 'Personagens, locais e notas', count: p.cards.length },
    { key: 'buscar', icon: '⌕', title: 'Buscar e substituir', desc: 'No texto de todas as cenas' },
    { key: 'versoes', icon: '⧉', title: 'Versões e backup', desc: 'Versões registradas e backup JSON', count: p.versions.length },
    { key: 'exportar', icon: '⇩', title: 'Exportar', desc: 'TXT, Markdown e backup' },
    { key: 'lixeira', icon: '🗑', title: 'Lixeira', desc: 'Itens excluídos deste livro', count: p.trash.length },
  ];
  return (
    <div className="content-page">
      <h2 style={{ fontSize: 24, marginBottom: 16 }}>Ferramentas</h2>
      <div className="index-grid">
        {tools.map((tool) => (
          <button key={tool.key} className="index-card" onClick={() => props.setToolView(tool.key)}>
            <span className="index-icon" aria-hidden="true">{tool.icon}</span>
            <span>
              <span className="card-title">{tool.title}</span>
              <span className="card-desc" style={{ display: 'block' }}>{tool.desc}</span>
            </span>
            {tool.count !== undefined && <span className="count-badge">{tool.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
