import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArchiveRestore, ArrowDown, ArrowLeft, ArrowUp,
  Bold, Book, Bookmark, BookOpen, Check, ChevronDown, ChevronRight, Clock, CloudDownload, CloudUpload, Copy, Download,
  ChevronUp, FileText, Focus, Highlighter, History, ImagePlus, Italic, Layers, Link2, MapPin, Minus, Moon,
  Info, LoaderCircle, LogOut, MoreHorizontal, NotebookPen, PanelLeft, PenLine, Pencil, Plus, Quote, RefreshCw,
  BarChart3, CalendarClock, GitCompareArrows, LayoutGrid, ListChecks, Network, Pause, Play, Repeat, RotateCcw, Save, Search, SeparatorHorizontal, Sparkles, Square,
  Sun, Timer, Trash2, Upload, User, Users, Volume2, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import type {
  AppState, BookNode, Card, CardType, IndentSize, NodeType, Project, ReviewMark, SceneStatus, TimelineEvent, TrashItem,
} from '../types';
import { BOOK_FONTS, createProject, nowIso, uid } from '../types';
import { LocalStorageAdapter, type StorageAdapter } from '../storage';
import { parseBackup, prepareImportedProject, serializeBackup } from '../backup';
import {
  countOccurrences, countWords, descendantsOf, exportMarkdown, exportTxt, formatDateTime,
  htmlToText, orderedNodes, projectFromManuscript, projectWordCount, replaceInProject,
  sanitizeSceneHtml, slugify,
} from '../text';
import { ConfirmModal, Cover, Modal, Sheet, Toast, downloadFile, fileToCoverDataUrl } from './components';
import { LOGO_DATA_URL } from './logo';
import {
  APP_VERSION, cancelUpdateDownload, checkForUpdate, downloadUpdate, installUpdate,
  refreshServiceWorker, type UpdateInfo, type UpdateProgress,
} from '../updates';
import { decideBack } from '../navigation';
import { createReviewMark, findReviewRange, pendingReviewMarks, stripReviewMarks } from '../review';
import {
  analyzeText, bookGoalProgress, chapterRhythm, dialogueRatio, duplicateSceneNodes,
  exportChapterText, exportSceneText, formatReadingTime, namesWithoutCards, presenceMap,
  readingTime, recordWriting, sceneLengthOutliers, sentenceVariety, writingPaceForecast,
  writingStats,
} from '../tools';
import { addVersionSnapshot, createVersionSnapshot, maybeCreateAutoVersion, versionKind } from '../history';
import { GENRES, bookGenres, normalizeGenres, type GenreId } from '../genres';
import { BOOK_LAYOUTS, type LayoutId } from '../layouts';
import {
  READING_POSITION_KEY, parseReadingPositions, resolveLastScene,
  type ReadingPositions,
} from '../reading-position';
import { exportDocx, exportEpub, exportHtml, exportPdf } from '../export';
import {
  characterInterviewTemplate, corkboard, deadlinePlan, generateNames, nameVariants,
  outlineDocument, parseTags, pendingMarks as pendingTextMarks, plotThreads, readability,
  styleCheck, type NameStyle,
} from '../features';
import { BOOK_PAGES, createBookPage, tocHtml } from '../pages';
import {
  glossaryMarkdown, povReport, promiseReport, publishChecklist, relationshipMap,
  scenesWithoutGoal, tensionCurve, wordDiff, writingCalendar,
} from '../extras';
import { openExportedFile, releaseExportedFile, saveExportedFile } from '../files';
import {
  GoogleDriveClient, decideSync, formatLastSync, getGoogleClientId, isDriveLoginCancelled, isNativeApp,
  planDriveTransfer, readStoredDriveAccount,
  type DriveAccount, type DriveBackupFile, type DriveTransferDirection, type SyncBaseline,
} from '../drive';

type View = { kind: 'library' } | { kind: 'projectTrash' } | { kind: 'settings' } | { kind: 'book'; id: string };
type Tab = 'estrutura' | 'editor' | 'fichas' | 'ferramentas';
interface DriveConflict { project: Project; file: DriveBackupFile }
type ToolView = 'indice' | 'livro' | 'tempo' | 'fichas' | 'revisao' | 'buscar' | 'versoes' | 'exportar' | 'lixeira'
  | 'estatisticas' | 'sprint' | 'analise' | 'presenca' | 'leitura' | 'oficina'
  | 'quadro' | 'consistencia' | 'nomes' | 'prazo' | 'sinopse'
  | 'planejamento' | 'relacoes' | 'publicacao';

const CARD_LABELS: Record<CardType, { plural: string; singular: string; icon: LucideIcon; desc: string }> = {
  personagem: { plural: 'Personagens', singular: 'Personagem', icon: User, desc: 'Perfis, objetivos e conflitos' },
  local: { plural: 'Locais', singular: 'Local', icon: MapPin, desc: 'Cenários, regras e atmosfera' },
  nota: { plural: 'Notas', singular: 'Nota', icon: NotebookPen, desc: 'Ideias, regras e lembretes' },
};
const STATUS_LABELS: Record<SceneStatus, string> = { ideia: 'Ideia', rascunho: 'Rascunho', revisao: 'Revisão', pronto: 'Pronto', final: 'Pronto' };
const STATUS_OPTIONS: SceneStatus[] = ['ideia', 'rascunho', 'revisao', 'pronto'];
const INDENT_LABELS: Record<IndentSize, string> = { nenhum: 'Sem recuo', pequeno: 'Pequeno', medio: 'Médio', grande: 'Grande' };

/**
 * Foto da conta do Drive; sem foto (ou se a imagem falhar ao carregar,
 * ex.: conta sem foto devolve URL inválida), mostra o ícone genérico
 * de usuário no mesmo círculo — nunca um espaço vazio.
 */
function AccountAvatar({ picture, small }: { picture?: string | null; small?: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = picture?.trim();
  if (src && !failed) {
    return <img className={small ? 'account-avatar small' : 'account-avatar'} src={src} alt=""
      referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  return (
    <span className={small ? 'account-generic small' : 'account-generic'} aria-hidden="true">
      <User size={small ? 19 : 22} strokeWidth={2} />
    </span>
  );
}

/**
 * Contador do tamanho da fonte com estado próprio: a folha de opções
 * é guardada como elemento já montado, então um valor vindo só das
 * props ficaria congelado no número de quando a folha abriu. Aqui o
 * número exibido acompanha cada toque em A−/A+ na hora.
 */
function FontSizeStepper({ initial, onChange }: { initial: number; onChange: (delta: number) => void }) {
  const [size, setSize] = useState(initial);
  const step = (delta: number) => {
    setSize((v) => Math.min(26, Math.max(14, v + delta)));
    onChange(delta);
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <button className="btn round-btn" aria-label="Diminuir fonte" onClick={() => step(-1)}>A−</button>
      <span aria-live="polite" style={{ minWidth: 28, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{size}</span>
      <button className="btn round-btn" aria-label="Aumentar fonte" onClick={() => step(1)}>A+</button>
    </div>
  );
}



/** Escolha de gêneros: select com lista marcável (um ou mais;
 *  "Outro" é exclusivo), usado ao criar e ao alterar o livro. */
function GenrePicker({ value, onChange }: {
  value: GenreId[]; onChange: (next: GenreId[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open ]);
  const toggle = (id: GenreId) => {
    if (id === 'outro') { onChange(value.includes('outro') ? [] : ['outro']); return; }
    const without = value.filter((g) => g !== 'outro');
    onChange(without.includes(id) ? without.filter((g) => g !== id) : [...without, id]);
  };
  const selected = GENRES.filter((g) => value.includes(g.id));
  return (
    <div className="genre-select" ref={ref}>
      <button type="button" className="genre-select-btn"
        aria-haspopup="listbox" aria-expanded={open}
        aria-label="Gêneros do livro" onClick={() => setOpen((v) => !v)}>
        <span className={selected.length ? 'genre-select-value' : 'genre-select-placeholder'}>
          {selected.length ? selected.map((g) => g.label).join(' · ') : 'Selecionar gêneros'}
        </span>
        <ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <div className="genre-select-menu" role="listbox" aria-multiselectable="true"
          aria-label="Gêneros do livro">
          {GENRES.map((g) => {
            const active = value.includes(g.id);
            return (
              <button key={g.id} type="button" role="option" aria-selected={active}
                className={`genre-option${active ? ' active' : ''}`}
                onClick={() => toggle(g.id)}>
                <span className="genre-check" aria-hidden="true">
                  {active && <Check size={15} strokeWidth={3} />}
                </span>
                <span className="genre-option-text">
                  <span className="genre-option-label">{g.label}</span>
                  <small>{g.hint}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NewBookModal({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (title: string, author: string, genres: GenreId[], layout: LayoutId) => void;
}) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genres, setGenres] = useState<GenreId[]>([]);
  const [layoutId, setLayoutId] = useState<LayoutId>('romance-classico');
  return (
    <Modal title="Novo livro" onClose={onClose}>
      <label htmlFor="nb-title">Nome do livro</label>
      <input id="nb-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sem título" />
      <label htmlFor="nb-author">Autor</label>
      <input id="nb-author" value={author} onChange={(e) => setAuthor(e.target.value)} />
      <label>Tipo de escrita</label>
      <p className="muted small" style={{ margin: '0 0 8px' }}>
        Escolha um ou mais gêneros. O gênero só identifica o livro — as
        ferramentas são as mesmas para todos — e dá para mudar depois,
        em Ferramentas → Livro.
      </p>
      <GenrePicker value={genres} onChange={setGenres} />
      <label>Layout inicial</label>
      <p className="muted small" style={{ margin: '0 0 8px' }}>
        Veja como o livro começa em cada modelo. Dá para mudar tudo depois.
      </p>
      <div className="layout-grid" role="radiogroup" aria-label="Layout inicial">
        {BOOK_LAYOUTS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={layoutId === l.id}
            className={`layout-card${layoutId === l.id ? ' selected' : ''}`}
            onClick={() => setLayoutId(l.id)}>
            <span className="layout-preview" aria-hidden="true">
              {l.structure.length === 0
                ? <span className="layout-preview-empty">Página em branco</span>
                : (() => {
                  const lines = l.structure.flatMap((node) => [
                    { key: node.title, cls: `layout-line layout-${node.type}`, text: node.title },
                    ...(node.children ?? []).flatMap((child) => [
                      { key: `${node.title}-${child.title}`, cls: `layout-line layout-${child.type} indent`, text: child.title },
                      ...((child as { children?: { title: string; type: string }[] }).children ?? []).map((g) => (
                        { key: `${child.title}-${g.title}`, cls: `layout-line layout-${g.type} indent-2`, text: g.title }
                      )),
                    ]),
                  ]);
                  const shown = lines.slice(0, 6);
                  return [
                    ...shown.map((ln) => <span key={ln.key} className={ln.cls}>{ln.text}</span>),
                    ...(lines.length > shown.length
                      ? [<span key="more" className="layout-line layout-more">+{lines.length - shown.length} itens</span>]
                      : []),
                  ];
                })()}
            </span>
            <span className="layout-card-text">
              <span className="layout-card-title">{l.label}</span>
              <span className="layout-card-hint">{l.hint}</span>
              {l.suggestedGoal > 0 && (
                <span className="layout-card-goal">
                  Meta sugerida: {l.suggestedGoal.toLocaleString('pt-BR')} palavras
                </span>
              )}
            </span>
            {layoutId === l.id && <span className="layout-card-check" aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn primary"
          onClick={() => onCreate(title, author, genres, layoutId)}>
          Criar livro
        </button>
      </div>
    </Modal>
  );
}

/** Tutorial de primeiro acesso: principais ferramentas, com Pular e
 *  "Não exibir novamente". Reabrível em Configurações → Sobre. */
const TUTORIAL_STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: BookOpen, title: 'Biblioteca', body: 'Aqui ficam os livros. Toque em Novo livro para começar, ou no avatar para abrir as Configurações e conectar o Google Drive.' },
  { icon: PenLine, title: 'Editor', body: 'Escreva com formatação, alinhamento, recuo e modo foco. O salvamento é automático, com versões registradas para voltar atrás, e o livro reabre onde você parou.' },
  { icon: Layers, title: 'Estrutura', body: 'Organize o livro em partes, capítulos e cenas. Cada cena guarda o texto, o status e as notas da cena.' },
  { icon: User, title: 'Fichas e linha do tempo', body: 'Personagens, locais e notas em fichas próprias, ligáveis às cenas, e a cronologia da história em Ferramentas → Tempo.' },
  { icon: Wrench, title: 'Ferramentas de escrita e revisão', body: 'Marcações de revisão, estatísticas com meta diária, sprint de escrita, análise de repetições, presença dos personagens e leitura em voz alta da cena.' },
  { icon: Download, title: 'Exportar e backup', body: 'Exporte em PDF, EPUB, DOCX e outros formatos. Nas Configurações, conecte o Google Drive para backup e sincronização entre aparelhos.' },
];

function Tutorial({ onClose }: { onClose: (remember: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [remember, setRemember] = useState(true);
  const current = TUTORIAL_STEPS[step];
  const Icon = current.icon;
  const last = step === TUTORIAL_STEPS.length - 1;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tutorial do Scriptor">
      <div className="modal tutorial">
        <div className="tutorial-icon" aria-hidden="true"><Icon size={30} strokeWidth={1.8} /></div>
        <div className="group-label">Tutorial · {step + 1} de {TUTORIAL_STEPS.length}</div>
        <h2>{current.title}</h2>
        <p className="tutorial-body">{current.body}</p>
        <div className="tutorial-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((s, i) => (
            <span key={s.title} className={i === step ? 'active' : ''} />
          ))}
        </div>
        <label className="tutorial-remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Não exibir novamente
        </label>
        <div className="modal-actions tutorial-actions">
          <button className="btn" onClick={() => onClose(remember)}>Pular</button>
          <span style={{ flex: 1 }} />
          {step > 0 && (
            <button className="btn" onClick={() => setStep(step - 1)}>Anterior</button>
          )}
          {last
            ? <button className="btn primary" onClick={() => onClose(true)}>Começar</button>
            : <button className="btn primary" onClick={() => setStep(step + 1)}>Próximo</button>}
        </div>
      </div>
    </div>
  );
}

/* Preferências deste aparelho (0.9.0): largura da coluna de escrita,
   pausa para versão automática e lembrete de backup. */
export interface AppPrefs { editorWidth: 'estreita' | 'padrao' | 'larga'; autoVersionMinutes: number; backupReminder: boolean }
export function readAppPrefs(): AppPrefs {
  const base: AppPrefs = { editorWidth: 'padrao', autoVersionMinutes: 2, backupReminder: true };
  try {
    const raw = localStorage.getItem('scriptor-prefs-v1');
    if (raw) return { ...base, ...JSON.parse(raw) };
  } catch { /* padrão */ }
  return base;
}
export function writeAppPrefs(prefs: AppPrefs) {
  try { localStorage.setItem('scriptor-prefs-v1', JSON.stringify(prefs)); } catch { /* sem persistência */ }
}

export function App({ storage }: { storage?: StorageAdapter }) {
  const adapter = useMemo(() => storage ?? new LocalStorageAdapter(), [storage]);
  const [state, setState] = useState<AppState>(() => adapter.load());
  const [view, setView] = useState<View>({ kind: 'library' });
  const [tab, setTab] = useState<Tab>('editor');
  const [toolView, setToolView] = useState<ToolView>('indice');
  const [cardFilter, setCardFilter] = useState<CardType | null>(null);
  /* Última posição por livro (0.11.0): cena e cursor onde a pessoa
     parou, guardados neste aparelho para reabrir no mesmo lugar
     mesmo depois de fechar o aplicativo. */
  const [lastPositions, setLastPositions] = useState<ReadingPositions>(() => {
    try { return parseReadingPositions(localStorage.getItem(READING_POSITION_KEY)); }
    catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem(READING_POSITION_KEY, JSON.stringify(lastPositions)); }
    catch { /* sem persistência neste aparelho */ }
  }, [lastPositions]);
  const rememberScene = (projectId: string, sceneId: string) =>
    setLastPositions((m) => (m[projectId]?.sceneId === sceneId ? m
      : { ...m, [projectId]: { sceneId, caret: 0 } }));
  const rememberCaret = (projectId: string, sceneId: string, caret: number) =>
    setLastPositions((m) => (m[projectId]?.sceneId === sceneId && m[projectId]?.caret === caret
      ? m : { ...m, [projectId]: { sceneId, caret } }));
  const [overlay, setOverlay] = useState<ReactNode>(null);
  const [toast, setToast] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  /* Configurações (0.8.2): opção sob o mouse/foco alimenta o painel
     de detalhes à direita no PC. */
  const [settingsDetail, setSettingsDetail] = useState<{ title: string; body: string } | null>(null);
  const [showTutorial, setShowTutorial] = useState(() => !state.tutorialSeen);
  const closeTutorial = (remember: boolean) => {
    setShowTutorial(false);
    if (remember) setState((st) => ({ ...st, tutorialSeen: true }));
  };
  const tutorialNode = showTutorial ? <Tutorial onClose={closeTutorial} /> : null;
  const saveTimer = useRef<number | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);

  /* Google Drive (backup/sincronização no Drive do próprio usuário) */
  const driveClientId = getGoogleClientId();
  const driveClient = useRef<GoogleDriveClient | null>(null);
  const driveSyncing = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveAccount, setDriveAccount] = useState<DriveAccount | null>(() => readStoredDriveAccount());
  const [driveSyncingUi, setDriveSyncingUi] = useState(false);
  const [driveActionUi, setDriveActionUi] = useState<DriveTransferDirection | null>(null);
  const [drivePrefs, setDrivePrefs] = useState<{
    autoSync: boolean; saveToDrive: boolean; lastSyncAt: string | null;
    baselines: Record<string, SyncBaseline>; deletedProjectIds: string[];
    /** Conta já conectada neste aparelho: restaurar sem pedir login. */
    connected: boolean;
  }>(() => {
    const initial = { autoSync: false, saveToDrive: true, lastSyncAt: null, baselines: {}, deletedProjectIds: [] as string[], connected: false };
    try {
      const raw = localStorage.getItem('scriptor-drive-v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        // Migração 0.5.0: sincronização automática passa a ser opt-in.
        if (!parsed.prefsVersion) parsed.autoSync = false;
        // Migração 0.6.0: quem já sincronizou tem a conta lembrada.
        if (parsed.connected === undefined && parsed.lastSyncAt) parsed.connected = true;
        return { ...initial, ...parsed };
      }
    } catch { /* estado inicial abaixo */ }
    return initial;
  });
  const drivePrefsRef = useRef(drivePrefs);
  drivePrefsRef.current = drivePrefs;
  useEffect(() => {
    try { localStorage.setItem('scriptor-drive-v1', JSON.stringify({ ...drivePrefs, prefsVersion: 3 })); } catch { /* sem persistência */ }
  }, [drivePrefs]);

  const [appPrefs, setAppPrefs] = useState<AppPrefs>(() => readAppPrefs());
  useEffect(() => { writeAppPrefs(appPrefs); }, [appPrefs]);

  /* Versões automáticas (0.9.0): quando a escrita pausa pelo tempo
     escolhido e o livro mudou desde a última versão, guarda uma
     versão no histórico (que viaja no backup e no Drive). */
  useEffect(() => {
    if (!appPrefs.autoVersionMinutes) return;
    const timer = window.setInterval(() => {
      setState((st) => {
        let changed = false;
        const projects = st.projects.map((proj) => {
          if (proj.deletedAt) return proj;
          const result = maybeCreateAutoVersion({
            project: proj,
            lastEditedAt: proj.updatedAt,
            idleMs: appPrefs.autoVersionMinutes * 60_000,
          });
          if (result.snapshot) changed = true;
          return result.project;
        });
        return changed ? { ...st, projects } : st;
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [appPrefs.autoVersionMinutes]);

  /* Lembrete de backup (0.9.0): avisa uma vez ao abrir se faz mais
     de uma semana sem sincronizar/exportar. */
  const backupReminded = useRef(false);
  useEffect(() => {
    if (backupReminded.current || !appPrefs.backupReminder) return;
    backupReminded.current = true;
    const hasBooks = stateRef.current.projects.some((x) => !x.deletedAt);
    const last = drivePrefsRef.current.lastSyncAt;
    const stale = !last || Date.now() - Date.parse(last) > 7 * 24 * 3600_000;
    if (hasBooks && stale) {
      const t = window.setTimeout(() => showToast('Faz um tempo sem backup: sincronize com o Google Drive ou exporte um arquivo .scriptor.'), 2500);
      return () => window.clearTimeout(t);
    }
  }, [appPrefs.backupReminder]);

  // App nativo edge-to-edge: o CSS reserva a área da barra de status e
  // os ícones dela acompanham o tema (claros no escuro, escuros no claro).
  useEffect(() => {
    if (isNativeApp()) {
      document.documentElement.classList.add('native-app');
      try {
        void Promise.resolve(window.Capacitor?.Plugins?.SystemBars
          ?.setStyle({ style: state.theme === 'dark' ? 'DARK' : 'LIGHT' }))
          .catch(() => undefined);
      } catch { /* plugin indisponível: segue sem ajustar a barra */ }
    }
  }, [state.theme]);

  const saveWarned = useRef(false);
  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      if (adapter.save(state)) {
        saveWarned.current = false;
        setSavedAt(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      } else if (!saveWarned.current) {
        saveWarned.current = true;
        showToast('Não foi possível salvar neste aparelho (armazenamento cheio?). Exporte um backup do livro.');
      }
    }, 350);
  }, [state, adapter]);

  // Fechar a aba/app não perde a última digitação do debounce.
  useEffect(() => {
    const flush = () => { adapter.save(stateRef.current); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [adapter]);

  /* Botão voltar: fecha folha/modal, volta de tela interna, biblioteca,
     e só então sai. Vale para o voltar do Android (@capacitor/app) e
     para o histórico do navegador na web/PWA. */
  const navRef = useRef({ overlay, focusMode, view, tab, toolView, cardFilter });
  navRef.current = { overlay, focusMode, view, tab, toolView, cardFilter };
  useEffect(() => {
    const handleBack = (): boolean => {
      const nav = navRef.current;
      const action = decideBack({
        overlayOpen: Boolean(nav.overlay),
        focusMode: nav.focusMode,
        view: nav.view.kind,
        tab: nav.tab,
        toolView: nav.toolView,
        cardFilter: nav.cardFilter,
      });
      if (action === 'close-overlay') setOverlay(null);
      else if (action === 'exit-focus') setFocusMode(false);
      else if (action === 'clear-card-filter') setCardFilter(null);
      else if (action === 'tool-index') setToolView('indice');
      else if (action === 'library') setView({ kind: 'library' });
      else return false;
      return true;
    };
    // Web/PWA: entrada sentinela no histórico; voltar interno a repõe.
    window.history.pushState({ scriptor: true }, '');
    const onPop = () => {
      if (handleBack()) window.history.pushState({ scriptor: true }, '');
    };
    window.addEventListener('popstate', onPop);
    // Android nativo: o voltar do aparelho segue a mesma pilha.
    let removeNative: (() => void) | undefined;
    const appPlugin = (window as { Capacitor?: { Plugins?: { App?: {
      addListener: (event: string, cb: () => void) => Promise<{ remove: () => void }>;
      exitApp: () => void;
    } } } }).Capacitor?.Plugins?.App;
    if (appPlugin) {
      try {
        void Promise.resolve(appPlugin.addListener('backButton', () => {
          if (!handleBack()) appPlugin.exitApp();
        })).then((handle) => { removeNative = () => handle?.remove?.(); }).catch(() => undefined);
      } catch { /* sem plugin: o voltar padrão do aparelho vale */ }
    }
    return () => {
      window.removeEventListener('popstate', onPop);
      removeNative?.();
    };
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 6000);
  };
  const dismissToast = () => {
    window.clearTimeout(toastTimer.current);
    setToast('');
  };

  /* Atualização: ao abrir, procura versão nova e pergunta antes de
     baixar; o download acontece dentro do app, com progresso, e a
     instalação pede confirmação (interface + sistema). */
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updatePhase, setUpdatePhase] = useState<
    'ask' | 'downloading' | 'confirm-install' | 'needs-permission' | 'error'
  >('ask');
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updatePath, setUpdatePath] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const updateCheckedRef = useRef(false);

  const offerUpdate = (info: UpdateInfo) => {
    setUpdateInfo(info);
    setUpdatePhase('ask');
    setUpdateProgress(null);
    setUpdatePath(null);
    setUpdateError('');
  };
  const dismissUpdate = () => {
    if (updateInfo) {
      try { localStorage.setItem('scriptor-update-dismissed', updateInfo.version); } catch { /* idem */ }
    }
    setUpdateInfo(null);
  };
  const startUpdateDownload = async () => {
    if (!updateInfo) return;
    if (updateInfo.platform === 'web' || !updateInfo.downloadUrl) {
      // Site/PWA: o service worker traz a versão nova; recarregar aplica.
      await refreshServiceWorker();
      window.location.reload();
      return;
    }
    setUpdatePhase('downloading');
    setUpdateProgress({ downloaded: 0, total: 0, percent: -1 });
    try {
      const path = await downloadUpdate(updateInfo, setUpdateProgress);
      setUpdatePath(path);
      setUpdatePhase('confirm-install');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/CANCELLED|cancelado/i.test(message)) {
        setUpdateInfo(null);
        showToast('Download da atualização cancelado.');
      } else {
        setUpdateError(message);
        setUpdatePhase('error');
      }
    }
  };
  const confirmInstallUpdate = async () => {
    if (!updateInfo) return;
    try {
      const result = await installUpdate(updateInfo, updatePath);
      if (result === 'needsPermission') {
        setUpdatePhase('needs-permission');
      } else {
        setUpdateInfo(null);
        showToast('Instalador aberto. Confirme a instalação para concluir.');
      }
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : 'Não foi possível abrir o instalador.');
      setUpdatePhase('error');
    }
  };
  const checkUpdateManually = async () => {
    setCheckingUpdate(true);
    try {
      const info = await checkForUpdate();
      if (info) offerUpdate(info);
      else showToast(`Você já está na versão mais recente (${APP_VERSION}).`);
    } finally {
      setCheckingUpdate(false);
    }
  };
  useEffect(() => {
    if (updateCheckedRef.current) return;
    updateCheckedRef.current = true;
    void checkForUpdate().then((info) => {
      if (!info) return;
      let dismissed = '';
      try { dismissed = localStorage.getItem('scriptor-update-dismissed') ?? ''; } catch { /* idem */ }
      if (dismissed !== info.version) offerUpdate(info);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderUpdateModal = () => {
    if (!updateInfo) return null;
    const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');
    const downloading = updatePhase === 'downloading';
    return (
      <Modal title="Atualização disponível" locked={downloading} onClose={dismissUpdate}>
        <div className="update-head">
          <img className="update-logo" src={LOGO_DATA_URL} alt="" />
          <div>
            <div className="row-title">Scriptor {updateInfo.version}</div>
            <div className="row-desc">Versão instalada: {APP_VERSION}</div>
          </div>
        </div>
        {updatePhase === 'ask' && (
          <>
            <p className="muted">
              {updateInfo.platform === 'web' || !updateInfo.downloadUrl
                ? 'Uma nova versão do Scriptor está disponível. Atualizar agora recarrega a página com a versão nova; os livros salvos não são apagados.'
                : 'Uma nova versão do Scriptor está disponível. Baixar agora? O download acontece dentro do aplicativo e a instalação só começa depois da sua confirmação.'}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={dismissUpdate}>Agora não</button>
              <button className="btn primary" onClick={() => void startUpdateDownload()}>
                <Download size={16} strokeWidth={2} aria-hidden="true" />
                {updateInfo.platform === 'web' || !updateInfo.downloadUrl ? 'Atualizar agora' : 'Baixar atualização'}
              </button>
            </div>
          </>
        )}
        {downloading && (
          <>
            <p className="muted" aria-live="polite">
              Baixando a versão {updateInfo.version}…
              {updateProgress && updateProgress.total > 0
                ? ` ${mb(updateProgress.downloaded)} de ${mb(updateProgress.total)} MB`
                : ''}
              {updateProgress && updateProgress.percent >= 0 ? ` (${updateProgress.percent}%)` : ''}
            </p>
            <div className="progress-track" role="progressbar" aria-label="Progresso do download"
              aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={updateProgress && updateProgress.percent >= 0 ? updateProgress.percent : undefined}>
              <div className="progress-bar"
                style={{ width: `${updateProgress && updateProgress.percent >= 0 ? updateProgress.percent : 8}%` }} />
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => void cancelUpdateDownload()}>Cancelar download</button>
            </div>
          </>
        )}
        {updatePhase === 'confirm-install' && (
          <>
            <p className="muted">
              Download concluído. Instalar a versão {updateInfo.version} agora?
              {updateInfo.platform === 'macos'
                ? ' O arquivo será aberto para arrastar o Scriptor para a pasta Aplicativos.'
                : ' O sistema vai pedir a confirmação final da instalação.'}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setUpdateInfo(null)}>Depois</button>
              <button className="btn primary" onClick={() => void confirmInstallUpdate()}>Instalar agora</button>
            </div>
          </>
        )}
        {updatePhase === 'needs-permission' && (
          <>
            <p className="muted">
              O Android precisa da permissão para o Scriptor instalar
              aplicativos. Na tela de ajustes que foi aberta, permita a
              instalação e volte aqui para continuar.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setUpdateInfo(null)}>Depois</button>
              <button className="btn primary" onClick={() => void confirmInstallUpdate()}>Continuar instalação</button>
            </div>
          </>
        )}
        {updatePhase === 'error' && (
          <>
            <p className="muted" style={{ overflowWrap: 'anywhere' }}>
              Não foi possível baixar a atualização. {updateError}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setUpdateInfo(null)}>Fechar</button>
              <button className="btn primary" onClick={() => void startUpdateDownload()}>Tentar de novo</button>
            </div>
          </>
        )}
      </Modal>
    );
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

  const resolveDriveConflict = async (conflict: DriveConflict, choice: 'local' | 'drive' | 'both') => {
    const client = driveClient.current;
    if (!client) return;
    try {
      if (choice === 'drive' || choice === 'both') {
        const remote = await client.downloadBackup(conflict.file);
        if (choice === 'drive') {
          setState((st) => ({
            ...st,
            projects: st.projects.map((x) => (x.id === remote.id ? remote : x)),
          }));
          setDrivePrefs((d) => ({
            ...d,
            baselines: {
              ...d.baselines,
              [remote.id]: { localUpdatedAt: remote.updatedAt, remoteModifiedTime: conflict.file.modifiedTime },
            },
          }));
        } else {
          const copy = prepareImportedProject(
            remote,
            new Set(stateRef.current.projects.map((x) => x.id)),
          );
          setState((st) => ({ ...st, projects: [copy, ...st.projects] }));
        }
      }
      if (choice === 'local' || choice === 'both') {
        const uploaded = await client.uploadBackup(conflict.project, conflict.file.fileId);
        setDrivePrefs((d) => ({
          ...d,
          baselines: {
            ...d.baselines,
            [conflict.project.id]: {
              localUpdatedAt: conflict.project.updatedAt,
              remoteModifiedTime: uploaded.modifiedTime,
            },
          },
        }));
      }
      showToast('Conflito resolvido.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Falha na sincronização com o Google Drive.');
    }
  };

  const showDriveConflicts = (conflicts: DriveConflict[]) => {
    if (conflicts.length === 0) return;
    const [first, ...rest] = conflicts;
    const next = () => (rest.length ? showDriveConflicts(rest) : closeOverlay());
    setOverlay(
      <Modal title="Versões diferentes" onClose={closeOverlay}>
        <p className="muted">
          "{first.project.title}" foi alterado neste aparelho e no Google Drive.
          Nenhuma versão foi sobrescrita. Escolha o que manter:
        </p>
        <div className="drive-conflict-actions">
          <button className="btn" onClick={() => { next(); void resolveDriveConflict(first, 'local'); }}>
            Manter a deste aparelho
          </button>
          <button className="btn" onClick={() => { next(); void resolveDriveConflict(first, 'drive'); }}>
            Usar a do Google Drive
          </button>
          <button className="btn primary" onClick={() => { next(); void resolveDriveConflict(first, 'both'); }}>
            Manter as duas
          </button>
        </div>
      </Modal>,
    );
  };

  const ensureDriveClient = async (): Promise<GoogleDriveClient> => {
    if (!driveClientId) throw new Error('Sincronização indisponível nesta instalação.');
    driveClient.current ??= new GoogleDriveClient(driveClientId);
    const client = driveClient.current;
    if (!client.connected) await client.connect(true);
    setDriveConnected(true);
    setDriveAccount(client.account);
    setDrivePrefs((d) => (d.connected ? d : { ...d, connected: true }));
    return client;
  };

  /* Sessão lembrada: ao abrir, restaura a conexão do Drive sem tela de
     login (token guardado ou renovação silenciosa). Não sincroniza
     sozinho: sincronização continua ao conectar manualmente, pelo
     botão Sincronizar ou pela automática opcional das Configurações. */
  const driveRestoreRef = useRef(false);
  useEffect(() => {
    if (driveRestoreRef.current || !driveClientId || !drivePrefs.connected) return;
    driveRestoreRef.current = true;
    driveClient.current ??= new GoogleDriveClient(driveClientId);
    const client = driveClient.current;
    if (client.connected) {
      setDriveConnected(true);
      setDriveAccount(client.account);
      return;
    }
    void client.connect(false).then((ok) => {
      if (ok) {
        setDriveConnected(true);
        setDriveAccount(client.account);
      }
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveClientId, drivePrefs.connected]);

  /** Cancela um login do Drive em andamento e destrava a interface. */
  const cancelDriveLogin = (): boolean =>
    driveClient.current?.cancelPendingLogin() ?? false;

  /* Sessão o mais permanente possível: renova em silêncio pouco antes
     de o token vencer, enquanto o app está aberto. Na web e no
     Android a renovação silenciosa costuma funcionar sem tela; no
     computador o Google exige a aba do navegador, então lá a
     reconexão só acontece no próximo uso do Drive, já com a conta
     indicada para pular a escolha de conta. */
  useEffect(() => {
    if (!driveConnected || !driveClientId) return;
    const client = driveClient.current;
    if (!client) return;
    const ms = client.msUntilTokenExpiry();
    if (ms === null) return;
    const timer = window.setTimeout(() => {
      void client.connect(false).then((ok) => {
        if (ok) setDriveAccount(client.account);
      }).catch(() => undefined);
    }, Math.max(5_000, ms - 5 * 60_000));
    return () => window.clearTimeout(timer);
  }, [driveConnected, driveClientId, drivePrefs.lastSyncAt]);

  /**
   * Transferência com o Drive numa direção (0.8.1):
   * - 'sync': envia e recebe (comportamento de sempre);
   * - 'download': só baixa todos os livros do Drive, sem enviar nada;
   * - 'upload': só envia todos os livros deste aparelho, sem baixar.
   * Nas três, nada é sobrescrito em silêncio (conflito pergunta) e
   * livro excluído neste aparelho não ressuscita no baixar/sincronizar.
   * Ao concluir, aviso com o horário.
   */
  const transferDrive = async (
    direction: DriveTransferDirection,
    options: { silent?: boolean } = {},
  ) => {
    if (!driveClientId || driveSyncing.current) return;
    driveSyncing.current = true;
    setDriveSyncingUi(true);
    setDriveActionUi(direction);
    try {
      const client = await ensureDriveClient();
      const remoteFiles = await client.listBackups();
      const remoteByProject = new Map(remoteFiles.map((f) => [f.projectId, f]));
      const localProjects = stateRef.current.projects.filter((x) => !x.deletedAt);
      const baselines = { ...drivePrefsRef.current.baselines };
      const conflicts: DriveConflict[] = [];
      let changed = 0;

      const uploadOne = async (local: Project, remote?: DriveBackupFile) => {
        const uploaded = await client.uploadBackup(local, remote?.fileId);
        baselines[local.id] = {
          localUpdatedAt: local.updatedAt,
          remoteModifiedTime: uploaded.modifiedTime,
        };
        changed++;
      };
      const downloadOne = async (remote: DriveBackupFile, replace: boolean) => {
        const downloaded = await client.downloadBackup(remote);
        setState((st) => ({
          ...st,
          projects: replace
            ? st.projects.map((x) => (x.id === downloaded.id ? downloaded : x))
            : [downloaded, ...st.projects],
        }));
        baselines[downloaded.id] = {
          localUpdatedAt: downloaded.updatedAt,
          remoteModifiedTime: remote.modifiedTime,
        };
        changed++;
      };

      if (direction !== 'download') {
        for (const local of localProjects) {
          const remote = remoteByProject.get(local.id);
          if (direction === 'upload') {
            // Enviar todos é explícito: ignora o interruptor "salvar
            // backup ao sincronizar", que vale só para a sincronização.
            const action = planDriveTransfer('upload', {
              localUpdatedAt: local.updatedAt,
              remoteModifiedTime: remote?.modifiedTime ?? null,
              baseline: baselines[local.id],
            });
            if (action === 'upload') await uploadOne(local, remote);
            else if (action === 'conflict' && remote) conflicts.push({ project: local, file: remote });
            continue;
          }
          const decision = decideSync({
            localUpdatedAt: local.updatedAt,
            remoteModifiedTime: remote?.modifiedTime ?? null,
            baseline: baselines[local.id],
          });
          if (decision === 'upload' && drivePrefsRef.current.saveToDrive) {
            await uploadOne(local, remote);
          } else if (decision === 'download' && remote) {
            await downloadOne(remote, true);
          } else if (decision === 'conflict' && remote) {
            conflicts.push({ project: local, file: remote });
          }
        }
      }
      if (direction !== 'upload') {
        // Livros que só existem no Drive entram na biblioteca; no
        // baixar, os que já existem são atualizados se o Drive estiver
        // mais novo (conflito pergunta, nunca sobrescreve em silêncio).
        const localById = new Map(localProjects.map((x) => [x.id, x]));
        for (const remote of remoteFiles) {
          const local = localById.get(remote.projectId);
          if (direction === 'download') {
            const action = planDriveTransfer('download', {
              localUpdatedAt: local?.updatedAt ?? null,
              remoteModifiedTime: remote.modifiedTime,
              baseline: baselines[remote.projectId],
              // Excluído neste aparelho: não volta sozinho; só por
              // importação manual.
              tombstoned: drivePrefsRef.current.deletedProjectIds.includes(remote.projectId),
            });
            if (action === 'download') await downloadOne(remote, Boolean(local));
            else if (action === 'conflict' && local) conflicts.push({ project: local, file: remote });
            continue;
          }
          if (local) continue;
          if (drivePrefsRef.current.deletedProjectIds.includes(remote.projectId)) continue;
          await downloadOne(remote, false);
        }
      }
      setDrivePrefs((d) => ({ ...d, baselines, lastSyncAt: nowIso() }));
      const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (conflicts.length) showDriveConflicts(conflicts);
      else if (direction === 'download') {
        showToast(changed
          ? `${changed} livro(s) baixado(s) do Google Drive às ${time}.`
          : `Nada novo no Google Drive às ${time}.`);
      } else if (direction === 'upload') {
        showToast(changed
          ? `${changed} livro(s) enviado(s) para o Google Drive às ${time}.`
          : `Nenhum livro para enviar às ${time}.`);
      } else {
        showToast(`Backup salvo no Google Drive às ${time}.`);
      }
    } catch (e) {
      if (!options.silent) {
        showToast(e instanceof Error ? e.message : 'Falha na sincronização com o Google Drive.');
      }
    } finally {
      driveSyncing.current = false;
      setDriveSyncingUi(false);
      setDriveActionUi(null);
    }
  };

  const syncDrive = (options: { connect?: boolean; silent?: boolean } = {}) =>
    transferDrive('sync', { silent: options.silent });

  const disconnectDrive = () => {
    driveClient.current?.disconnect();
    setDriveConnected(false);
    setDriveAccount(null);
    setDrivePrefs((d) => ({ ...d, connected: false }));
    showToast('Google Drive desconectado.');
  };

  /* Importação de livros do Drive a partir da biblioteca. */
  const importDriveFile = async (
    client: GoogleDriveClient,
    file: DriveBackupFile,
  ): Promise<'imported' | 'conflict'> => {
    const downloaded = await client.downloadBackup(file);
    const local = stateRef.current.projects.find((x) => x.id === downloaded.id && !x.deletedAt);
    if (local && local.updatedAt !== downloaded.updatedAt) {
      // Já existe neste aparelho com conteúdo diferente: pergunta antes,
      // nunca sobrescreve em silêncio.
      showDriveConflicts([{ project: local, file }]);
      return 'conflict';
    }
    if (!local) {
      setState((st) => ({ ...st, projects: [downloaded, ...st.projects] }));
    }
    setDrivePrefs((d) => ({
      ...d,
      deletedProjectIds: d.deletedProjectIds.filter((id) => id !== downloaded.id),
      baselines: {
        ...d.baselines,
        [downloaded.id]: {
          localUpdatedAt: downloaded.updatedAt,
          remoteModifiedTime: file.modifiedTime,
        },
      },
    }));
    return 'imported';
  };

  const openDriveImport = () => {
    if (!driveClientId) {
      setOverlay(
        <Modal title="Importar do Google Drive" onClose={closeOverlay}>
          <p className="muted">
            Sincronização indisponível nesta instalação. O backup local
            continua ativo: exporte e importe o arquivo JSON do livro.
          </p>
          <div className="modal-actions">
            <button className="btn primary" onClick={closeOverlay}>Entendido</button>
          </div>
        </Modal>,
      );
      return;
    }
    setOverlay(
      <DriveImportModal
        onClose={closeOverlay}
        onCancelLogin={cancelDriveLogin}
        load={async () => {
          const client = await ensureDriveClient();
          const files = await client.listBackups();
          const entries = await Promise.all(files.map(async (file) => {
            try {
              const project = await client.downloadBackup(file);
              return { file, title: project.title, author: project.author };
            } catch {
              return { file, title: file.name, author: '' };
            }
          }));
          return { client, entries };
        }}
        isLocal={(projectId) =>
          stateRef.current.projects.some((x) => x.id === projectId && !x.deletedAt)}
        onImport={async (client, file) => {
          const result = await importDriveFile(client, file);
          if (result === 'imported') {
            closeOverlay();
            showToast('Livro importado do Google Drive.');
          }
        }}
        onImportAll={async (client, files) => {
          let imported = 0;
          for (const file of files) {
            const result = await importDriveFile(client, file);
            if (result === 'imported') imported++;
            else return; // conflito aberto: a escolha fica com a pessoa
          }
          closeOverlay();
          showToast(imported ? `${imported} livro(s) importado(s) do Google Drive.` : 'Nada novo para importar.');
        }}
      />,
    );
  };

  // Sincronização automática opcional após salvar (atraso curto).
  const driveAutoTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!driveConnected || !drivePrefs.autoSync || !driveClientId) return;
    window.clearTimeout(driveAutoTimer.current);
    driveAutoTimer.current = window.setTimeout(() => void syncDrive({ silent: true }), 6000);
    return () => window.clearTimeout(driveAutoTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.projects, driveConnected, drivePrefs.autoSync, driveClientId]);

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

  const importManuscriptFile = async (file: File) => {
    try {
      const text = await file.text();
      const project = projectFromManuscript(file.name.replace(/\.[^.]+$/, ''), text);
      setState((s) => ({ ...s, projects: [project, ...s.projects] }));
      showToast(`Manuscrito importado: ${project.title}`);
      openBook(project.id);
    } catch {
      showToast('Arquivo inválido.');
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
    setOverlay(
      <NewBookModal onClose={closeOverlay}
        onCreate={(title, author, genres, layout) => {
          const p = createProject(title, author, genres, layout);
          setState((s) => ({ ...s, projects: [p, ...s.projects] }));
          closeOverlay();
          openBook(p.id);
        }} />,
    );
  };

  const deleteBookModal = (p: Project) => {
    const removeLocal = () => {
      setDrivePrefs((d) => ({
        ...d,
        deletedProjectIds: [...new Set([...d.deletedProjectIds, p.id])],
      }));
      updateProject(p.id, (x) => ({ ...x, deletedAt: nowIso() }));
    };
    setOverlay(
      <DeleteBookModal
        project={p}
        driveConnected={driveConnected || drivePrefs.connected}
        onClose={closeOverlay}
        onDeleteLocal={() => {
          closeOverlay(); removeLocal();
          showToast(driveConnected || drivePrefs.connected
            ? 'Livro excluído deste aparelho. A cópia do Drive foi mantida.'
            : 'Livro excluído deste aparelho.');
        }}
        onCancelDriveLogin={cancelDriveLogin}
        onDeleteEverywhere={async () => {
          if (driveClientId) {
            const client = await ensureDriveClient();
            const file = (await client.listBackups()).find((f) => f.projectId === p.id);
            if (file) await client.deleteBackup(file.fileId);
          }
          removeLocal();
          closeOverlay();
          showToast('Livro excluído deste aparelho e do Google Drive.');
        }}
      />,
    );
  };

  const bookMenu = (p: Project) =>
    setOverlay(
      <Sheet
        title={p.title}
        onClose={closeOverlay}
        items={[
          { label: 'Abrir livro', icon: BookOpen, onClick: () => openBook(p.id) },
          {
            label: 'Duplicar livro', icon: Copy,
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
            label: 'Excluir livro', icon: Trash2, danger: true,
            onClick: () => deleteBookModal(p),
          },
        ]}
      />,
    );

  /* ---------------- Configurações e conta ---------------- */

  const renderSettings = () => {
    /* Configurações em grade equilibrada: quatro cartões por categoria
       à esquerda e, no PC, painel de detalhes à direita que acompanha
       a opção sob o mouse ou com foco. No celular os cartões empilham
       e a descrição curta de cada opção continua visível na linha. */
    const detail = (title: string, body: string) => ({
      onMouseEnter: () => setSettingsDetail({ title, body }),
      onFocus: () => setSettingsDetail({ title, body }),
    });
    const row = (icon: ReactNode, title: string, desc: string, action: ReactNode, detailBody: string) => (
      <div className="list-row settings-row" {...detail(title, detailBody)}>
        <span className="index-icon" aria-hidden="true">{icon}</span>
        <div className="row-main">
          <div className="row-title">{title}</div>
          <div className="row-desc">{desc}</div>
        </div>
        {action}
      </div>
    );
    const toggle = (checked: boolean, onChange: (v: boolean) => void, label: string) => (
      <label className="switch" aria-label={label}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span aria-hidden="true" />
      </label>
    );
    const connected = driveConnected || drivePrefs.connected;
    /* 0.9.0: o painel de detalhes só aparece com o mouse (ou foco)
       sobre uma opção; sem hover, some e a grade usa a tela. */
    const shownDetail = settingsDetail;
    return (
      <div className="page settings-page" key="settings">
        <div className="back-row">
          <button className="icon-btn" aria-label="Voltar à biblioteca" data-tooltip="Voltar"
            onClick={() => setView({ kind: 'library' })}>
            <ArrowLeft size={19} strokeWidth={2} aria-hidden="true" />
          </button>
          <h1 style={{ fontSize: 26 }}>Configurações</h1>
        </div>

        <div className="settings-layout" onMouseLeave={() => setSettingsDetail(null)}>
          <div className="settings-main">
            {/* Conta e Drive enxugado (0.8.2): cabeçalho da conta com
                Sair, Sincronizar como ação principal e Baixar/Enviar/
                Escolher como três ações compactas; os interruptores de
                sincronização moram no mesmo cartão, sem seção própria. */}
            <section className="settings-group settings-drive" aria-label="Conta e Google Drive" id="config-drive">
              <div className="group-label">Conta e Google Drive</div>
              <div className="settings-account"
                {...detail(driveAccount?.name ?? 'Google Drive',
                  'É a conta onde os backups dos seus livros ficam guardados no Google Drive. Só os arquivos que o Scriptor cria na pasta Scriptor são acessados — o resto do seu Drive não é tocado. Mesmo sem internet, os livros continuam salvos neste aparelho.')}>
                <AccountAvatar picture={driveAccount?.picture} />
                <div className="row-main">
                  <div className="row-title">{driveAccount?.name ?? 'Google Drive'}</div>
                  <div className="row-desc account-desc">
                    {!driveClientId
                      ? 'Sincronização indisponível nesta instalação. O backup local continua ativo.'
                      : connected
                        ? (<>
                            {driveAccount?.email && (
                              <span className="account-email" title={driveAccount.email}>{driveAccount.email}</span>
                            )}
                            {drivePrefs.lastSyncAt && (
                              <span className="account-sync">{formatLastSync(drivePrefs.lastSyncAt)}</span>
                            )}
                          </>)
                        : 'Guarde uma cópia dos livros no seu Google Drive.'}
                  </div>
                </div>
                {!driveClientId
                  ? <button className="btn" disabled>Conectar</button>
                  : connected
                    ? (
                      <button className="btn danger-ghost" disabled={driveSyncingUi}
                        aria-label="Sair do Google Drive"
                        onClick={() => setOverlay(
                          <ConfirmModal title="Sair do Google Drive"
                            message="A conta será desconectada neste aparelho. Os livros continuam neste aparelho e no Google Drive; para sincronizar de novo, basta conectar outra vez."
                            confirmLabel="Sair" danger onClose={closeOverlay}
                            onConfirm={disconnectDrive} />,
                        )}>
                        <LogOut size={16} strokeWidth={2} aria-hidden="true" /> Sair
                      </button>
                    )
                    : (
                      <button className="btn primary" disabled={driveSyncingUi}
                        onClick={() => void syncDrive({ connect: true })}>
                        {driveSyncingUi ? 'Conectando…' : 'Conectar'}
                      </button>
                    )}
              </div>

              {driveSyncingUi && (
                <button className="btn" onClick={() => { cancelDriveLogin(); }}>
                  Cancelar espera do login
                </button>
              )}
              <button className="btn primary settings-sync-main" disabled={!driveClientId || driveSyncingUi}
                {...detail('Sincronizar agora',
                  'Deixa este aparelho e o Google Drive com os mesmos livros: envia o que você escreveu aqui e traz o que foi escrito em outro aparelho. Se o mesmo livro mudou nos dois lugares, você escolhe qual versão manter — nada é apagado sem perguntar.')}
                onClick={() => void syncDrive({ connect: true })}>
                <RefreshCw size={17} strokeWidth={2} aria-hidden="true" />
                {driveActionUi === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'}
              </button>

              <div className="settings-drive-actions">
                <button className="settings-tile" aria-label="Baixar todos os livros do Google Drive"
                  disabled={!driveClientId || driveSyncingUi}
                  {...detail('Baixar todos os livros',
                    'Só baixa: traz todos os livros salvos no Drive sem enviar nada deste aparelho. Útil ao trocar de aparelho ou recuperar uma versão. Se a cópia deste aparelho estiver mais nova ou os dois lados tiverem mudado, pergunta antes de substituir.')}
                  onClick={() => void transferDrive('download')}>
                  <CloudDownload size={20} strokeWidth={2} aria-hidden="true" />
                  <span>{driveActionUi === 'download' ? 'Baixando…' : 'Baixar todos'}</span>
                  <small>Drive → aparelho</small>
                </button>
                <button className="settings-tile" aria-label="Enviar todos os livros para o Google Drive"
                  disabled={!driveClientId || driveSyncingUi}
                  {...detail('Enviar todos os livros',
                    'Só envia: manda todos os livros deste aparelho para o Drive sem baixar nada. Útil como cópia de segurança antes de trocar de aparelho. Se o Drive tiver uma versão mais nova de algum livro, pergunta antes de substituir.')}
                  onClick={() => void transferDrive('upload')}>
                  <CloudUpload size={20} strokeWidth={2} aria-hidden="true" />
                  <span>{driveActionUi === 'upload' ? 'Enviando…' : 'Enviar todos'}</span>
                  <small>Aparelho → Drive</small>
                </button>
                <button className="settings-tile" aria-label="Escolher livros do Google Drive para importar"
                  {...detail('Importar do Drive',
                    'Mostra os livros salvos no Drive para trazer só os escolhidos à biblioteca, um a um ou todos. Diferente de Baixar todos, aqui nada entra sem a escolha explícita de cada livro.')}
                  onClick={openDriveImport}>
                  <BookOpen size={20} strokeWidth={2} aria-hidden="true" />
                  <span>Importar</span>
                  <small>Importar seletivo</small>
                </button>
              </div>

              <p className="muted small">
                A conta fica conectada neste aparelho e a sessão se renova sozinha
                quando o Google permite; de vez em quando ele pede confirmação,
                e nenhuma senha fica guardada no Scriptor.
              </p>
              {row(<RefreshCw size={19} strokeWidth={2} />, 'Sincronização automática',
                'Ao conectar e, se ligada, também após salvar.',
                toggle(drivePrefs.autoSync, (v) => setDrivePrefs((d) => ({ ...d, autoSync: v })), 'Sincronização automática'),
                'Ligada, o Scriptor envia suas alterações ao Drive sozinho depois de salvar, e você não precisa lembrar de sincronizar. Desligada, a sincronização só acontece quando você toca em Sincronizar agora.')}
              {row(<Save size={19} strokeWidth={2} />, 'Salvar backup no Drive ao sincronizar',
                'Envia os livros deste aparelho durante a sincronização.',
                toggle(drivePrefs.saveToDrive, (v) => setDrivePrefs((d) => ({ ...d, saveToDrive: v })), 'Salvar backup no Drive ao sincronizar'),
                'Ligado, sincronizar também manda os livros deste aparelho para o Drive, como cópia de segurança. Desligado, sincronizar só traz o que está no Drive — útil se este aparelho não deve alterar a cópia guardada.')}
            </section>

            <section className="settings-group settings-library" aria-label="Biblioteca" id="config-biblioteca">
                <div className="group-label">Biblioteca</div>
                {row(<Upload size={19} strokeWidth={2} />, 'Importar manuscrito', 'Arquivo de texto ou Markdown.',
                  <button className="btn" onClick={() => pickFile('.txt,.md,.markdown,text/plain,text/markdown', importManuscriptFile)}>Importar</button>,
                  'Transforma um arquivo de texto ou Markdown num livro novo, já dividido em capítulos e cenas pelos títulos do texto. O arquivo original fica como está.')}
                {row(<History size={19} strokeWidth={2} />, 'Importar backup', 'Arquivo .scriptor (ou .json antigo) de um livro.',
                  <button className="btn" onClick={() => pickFile('.scriptor,.json,application/json', importBackupFile)}>Importar</button>,
                  'Traz de volta um livro guardado num arquivo .scriptor: texto, capítulos, fichas, linha do tempo, capa e histórico de versões. Ele entra como um livro novo, sem apagar nem substituir os que já estão na biblioteca. Arquivos .json de versões antigas também funcionam.')}
                {row(<Trash2 size={19} strokeWidth={2} />, 'Lixeira',
                  `${state.projects.filter((x) => x.deletedAt).length} livro(s) excluído(s).`,
                  <button className="btn" onClick={() => setView({ kind: 'projectTrash' })}>Abrir</button>,
                  'Livros que você excluiu ficam guardados aqui e podem voltar para a biblioteca. Eles só somem de vez quando você limpa a lixeira.')}
              </section>

            <section className="settings-group settings-appearance" aria-label="Aparência e escrita" id="config-aparencia">
              <div className="group-label">Aparência e escrita</div>
                <div className="list-row settings-row settings-row-stacked"
                  {...detail('Tema', 'Escolha a aparência que cansa menos a vista: escuro para escrever à noite, claro para ambientes bem iluminados. A escolha vale para todo o aplicativo e fica salva neste aparelho.')}>
                  <div className="settings-row-head">
                    <span className="index-icon" aria-hidden="true">
                      {state.theme === 'dark' ? <Moon size={19} strokeWidth={2} /> : <Sun size={19} strokeWidth={2} />}
                    </span>
                    <div className="row-main">
                      <div className="row-title">Tema</div>
                      <div className="row-desc">Tema atual: {state.theme === 'dark' ? 'escuro' : 'claro'}.</div>
                    </div>
                  </div>
                  <div className="segmented" role="group" aria-label="Tema">
                    <button className={state.theme === 'light' ? 'active' : ''} aria-pressed={state.theme === 'light'}
                      onClick={() => setState((st) => ({ ...st, theme: 'light' }))}>Claro</button>
                    <button className={state.theme === 'dark' ? 'active' : ''} aria-pressed={state.theme === 'dark'}
                      onClick={() => setState((st) => ({ ...st, theme: 'dark' }))}>Escuro</button>
                  </div>
                </div>
                <div className="list-row settings-row settings-row-stacked"
                  {...detail('Largura da coluna de escrita', 'Deixa a coluna do texto mais estreita ou mais larga no editor. Coluna estreita ajuda a concentrar e revisar linha a linha; larga aproveita telas grandes. Não muda o livro nem a exportação.')}>
                  <div className="settings-row-head">
                    <span className="index-icon" aria-hidden="true"><PenLine size={19} strokeWidth={2} /></span>
                    <div className="row-main">
                      <div className="row-title">Largura da coluna</div>
                      <div className="row-desc">Espaço do texto no editor.</div>
                    </div>
                  </div>
                  <div className="segmented" role="group" aria-label="Largura da coluna de escrita">
                    {([['estreita', 'Estreita'], ['padrao', 'Padrão'], ['larga', 'Larga']] as const).map(([value, label]) => (
                      <button key={value} className={appPrefs.editorWidth === value ? 'active' : ''}
                        aria-pressed={appPrefs.editorWidth === value}
                        onClick={() => setAppPrefs((x) => ({ ...x, editorWidth: value }))}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="list-row settings-row settings-row-stacked"
                  {...detail('Versões automáticas', 'Quando você para de escrever por esse tempo e o livro mudou, o Scriptor guarda uma versão no histórico, com o resumo do que mudou. Dá para voltar a qualquer versão em Ferramentas, Versões e backup. As versões vão junto no backup e no Drive.')}>
                  <div className="settings-row-head">
                    <span className="index-icon" aria-hidden="true"><History size={19} strokeWidth={2} /></span>
                    <div className="row-main">
                      <div className="row-title">Versões automáticas</div>
                      <div className="row-desc">Guardar versão após uma pausa na escrita.</div>
                    </div>
                  </div>
                  <div className="segmented" role="group" aria-label="Pausa para versão automática">
                    {([[0, 'Não'], [2, '2 min'], [5, '5 min'], [15, '15 min']] as const).map(([value, label]) => (
                      <button key={value} className={appPrefs.autoVersionMinutes === value ? 'active' : ''}
                        aria-pressed={appPrefs.autoVersionMinutes === value}
                        onClick={() => setAppPrefs((x) => ({ ...x, autoVersionMinutes: value }))}>{label}</button>
                    ))}
                  </div>
                </div>
                {row(<Save size={19} strokeWidth={2} />, 'Lembrete de backup',
                  'Avisar se passar uma semana sem backup.',
                  toggle(appPrefs.backupReminder, (v) => setAppPrefs((x) => ({ ...x, backupReminder: v })), 'Lembrete de backup'),
                  'Se passar uma semana sem sincronizar com o Drive, o Scriptor lembra você ao abrir, para o livro não ficar só neste aparelho.')}
            </section>

            <section className="settings-group settings-about" aria-label="Sobre o app" id="config-sobre">
              <div className="group-label">Sobre o app</div>
              <div className="list-row settings-row"
                  {...detail('Scriptor', `Você está usando a versão ${APP_VERSION}. Seus livros ficam salvos neste aparelho; conectar o Google Drive é opcional e serve para ter uma cópia de segurança e escrever em outro aparelho.`)}>
                  <img className="settings-logo" src={LOGO_DATA_URL} alt="Logo do Scriptor" />
                  <div className="row-main">
                    <div className="row-title">Scriptor</div>
                    <div className="row-desc">Versão {APP_VERSION}</div>
                  </div>
                </div>
                <div className="list-row settings-row settings-update-row"
                  {...detail('Atualizações', 'Veja se já saiu uma versão mais nova do Scriptor, com correções e ferramentas novas. Se houver, você decide se baixa agora; seus livros não são apagados na atualização.')}>
                  <span className="index-icon" aria-hidden="true"><Info size={19} strokeWidth={2} /></span>
                  <div className="row-main">
                    <div className="row-title">Atualizações</div>
                    <div className="row-desc">Versão {APP_VERSION} instalada. Verifique se há uma mais nova.</div>
                  </div>
                  <button className="btn" aria-label="Verificar atualizações" disabled={checkingUpdate} onClick={() => void checkUpdateManually()}>
                    {checkingUpdate
                      ? <><LoaderCircle className="spin" size={16} strokeWidth={2} aria-hidden="true" /> Verificando…</>
                      : <><span className="btn-label-full">Verificar atualizações</span><span className="btn-label-short">Verificar</span></>}
                  </button>
                </div>
                {row(<BookOpen size={19} strokeWidth={2} />, 'Tutorial',
                  'Rever as principais ferramentas do aplicativo.',
                  <button className="btn" onClick={() => setShowTutorial(true)}>Ver tutorial</button>,
                  'Um passeio rápido pelas principais ferramentas: biblioteca, estrutura, editor, fichas, revisão, exportação e backup. Bom para relembrar onde fica cada coisa.')}
            </section>
          </div>

          <aside className={`settings-detail${shownDetail ? ' visible' : ''}`} aria-live="polite" aria-hidden={!shownDetail}>
            {shownDetail && (
              <div className="settings-detail-card" key={shownDetail.title}>
                <div className="group-label">Detalhes</div>
                <h2>{shownDetail.title}</h2>
                <p>{shownDetail.body}</p>
                <p className="settings-detail-hint">Passe o mouse sobre outra opção para ver os detalhes dela.</p>
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  };
  const renderLibrary = () => {
    const books = state.projects.filter((p) => !p.deletedAt);
    return (
      <div className="page library-page" key="library">
        {/* Topo igual no PC e no celular: SCRIPTOR à esquerda;
            Novo livro e configurações/avatar à direita, na mesma linha. */}
        <div className="library-topbar">
          <div className="eyebrow">SCRIPTOR</div>
          <div className="library-actions">
            <button className="btn primary" onClick={newBookModal}><Plus size={17} strokeWidth={2} aria-hidden="true" /> Novo livro</button>
            <button className="icon-btn bordered tooltip-end" aria-label="Configurações e conta" data-tooltip="Configurações"
              onClick={() => setView({ kind: 'settings' })}>
              <AccountAvatar picture={driveAccount?.picture} small />
            </button>
          </div>
        </div>
        <div className="library-heading">
          <h1 className="library-title">Biblioteca</h1>
        </div>
        {books.length === 0 ? (
          <div className="empty-box">
            <BookOpen size={36} strokeWidth={1.6} aria-hidden="true" />
            <div className="empty-title">Nenhum projeto</div>
          </div>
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
                    {bookGenres(p.genres).label && <div className="book-genres">{bookGenres(p.genres).label}</div>}
                  </div>
                  <button className="mini-btn" aria-label={`Opções de ${p.title}`} data-tooltip="Opções"
                    onClick={(e) => { e.stopPropagation(); bookMenu(p); }}><MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" /></button>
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
      <div className="page trash-page">
        <div className="back-row">
          <button className="btn back-pill" aria-label="Voltar à biblioteca" onClick={() => setView({ kind: 'library' })}>
            <ArrowLeft size={17} strokeWidth={2} aria-hidden="true" /> <span className="back-pill-label">Biblioteca</span>
          </button>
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
            <Trash2 size={17} strokeWidth={2} aria-hidden="true" /> Limpar lixeira
          </button>
        </div>
        <h1 className="page-title-icon" style={{ fontSize: 34 }}><Trash2 size={29} strokeWidth={1.8} aria-hidden="true" /> Lixeira</h1>
        <p className="muted">{trashed.length} {trashed.length === 1 ? 'projeto excluído' : 'projetos excluídos'} · restauração disponível até a exclusão definitiva.</p>
        {trashed.length === 0 ? (
          <div className="empty-box">
            <span className="index-icon"><Trash2 size={20} strokeWidth={2} aria-hidden="true" /></span>
            <div className="empty-title">Lixeira vazia</div>
          </div>
        ) : (
          <div className="trash-grid">
          {trashed.map((p) => (
            <div key={p.id} className="list-row">
              {p.coverDataUrl
                ? <img className="trash-cover" src={p.coverDataUrl} alt="" />
                : <div className="trash-cover" style={{ background: 'linear-gradient(160deg,#232a33,#0e1116)', border: '1px solid var(--border)' }} />}
              <div className="row-main">
                <div className="row-title" title={p.title}>{p.title}</div>
                <div className="row-desc">Excluído {formatDateTime(p.deletedAt!)}</div>
              </div>
              <button className="mini-btn" aria-label={`Opções de ${p.title}`} data-tooltip="Opções"
                onClick={() =>
                  setOverlay(
                    <Sheet title={p.title} onClose={closeOverlay} items={[
                      { label: 'Restaurar livro', icon: RotateCcw, onClick: () => { setDrivePrefs((d) => ({ ...d, deletedProjectIds: d.deletedProjectIds.filter((id) => id !== p.id) })); updateProject(p.id, (x) => ({ ...x, deletedAt: null })); showToast('Livro restaurado.'); } },
                      {
                        label: 'Excluir definitivamente', icon: Trash2, danger: true,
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
                }><MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" /></button>
            </div>
          ))}
          </div>
        )}
      </div>
    );
  };

  const toastNode = toast ? <Toast message={toast} onDismiss={dismissToast} /> : null;
  if (view.kind === 'library') return <>{renderLibrary()}{overlay}{renderUpdateModal()}{toastNode}{tutorialNode}</>;
  if (view.kind === 'settings') return <>{renderSettings()}{overlay}{renderUpdateModal()}{toastNode}{tutorialNode}</>;
  if (view.kind === 'projectTrash') return <>{renderProjectTrash()}{overlay}{renderUpdateModal()}{toastNode}{tutorialNode}</>;
  if (!project) {
    return (
      <div className="page">
        <div className="empty">Livro não encontrado.</div>
        <p><button className="btn" onClick={() => setView({ kind: 'library' })}>Voltar à biblioteca</button></p>
      </div>
    );
  }

  return (
    <>
    <Workspace
      key={project.id}
      project={project}
      tab={tab}
      setTab={setTab}
      toolView={toolView}
      setToolView={setToolView}
      cardFilter={cardFilter}
      setCardFilter={setCardFilter}
      sceneId={lastPositions[project.id]?.sceneId}
      setSceneId={(id) => rememberScene(project.id, id)}
      initialCaret={lastPositions[project.id]?.caret ?? 0}
      onCaret={(sceneId, caret) => rememberCaret(project.id, sceneId, caret)}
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
      drive={{
        configured: Boolean(driveClientId),
        connected: driveConnected || drivePrefs.connected,
        syncing: driveSyncingUi,
        lastSyncAt: drivePrefs.lastSyncAt,
        autoSync: drivePrefs.autoSync,
        setAutoSync: (autoSync) => setDrivePrefs((d) => ({ ...d, autoSync })),
        connect: () => void syncDrive({ connect: true }),
        syncNow: () => void syncDrive({ connect: true }),
        disconnect: disconnectDrive,
      }}
      dismissToast={dismissToast}
    />
    {renderUpdateModal()}
    </>
  );
}

/**
 * Excluir livro: enquanto a exclusão (principalmente a do Google
 * Drive) acontece, mostra espera clara, trava o modal e desabilita
 * as ações para não repetir o toque.
 */
function DeleteBookModal(props: {
  project: Project;
  /** Opção do Drive só existe para quem está conectado/logado no Drive. */
  driveConnected: boolean;
  onClose: () => void;
  onDeleteLocal: () => void;
  onDeleteEverywhere: () => Promise<void>;
  /** Cancela o login do Drive em andamento; false se já excluindo. */
  onCancelDriveLogin: () => boolean;
}) {
  const [busy, setBusy] = useState<'local' | 'drive' | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const runDrive = async () => {
    setBusy('drive');
    setError('');
    try {
      await props.onDeleteEverywhere();
    } catch (e) {
      setError(isDriveLoginCancelled(e)
        ? 'Login cancelado: o livro não foi excluído. Você pode excluir só deste aparelho ou tentar de novo.'
        : e instanceof Error
          ? e.message
          : 'Não foi possível excluir do Google Drive. O livro foi mantido.');
      setBusy(null);
      setCancelling(false);
    }
  };
  return (
    <Modal title="Excluir livro" locked={busy !== null} onClose={props.onClose}>
      <p className="muted">
        "{props.project.title}" sai da biblioteca e fica na lixeira deste aparelho,
        de onde pode ser restaurado.{props.driveConnected ? ' Excluir também a cópia do Google Drive?' : ''}
      </p>
      {busy && (
        <p className="busy-line" aria-live="polite">
          <LoaderCircle className="spin" size={18} strokeWidth={2} aria-hidden="true" />
          {busy === 'drive'
            ? 'Excluindo do Google Drive… Se abrir o login do Google, conclua na aba do navegador — ou cancele aqui.'
            : 'Excluindo deste aparelho…'}
        </p>
      )}
      {error && <p className="muted" style={{ overflowWrap: 'anywhere' }}>{error}</p>}
      <div className="drive-conflict-actions">
        <button className="btn" disabled={busy !== null} onClick={() => {
          setBusy('local');
          props.onDeleteLocal();
        }}>{props.driveConnected ? 'Excluir só deste aparelho' : 'Excluir deste aparelho'}</button>
        {props.driveConnected && (
          <button className="btn danger" disabled={busy !== null} onClick={() => void runDrive()}>
            {busy === 'drive'
              ? <><LoaderCircle className="spin" size={16} strokeWidth={2} aria-hidden="true" /> Excluindo…</>
              : 'Excluir também do Google Drive'}
          </button>
        )}
        <button className="btn" disabled={busy === 'local'} onClick={() => {
          if (busy === 'drive') {
            // Esperando login: cancela e destrava. Se a exclusão já
            // começou, não há login para cancelar — avisa e aguarda.
            if (props.onCancelDriveLogin()) setCancelling(true);
            else setError('A exclusão já está acontecendo no Google Drive. Aguarde a conclusão.');
          } else {
            props.onClose();
          }
        }}>{busy === 'drive' ? (cancelling ? 'Cancelando…' : 'Cancelar espera') : 'Cancelar'}</button>
      </div>
    </Modal>
  );
}

interface DriveImportEntry {
  file: DriveBackupFile;
  title: string;
  author: string;
}

function DriveImportModal(props: {
  onClose: () => void;
  onCancelLogin: () => boolean;
  load: () => Promise<{ client: GoogleDriveClient; entries: DriveImportEntry[] }>;
  isLocal: (projectId: string) => boolean;
  onImport: (client: GoogleDriveClient, file: DriveBackupFile) => Promise<void>;
  onImportAll: (client: GoogleDriveClient, files: DriveBackupFile[]) => Promise<void>;
}) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [data, setData] = useState<{ client: GoogleDriveClient; entries: DriveImportEntry[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const loadRef = useRef(props.load);
  loadRef.current = props.load;

  const start = () => {
    setPhase('loading');
    loadRef.current()
      .then((result) => { setData(result); setPhase('ready'); })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Falha ao acessar o Google Drive.');
        setPhase('error');
      });
  };
  useEffect(start, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao importar do Google Drive.');
      setPhase('error');
    } finally { setBusy(false); }
  };

  return (
    <Modal title="Importar do Google Drive" onClose={props.onClose}>
      {phase === 'loading' && (
        <>
          <p className="muted">Conectando ao Google Drive… Se abrir o login do Google, conclua na aba do navegador — ou cancele aqui.</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => { props.onCancelLogin(); props.onClose(); }}>Cancelar</button>
          </div>
        </>
      )}
      {phase === 'error' && (
        <>
          <p className="muted" style={{ overflowWrap: 'anywhere' }}>{error}</p>
          <div className="modal-actions">
            <button className="btn" onClick={props.onClose}>Fechar</button>
            <button className="btn primary" onClick={start}>Tentar de novo</button>
          </div>
        </>
      )}
      {phase === 'ready' && data && (
        data.entries.length === 0 ? (
          <>
            <p className="muted">
              Nenhum livro na pasta Scriptor do Google Drive. Sincronize um
              livro em Ferramentas → Versões e backup para ele aparecer aqui.
            </p>
            <div className="modal-actions">
              <button className="btn primary" onClick={props.onClose}>Fechar</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">Livros na pasta Scriptor do Google Drive:</p>
            <div className="drive-import-list">
              {data.entries.map(({ file, title, author }) => (
                <div key={file.fileId} className="drive-import-row">
                  <div className="drive-import-main">
                    <div className="row-title" style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{title}</div>
                    <div className="row-desc">
                      {author ? `${author} · ` : ''}Atualizado {formatDateTime(file.modifiedTime)}
                      {props.isLocal(file.projectId) ? ' · Já está na biblioteca' : ''}
                    </div>
                  </div>
                  <button className="btn" disabled={busy}
                    onClick={() => void run(() => props.onImport(data.client, file))}>
                    <CloudDownload size={16} strokeWidth={2} aria-hidden="true" /> Importar
                  </button>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={props.onClose}>Cancelar</button>
              <button className="btn primary" disabled={busy}
                onClick={() => void run(() => props.onImportAll(data.client, data.entries.map((e) => e.file)))}>
                {busy ? 'Importando…' : 'Importar todos'}
              </button>
            </div>
          </>
        )
      )}
    </Modal>
  );
}

export interface DriveUi {
  configured: boolean;
  connected: boolean;
  syncing: boolean;
  lastSyncAt: string | null;
  autoSync: boolean;
  setAutoSync: (value: boolean) => void;
  connect: () => void;
  syncNow: () => void;
  disconnect: () => void;
}

interface WorkspaceProps {
  project: Project;
  tab: Tab; setTab: (t: Tab) => void;
  toolView: ToolView; setToolView: (t: ToolView) => void;
  cardFilter: CardType | null; setCardFilter: (c: CardType | null) => void;
  sceneId?: string; setSceneId: (id: string) => void;
  /** Cursor guardado da última vez neste livro (0 = começo da cena). */
  initialCaret: number;
  onCaret: (sceneId: string, caret: number) => void;
  savedAt: string;
  focusMode: boolean; setFocusMode: (f: boolean) => void;
  update: (fn: (p: Project) => Project) => void;
  setOverlay: (n: ReactNode) => void; closeOverlay: () => void;
  showToast: (m: string) => void;
  pickFile: (accept: string, onFile: (f: File) => void) => void;
  importBackupFile: (f: File) => void;
  theme: string; toggleTheme: () => void;
  back: () => void;
  overlay: ReactNode; toast: string; dismissToast: () => void;
  drive: DriveUi;
}

function Workspace(props: WorkspaceProps) {
  const { project: p, update, setOverlay, closeOverlay, showToast } = props;
  const [panelOpen, setPanelOpen] = useState(true);
  const scenes = p.nodes.filter((n) => n.type === 'scene');
  // Reabre onde parou; cena excluída volta à primeira na ordem de leitura.
  const scene = resolveLastScene(p.nodes, props.sceneId);
  const editorRef = useRef<HTMLDivElement>(null);
  const [cardQuery, setCardQuery] = useState('');
  /* Marcações de revisão (0.7.0) */
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number; quote: string } | null>(null);
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const sceneIds = new Set(p.nodes.filter((n) => n.type === 'scene').map((n) => n.id));
  const pendingMarks = pendingReviewMarks(p).filter((m) => sceneIds.has(m.sceneId));
  const sceneMarks = scene ? pendingMarks.filter((m) => m.sceneId === scene.id) : [];

  /* Ferramentas de escrita (0.8.0): sprint, análise e leitura em voz alta.
     O estado fica no Workspace para o sprint continuar enquanto escreve
     e a leitura não reiniciar ao trocar de painel. */
  const [sprint, setSprint] = useState<{
    running: boolean; totalSec: number; remainingSec: number; goal: number; startWords: number;
  } | null>(null);
  const [sprintMinutes, setSprintMinutes] = useState(25);
  const [nameStyle, setNameStyle] = useState<NameStyle>('fantasia');
  const [generatedNames, setGeneratedNames] = useState<string[]>(() => generateNames('fantasia'));
  const [interviewCardId, setInterviewCardId] = useState('');
  const [promiseTitle, setPromiseTitle] = useState('');
  const [glossaryTerm, setGlossaryTerm] = useState('');
  const [glossaryDef, setGlossaryDef] = useState('');
  const [researchTitle, setResearchTitle] = useState('');
  const [researchUrl, setResearchUrl] = useState('');
  const [sprintGoal, setSprintGoal] = useState(500);
  const sprintWords = sprint ? Math.max(0, projectWordCount(p) - sprint.startWords) : 0;
  useEffect(() => {
    if (!sprint?.running) return;
    const timer = window.setInterval(() => {
      setSprint((cur) => {
        if (!cur?.running) return cur;
        const remainingSec = cur.remainingSec - 1;
        if (remainingSec > 0) return { ...cur, remainingSec };
        window.setTimeout(() => showToast('Sprint concluído. Bom trabalho.'), 0);
        return { ...cur, running: false, remainingSec: 0 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sprint?.running]);
  const startSprint = () => {
    setSprint({
      running: true, totalSec: sprintMinutes * 60, remainingSec: sprintMinutes * 60,
      goal: sprintGoal, startWords: projectWordCount(p),
    });
    props.setTab('editor');
    showToast(`Sprint de ${sprintMinutes} min iniciado.`);
  };
  const [analysisScope, setAnalysisScope] = useState<'cena' | 'livro'>('livro');
  const [ttsState, setTtsState] = useState<'parado' | 'lendo' | 'pausado'>('parado');
  const [ttsRate, setTtsRate] = useState(1);
  const [ttsParagraph, setTtsParagraph] = useState(0);
  const ttsToken = useRef(0);
  const stopReading = () => {
    ttsToken.current++;
    try { window.speechSynthesis?.cancel(); } catch { /* sem voz no aparelho */ }
    setTtsState('parado');
    setTtsParagraph(0);
  };
  useEffect(() => () => {
    ttsToken.current++;
    try { window.speechSynthesis?.cancel(); } catch { /* idem */ }
  }, []);
  const startReading = () => {
    if (!scene || !('speechSynthesis' in window)) {
      showToast('Leitura em voz alta não disponível neste aparelho.');
      return;
    }
    const paragraphs = htmlToText(scene.content).split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
    if (paragraphs.length === 0) { showToast('A cena está vazia.'); return; }
    stopReading();
    const token = ++ttsToken.current;
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith('pt-br'))
      ?? voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
    setTtsState('lendo');
    const speakFrom = (index: number) => {
      if (ttsToken.current !== token) return;
      if (index >= paragraphs.length) { setTtsState('parado'); setTtsParagraph(0); return; }
      setTtsParagraph(index);
      const utterance = new SpeechSynthesisUtterance(paragraphs[index]);
      utterance.lang = voice?.lang ?? 'pt-BR';
      if (voice) utterance.voice = voice;
      utterance.rate = ttsRate;
      utterance.onend = () => speakFrom(index + 1);
      utterance.onerror = () => { if (ttsToken.current === token) setTtsState('parado'); };
      window.speechSynthesis.speak(utterance);
    };
    speakFrom(0);
  };
  const goScene = (sceneId: string) => {
    props.setSceneId(sceneId);
    props.setTab('editor');
  };

  useEffect(() => {
    // Recarrega ao trocar de cena e ao voltar para a aba Editor. Só aplica
    // se o conteúdo salvo difere do que está na tela: digitar salva o
    // próprio innerHTML, então voltar de Fichas/Ferramentas não reinicia
    // o cursor nem apaga o texto exibido.
    const el = editorRef.current;
    if (!el || !scene) return;
    const html = scene.content || '<p></p>';
    if (stripReviewMarks(el.innerHTML) !== html) el.innerHTML = html;
    applyReviewHighlights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id, props.tab, p.reviewMarks]);

  /* Última posição (0.11.0): guarda cena e cursor enquanto escreve e,
     ao abrir o livro, recoloca o cursor onde parou (sem focar, para
     não abrir o teclado no celular). */
  const restoredCaret = useRef(false);
  useEffect(() => {
    if (scene && props.sceneId !== scene.id) props.setSceneId(scene.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);
  useEffect(() => {
    const el = editorRef.current;
    if (!el || !scene || restoredCaret.current) return;
    restoredCaret.current = true;
    if (props.initialCaret <= 0 || props.sceneId !== scene.id) return;
    try {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let remaining = props.initialCaret;
      let node = walker.nextNode();
      while (node && remaining > (node.textContent?.length ?? 0)) {
        remaining -= node.textContent?.length ?? 0;
        node = walker.nextNode();
      }
      if (!node) return;
      const range = document.createRange();
      range.setStart(node, Math.min(remaining, node.textContent?.length ?? 0));
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      node.parentElement?.scrollIntoView({ block: 'center' });
    } catch { /* cursor fica no começo da cena */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);
  useEffect(() => {
    let timer: number | undefined;
    const onSelection = () => {
      const el = editorRef.current;
      const sel = window.getSelection();
      if (!el || !scene || !sel?.anchorNode || !el.contains(sel.anchorNode)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        try {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.setEnd(sel.anchorNode!, sel.anchorOffset);
          props.onCaret(scene.id, range.toString().length);
        } catch { /* seleção fora do editor */ }
      }, 400);
    };
    document.addEventListener('selectionchange', onSelection);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelection);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);

  const saveEditor = () => {
    if (!scene || !editorRef.current) return;
    // O destaque <mark> é só visual: nunca entra no texto salvo/exportado.
    const html = stripReviewMarks(editorRef.current.innerHTML);
    const added = countWords(html) - countWords(scene.content);
    update((proj) => ({
      ...proj,
      nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, content: html } : n)),
      writingDays: recordWriting(proj.writingDays, added),
    }));
  };

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    saveEditor();
  };

  /** Desenha os destaques das marcações pendentes da cena atual. */
  const applyReviewHighlights = () => {
    const root = editorRef.current;
    if (!root || !scene) return;
    root.querySelectorAll('mark.review-mark').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    });
    const plain = root.textContent ?? '';
    const ranges = sceneMarks
      .map((mark) => ({ mark, range: findReviewRange(plain, mark) }))
      .filter((x): x is { mark: ReviewMark; range: [number, number] } => x.range !== null)
      .sort((a, b) => b.range[0] - a.range[0]);
    for (const { mark, range } of ranges) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const segments: { node: Text; from: number; to: number }[] = [];
      let offset = 0;
      let node = walker.nextNode() as Text | null;
      while (node) {
        const len = node.data.length;
        const from = Math.max(range[0], offset);
        const to = Math.min(range[1], offset + len);
        if (from < to) segments.push({ node, from: from - offset, to: to - offset });
        offset += len;
        node = walker.nextNode() as Text | null;
      }
      for (const seg of segments.reverse()) {
        const target = seg.from > 0 ? seg.node.splitText(seg.from) : seg.node;
        if (seg.to - seg.from < target.data.length) target.splitText(seg.to - seg.from);
        const el = document.createElement('mark');
        el.className = `review-mark${mark.id === activeMarkId ? ' active' : ''}`;
        el.dataset.markId = mark.id;
        el.title = mark.note ? `Revisão: ${mark.note}` : 'Marcado para revisão';
        target.parentNode?.insertBefore(el, target);
        el.appendChild(target);
      }
    }
  };

  const readSelection = () => {
    const root = editorRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.isCollapsed || !sel.anchorNode || !sel.focusNode
      || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) {
      setSelectionRange(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const pre = range.cloneRange();
    pre.selectNodeContents(root);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    const quote = range.toString();
    if (!quote.trim()) { setSelectionRange(null); return; }
    setSelectionRange({ start, end: start + quote.length, quote });
  };

  const markSelectionModal = () => {
    if (!scene || !selectionRange) return;
    const { start, end } = selectionRange;
    let note = '';
    setOverlay(
      <Modal title="Marcar para revisão" onClose={closeOverlay}>
        <blockquote className="review-quote">{selectionRange.quote}</blockquote>
        <label>Nota (opcional)</label>
        <input autoFocus placeholder="O que rever neste trecho" onChange={(e) => (note = e.target.value)} />
        <div className="modal-actions">
          <button className="btn" onClick={closeOverlay}>Cancelar</button>
          <button className="btn primary" onClick={() => {
            const mark = createReviewMark(scene.id, editorRef.current?.textContent ?? '', start, end, note);
            closeOverlay();
            if (!mark) return;
            update((proj) => ({ ...proj, reviewMarks: [...(proj.reviewMarks ?? []), mark] }));
            setActiveMarkId(mark.id);
            setSelectionRange(null);
            window.getSelection()?.removeAllRanges();
            showToast('Trecho marcado para revisão.');
          }}>Marcar</button>
        </div>
      </Modal>,
    );
  };

  const updateMark = (id: string, fn: (m: ReviewMark) => ReviewMark) =>
    update((proj) => ({ ...proj, reviewMarks: (proj.reviewMarks ?? []).map((m) => (m.id === id ? fn(m) : m)) }));
  const removeMark = (id: string) =>
    update((proj) => ({ ...proj, reviewMarks: (proj.reviewMarks ?? []).filter((m) => m.id !== id) }));

  const goToMark = (mark: ReviewMark) => {
    setActiveMarkId(mark.id);
    props.setSceneId(mark.sceneId);
    props.setTab('editor');
    window.setTimeout(() => {
      const el = editorRef.current?.querySelector(`mark.review-mark[data-mark-id="${mark.id}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.classList.add('flash');
      window.setTimeout(() => el?.classList.remove('flash'), 1600);
    }, 120);
  };
  const stepMark = (dir: -1 | 1) => {
    if (pendingMarks.length === 0) return;
    const idx = pendingMarks.findIndex((m) => m.id === activeMarkId);
    const next = pendingMarks[(idx + dir + pendingMarks.length) % pendingMarks.length]
      ?? pendingMarks[dir === 1 ? 0 : pendingMarks.length - 1];
    if (next) goToMark(next);
  };

  const markSheet = (mark: ReviewMark) => {
    const sceneTitle = p.nodes.find((n) => n.id === mark.sceneId)?.title ?? 'Cena';
    setOverlay(
      <Sheet title="Marcação de revisão" onClose={closeOverlay}>
        <div className="review-sheet-meta">{sceneTitle}</div>
        <blockquote className="review-quote">{mark.quote}</blockquote>
        {mark.note && <p className="review-note">{mark.note}</p>}
        <button className="sheet-item" onClick={() => { closeOverlay(); stepMark(-1); }}>
          <ChevronUp className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Marcação anterior
        </button>
        <button className="sheet-item" onClick={() => { closeOverlay(); stepMark(1); }}>
          <ChevronDown className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Próxima marcação
        </button>
        <button className="sheet-item" onClick={() => {
          closeOverlay();
          updateMark(mark.id, (m) => ({ ...m, resolvedAt: nowIso() }));
          showToast('Marcação resolvida.');
        }}>
          <Check className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Resolver marcação
        </button>
        <button className="sheet-item danger" onClick={() => {
          closeOverlay();
          removeMark(mark.id);
          showToast('Marcação removida.');
        }}>
          <Trash2 className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Remover marcação
        </button>
      </Sheet>,
    );
  };

  const openReview = () => {
    if (window.innerWidth >= 900) props.setToolView('revisao');
    else { props.setTab('ferramentas'); props.setToolView('revisao'); }
  };

  const renderReview = () => {
    const resolved = (p.reviewMarks ?? []).filter((m) => m.resolvedAt && sceneIds.has(m.sceneId));
    return (
      <div className="content-page review-page">
        <div className="back-row">
          <button className="icon-btn" aria-label="Voltar a Ferramentas" data-tooltip="Voltar" onClick={() => props.setToolView('indice')}>
            <ArrowLeft size={19} strokeWidth={2} aria-hidden="true" />
          </button>
          <h2 style={{ fontSize: 22, flex: 1 }}>Revisão</h2>
          <span className="count-badge">{pendingMarks.length}</span>
        </div>
        <p className="muted small review-intro">
          Selecione um trecho no editor e toque em “Marcar para revisão”. As marcações ficam
          destacadas no texto e salvas no livro, no backup e na sincronização.
        </p>
        {pendingMarks.length > 0 && (
          <div className="review-nav">
            <button className="btn" onClick={() => stepMark(-1)}>
              <ChevronUp size={16} strokeWidth={2} aria-hidden="true" /> Anterior
            </button>
            <button className="btn" onClick={() => stepMark(1)}>
              Próxima <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        )}
        {pendingMarks.length === 0 ? (
          <div className="empty">Nenhuma marcação pendente.</div>
        ) : pendingMarks.map((mark) => {
          const markScene = p.nodes.find((n) => n.id === mark.sceneId);
          const located = markScene ? findReviewRange(markScene.content.replace(/<[^>]+>/g, ''), mark) !== null : false;
          return (
            <div key={mark.id} className={`list-row review-row${mark.id === activeMarkId ? ' active' : ''}`}>
              <span className="index-icon" aria-hidden="true"><Highlighter size={19} strokeWidth={2} /></span>
              <button className="row-main review-main" onClick={() => goToMark(mark)}>
                <span className="row-title review-quote-text">{mark.quote}</span>
                <span className="row-desc">
                  {markScene?.title ?? 'Cena'}{mark.note ? ` · ${mark.note}` : ''}
                  {!located ? ' · trecho não localizado no texto atual' : ''}
                </span>
              </button>
              <button className="mini-btn" aria-label="Resolver marcação" data-tooltip="Resolver"
                onClick={() => { updateMark(mark.id, (m) => ({ ...m, resolvedAt: nowIso() })); showToast('Marcação resolvida.'); }}>
                <Check size={18} strokeWidth={2} aria-hidden="true" />
              </button>
              <button className="mini-btn" aria-label="Remover marcação" data-tooltip="Remover"
                onClick={() => { removeMark(mark.id); showToast('Marcação removida.'); }}>
                <Trash2 size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          );
        })}
        {resolved.length > 0 && (
          <>
            <div className="group-label">Resolvidas</div>
            {resolved.map((mark) => (
              <div key={mark.id} className="list-row review-row resolved">
                <span className="index-icon" aria-hidden="true"><Check size={19} strokeWidth={2} /></span>
                <button className="row-main review-main" onClick={() => goToMark(mark)}>
                  <span className="row-title review-quote-text">{mark.quote}</span>
                  <span className="row-desc">{p.nodes.find((n) => n.id === mark.sceneId)?.title ?? 'Cena'}</span>
                </button>
                <button className="btn chip-btn" onClick={() => updateMark(mark.id, (m) => ({ ...m, resolvedAt: undefined }))}>
                  Reabrir
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    );
  };

  const [currentAlign, setCurrentAlign] = useState<'left' | 'center' | 'right'>('left');
  const detectAlign = () => {
    const sel = window.getSelection();
    const root = editorRef.current;
    if (!sel || !root || !sel.anchorNode || !root.contains(sel.anchorNode)) return;
    let el = sel.anchorNode instanceof HTMLElement
      ? sel.anchorNode
      : sel.anchorNode.parentElement;
    while (el && el !== root && !['P', 'BLOCKQUOTE', 'H1', 'H2', 'H3'].includes(el.tagName)) {
      el = el.parentElement;
    }
    const value = el && el !== root
      ? (el.style.textAlign || window.getComputedStyle(el).textAlign)
      : 'left';
    setCurrentAlign(value === 'center' || value === 'right' ? value : 'left');
  };
  useEffect(() => {
    const onSelection = () => { detectAlign(); readSelection(); };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene?.id]);

  const align = (value: 'left' | 'center' | 'right') => {
    setCurrentAlign(value);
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
    const main = bookGenres(p.genres).main;
    const labels = {
      part: 'Nova parte',
      chapter: `Novo ${main.chapterLabel.toLowerCase()}`,
      scene: `Nova ${main.sceneLabel.toLowerCase()}`,
      page: 'Nova página',
    };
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

  const addNamedChapter = (title: string) => {
    const siblings = p.nodes.filter((n) => n.parentId === null);
    const chapter: BookNode = {
      id: uid(), parentId: null, type: 'chapter', title, content: '', status: 'rascunho',
      order: siblings.length ? Math.max(...siblings.map((x) => x.order)) + 1 : 0,
    };
    const sceneNode: BookNode = {
      id: uid(), parentId: chapter.id, type: 'scene', title: 'Cena 1',
      content: '<p></p>', status: 'rascunho', order: 0,
    };
    update((proj) => ({ ...proj, nodes: [...proj.nodes, chapter, sceneNode] }));
    props.setSceneId(sceneNode.id);
    props.setTab('editor');
  };

  /* Páginas do livro (0.12.0): dedicatória, sumário, sobre o autor… */
  const addPageSheet = () =>
    setOverlay(
      <Sheet title="Nova página do livro" onClose={closeOverlay}
        items={BOOK_PAGES.map((spec) => ({
          label: spec.label,
          detail: spec.hint,
          icon: Book,
          onClick: () => {
            const existing = p.nodes.find((n) => n.type === 'page' && n.pageKind === spec.id);
            if (existing) {
              props.setSceneId(existing.id);
              props.setTab('editor');
              showToast(`A página ${spec.label} já existe no livro.`);
              return;
            }
            const node = createBookPage(p, spec.id, uid);
            update((proj) => ({ ...proj, nodes: [...proj.nodes, node] }));
            props.setSceneId(node.id);
            props.setTab('editor');
          },
        }))} />,
    );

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
        ...(node.type === 'chapter' || node.type === 'part'
          ? [{ label: 'Nova cena aqui', icon: Plus, onClick: () => addNode('scene', node.id) }]
          : []),
        ...(node.type === 'page' && node.pageKind === 'sumario'
          ? [{
            label: 'Atualizar sumário', icon: RefreshCw,
            onClick: () => {
              update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === node.id ? { ...n, content: tocHtml(proj) } : n)),
              }));
              props.setSceneId(node.id);
              showToast('Sumário atualizado a partir da estrutura.');
            },
          }]
          : []),
        ...(node.type === 'part'
          ? [{ label: 'Novo capítulo aqui', icon: Plus, onClick: () => addNode('chapter', node.id) }]
          : []),
        {
          label: 'Renomear', icon: Pencil,
          onClick: () => promptModal('Renomear', 'Nome', node.title, (title) => {
            if (title) update((proj) => ({ ...proj, nodes: proj.nodes.map((n) => (n.id === node.id ? { ...n, title } : n)) }));
          }),
        },
        ...(node.type === 'scene'
          ? [{
            label: 'Duplicar cena', icon: Copy,
            onClick: () => {
              const dup = duplicateSceneNodes(p, node.id);
              if (!dup) return;
              update((proj) => ({
                ...proj,
                nodes: [...proj.nodes.map((n) => { const r = dup.renumberedSiblings.find((x) => x.id === n.id); return r ? { ...n, order: r.order } : n; }), ...dup.nodes],
              }));
              props.setSceneId(dup.newSceneId);
              showToast('Cena duplicada.');
            },
          }]
          : []),
        ...(node.type === 'chapter' || node.type === 'part'
          ? [{
            label: 'Exportar capítulo (.txt)', icon: Download,
            onClick: () => {
              const ex = exportChapterText(p, node.id);
              if (ex) downloadFile(`${ex.fileNameBase}.txt`, ex.txt, 'text/plain;charset=utf-8');
            },
          }]
          : []),
        { label: 'Mover para cima', icon: ArrowUp, onClick: () => moveNode(node, -1) },
        { label: 'Mover para baixo', icon: ArrowDown, onClick: () => moveNode(node, 1) },
        { label: 'Mover para a lixeira', icon: Trash2, danger: true, onClick: () => deleteNode(node) },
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
        <h2 className="panel-title">Estrutura</h2>
        <span className="muted small">{projectWordCount(p)} palavras</span>
        <button className="icon-btn" aria-label="Adicionar à estrutura" data-tooltip="Adicionar"
          onClick={() =>
            setOverlay(
              <Sheet title="Adicionar" onClose={closeOverlay} items={[
                { label: 'Nova parte', icon: Plus, onClick: () => addNode('part', null) },
                { label: `Novo ${bookGenres(p.genres).main.chapterLabel.toLowerCase()}`, icon: Plus, onClick: () => addNode('chapter', null) },
                { label: `Nova ${bookGenres(p.genres).main.sceneLabel.toLowerCase()}`, icon: Plus, onClick: () => addNode('scene', null) },
                { label: 'Nova página do livro', detail: 'Dedicatória, sumário, sobre o autor…', icon: Book, onClick: addPageSheet },
              ]} />,
            )
          }><Plus size={20} strokeWidth={1.9} aria-hidden="true" /></button>
      </div>
      {orderedNodes(p.nodes).map((node) => (
        <div key={node.id} className={`tree-row tree-${node.type}${scene?.id === node.id ? ' selected' : ''}`}
          style={{ paddingLeft: 8 + depthOf(node) * 14 }}>
          <span className={`tree-type-icon tree-${node.type}`} aria-hidden="true">
            {node.type === 'page' ? <Book size={15} strokeWidth={2} />
              : node.type === 'part' ? <Layers size={15} strokeWidth={2} />
              : node.type === 'chapter'
                ? (/^(prólogo|epílogo)/i.test(node.title)
                  ? <Bookmark size={15} strokeWidth={2} />
                  : <BookOpen size={15} strokeWidth={2} />)
                : <FileText size={15} strokeWidth={2} />}
          </span>
          <button className="row-title" style={{ background: 'none', border: 'none', color: 'inherit', textAlign: 'left', padding: 0, font: 'inherit' }}
            onClick={() => {
              if (node.type === 'scene' || node.type === 'page') {
                props.setSceneId(node.id); props.setTab('editor');
              }
            }}>
            {node.title}
          </button>
          {node.type === 'scene' && <span className={`status-dot ${node.status}`} title={STATUS_LABELS[node.status]} />}
          <span className="row-actions">
            <button className="mini-btn" aria-label={`Opções de ${node.title}`} onClick={() => nodeMenu(node)}><MoreHorizontal size={20} strokeWidth={1.9} aria-hidden="true" /></button>
          </span>
        </div>
      ))}
      {p.nodes.length === 0 && <div className="empty">Estrutura vazia.</div>}
      <div className="structure-footer">
        <button className="btn" onClick={() => addNode('chapter', null)}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" /> {bookGenres(p.genres).main.chapterLabel}
        </button>
        <button className="icon-btn" aria-label="Adicionar à estrutura" data-tooltip="Adicionar"
          onClick={() =>
            setOverlay(
              <Sheet title="Adicionar" onClose={closeOverlay} items={[
                { label: 'Nova parte', icon: Layers, onClick: () => addNode('part', null) },
                { label: 'Novo capítulo', icon: BookOpen, onClick: () => addNode('chapter', null) },
                { label: 'Prólogo', icon: Bookmark, onClick: () => addNamedChapter('Prólogo') },
                { label: 'Epílogo', icon: Bookmark, onClick: () => addNamedChapter('Epílogo') },
                { label: 'Nova página do livro', detail: 'Dedicatória, sumário, sobre o autor…', icon: Book, onClick: addPageSheet },
              ]} />,
            )
          }><MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" /></button>
      </div>
    </div>
  );

  /* ---------- Editor ---------- */

  const setSceneStatus = (status: SceneStatus) => {
    if (!scene) return;
    update((proj) => ({ ...proj, nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, status } : n)) }));
  };
  const setFontSize = (delta: number) =>
    update((proj) => ({
      ...proj,
      settings: { ...proj.settings, fontSize: Math.min(26, Math.max(14, proj.settings.fontSize + delta)) },
    }));
  const goTool = (tool: ToolView) => { props.setTab('ferramentas'); props.setToolView(tool); };

  /* -------- Ferramentas de escrita (0.8.0) -------- */

  const toolBack = (title: string) => (
    <div className="back-row">
      <button className="icon-btn" aria-label="Voltar a Ferramentas" data-tooltip="Voltar"
        onClick={() => props.setToolView('indice')}>
        <ArrowLeft size={19} strokeWidth={2} aria-hidden="true" />
      </button>
      <h2 style={{ fontSize: 22, flex: 1 }}>{title}</h2>
    </div>
  );

  const renderStats = () => {
    const stats = writingStats(p.writingDays);
    const goal = p.settings.dailyGoal ?? 0;
    const goalPct = goal > 0 ? Math.min(100, Math.round((stats.todayWords / goal) * 100)) : 0;
    const maxDay = Math.max(goal, ...stats.lastDays.map((d) => d.words), 1);
    const chapters = orderedNodes(p.nodes).filter((n) => n.type === 'chapter');
    const chapterWords = (chapterId: string) => p.nodes
      .filter((n) => n.type === 'scene' && n.parentId === chapterId)
      .reduce((sum, n) => sum + countWords(n.content), 0);
    const statusCounts = STATUS_OPTIONS.map((status) => ({
      status,
      count: scenes.filter((n) => (n.status === 'final' ? 'pronto' : n.status) === status).length,
    }));
    return (
      <div className="content-page">
        {toolBack('Estatísticas')}
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-value">{stats.todayWords.toLocaleString('pt-BR')}</span>
            <span className="stat-label">palavras hoje</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{projectWordCount(p).toLocaleString('pt-BR')}</span>
            <span className="stat-label">palavras no livro</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{stats.streak}</span>
            <span className="stat-label">{stats.streak === 1 ? 'dia seguido' : 'dias seguidos'}</span>
          </div>
          <div className="stat-card">
            <span className="stat-value">{stats.averagePerActiveDay.toLocaleString('pt-BR')}</span>
            <span className="stat-label">média por dia ativo</span>
          </div>
        </div>
        <div className="group-label">Meta diária</div>
        {goal > 0 ? (
          <>
            <div className="progress-track" role="progressbar" aria-valuenow={goalPct} aria-valuemin={0} aria-valuemax={100}
              aria-label={`Meta diária: ${goalPct}%`}>
              <div className="progress-fill" style={{ width: `${goalPct}%` }} />
            </div>
            <p className="muted small">
              {stats.todayWords.toLocaleString('pt-BR')} de {goal.toLocaleString('pt-BR')} palavras ({goalPct}%)
              {goalPct >= 100 ? ' · meta alcançada' : ''}
            </p>
          </>
        ) : (
          <p className="muted small">Sem meta definida. Defina uma meta diária de palavras:</p>
        )}
        <div className="goal-row">
          {[250, 500, 1000, 2000].map((value) => (
            <button key={value} className={`btn chip-btn${goal === value ? ' primary' : ''}`}
              onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, dailyGoal: value } }))}>
              {value.toLocaleString('pt-BR')}
            </button>
          ))}
          {goal > 0 && (
            <button className="btn chip-btn"
              onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, dailyGoal: undefined } }))}>
              Sem meta
            </button>
          )}
        </div>
        <div className="group-label">Últimos 14 dias</div>
        <div className="day-bars" aria-label="Palavras por dia nos últimos 14 dias">
          {stats.lastDays.map((day) => (
            <div key={day.date} className="day-bar-wrap" title={`${day.date}: ${day.words} palavras`}>
              <div className="day-bar" style={{ height: `${Math.max(3, Math.round((day.words / maxDay) * 100))}%` }} />
              <span className="day-bar-label">{Number(day.date.slice(8, 10))}</span>
            </div>
          ))}
        </div>
        {stats.bestDay && (
          <p className="muted small">
            Melhor dia: {stats.bestDay.words.toLocaleString('pt-BR')} palavras · {stats.activeDays} dia(s) de escrita registrados
          </p>
        )}
        <div className="group-label">Calendário de escrita</div>
        <div className="writing-calendar" aria-label="Calendário de escrita das últimas 17 semanas">
          {writingCalendar(p).map((day) => (
            <span key={day.date} className={`calendar-day level-${day.level}`}
              title={`${day.date.split('-').reverse().join('/')}: ${day.words.toLocaleString('pt-BR')} palavras`} />
          ))}
        </div>
        <p className="muted small">Cada quadrado é um dia; quanto mais forte a cor, mais palavras.</p>
        <div className="group-label">Cenas por status</div>
        <div className="goal-row">
          {statusCounts.map(({ status, count }) => (
            <span key={status} className="scene-chip">
              <span className={`status-dot ${status}`} aria-hidden="true" /> {STATUS_LABELS[status]} · {count}
            </span>
          ))}
        </div>
        {chapters.length > 0 && (
          <>
            <div className="group-label">Palavras por capítulo</div>
            {chapters.map((chapter) => (
              <div key={chapter.id} className="list-row">
                <span className="index-icon" aria-hidden="true"><BookOpen size={18} strokeWidth={2} /></span>
                <span className="row-main"><span className="row-title">{chapter.title}</span></span>
                <span className="count-badge">{chapterWords(chapter.id).toLocaleString('pt-BR')}</span>
              </div>
            ))}
          </>
        )}
      </div>
    );
  };

  const formatClock = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const renderSprint = () => {
    const pct = sprint && sprint.goal > 0
      ? Math.min(100, Math.round((sprintWords / sprint.goal) * 100)) : 0;
    return (
      <div className="content-page">
        {toolBack('Sprint de escrita')}
        <p className="muted small">
          Sessão cronometrada com meta de palavras. Ao iniciar, o editor abre e a
          faixa do sprint acompanha o tempo e o progresso enquanto escreve.
        </p>
        {!sprint ? (
          <>
            <div className="group-label">Duração</div>
            <div className="goal-row">
              {[10, 15, 25, 50].map((minutes) => (
                <button key={minutes} className={`btn chip-btn${sprintMinutes === minutes ? ' primary' : ''}`}
                  onClick={() => setSprintMinutes(minutes)}>{minutes} min</button>
              ))}
            </div>
            <div className="group-label">Meta da sessão</div>
            <div className="goal-row">
              {[200, 300, 500, 800, 1000].map((words) => (
                <button key={words} className={`btn chip-btn${sprintGoal === words ? ' primary' : ''}`}
                  onClick={() => setSprintGoal(words)}>{words} palavras</button>
              ))}
            </div>
            <p style={{ marginTop: 18 }}>
              <button className="btn primary" onClick={startSprint}>
                <Play size={16} strokeWidth={2} aria-hidden="true" /> Iniciar sprint
              </button>
            </p>
          </>
        ) : (
          <>
            <div className="sprint-clock" aria-live="polite">{formatClock(sprint.remainingSec)}</div>
            <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
              aria-label={`Sprint: ${pct}% da meta`}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <p className="muted small">
              {sprintWords.toLocaleString('pt-BR')} de {sprint.goal.toLocaleString('pt-BR')} palavras ({pct}%)
              {sprint.remainingSec === 0 ? ' · tempo concluído' : sprint.running ? ' · em andamento' : ' · pausado'}
            </p>
            <div className="goal-row">
              {sprint.remainingSec > 0 && (
                <button className="btn" onClick={() => setSprint((cur) => cur ? { ...cur, running: !cur.running } : cur)}>
                  {sprint.running
                    ? <><Pause size={15} strokeWidth={2} aria-hidden="true" /> Pausar</>
                    : <><Play size={15} strokeWidth={2} aria-hidden="true" /> Continuar</>}
                </button>
              )}
              <button className="btn" onClick={() => props.setTab('editor')}>
                <PenLine size={15} strokeWidth={2} aria-hidden="true" /> Ir ao editor
              </button>
              <button className="btn danger" onClick={() => {
                showToast(`Sprint encerrado: ${sprintWords.toLocaleString('pt-BR')} palavras.`);
                setSprint(null);
              }}>
                <Square size={15} strokeWidth={2} aria-hidden="true" /> Encerrar
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const renderAnalysis = () => {
    const targetScenes = analysisScope === 'cena' && scene ? [scene] : scenes;
    const analysis = analyzeText(targetScenes);
    const maxWordCount = analysis.repeatedWords[0]?.count ?? 1;
    const findings = analysis.repeatedWords.length + analysis.repeatedPhrases.length + analysis.longSentences.length;
    const emptyLine = (text: string) => (
      <p className="analysis-empty"><Check size={15} strokeWidth={2} aria-hidden="true" /> {text}</p>
    );
    return (
      <div className="content-page analysis-page">
        {toolBack('Análise de texto')}
        <div className="segmented analysis-scope" role="group" aria-label="Alcance da análise">
          <button className={analysisScope === 'cena' ? 'active' : ''} aria-pressed={analysisScope === 'cena'}
            onClick={() => setAnalysisScope('cena')}>Cena atual</button>
          <button className={analysisScope === 'livro' ? 'active' : ''} aria-pressed={analysisScope === 'livro'}
            onClick={() => setAnalysisScope('livro')}>Livro inteiro</button>
        </div>

        <div className="analysis-stats" aria-label="Resumo da análise">
          <div className="analysis-stat">
            <strong>{analysis.totalWords.toLocaleString('pt-BR')}</strong><span>palavras</span>
          </div>
          <div className="analysis-stat">
            <strong>{analysis.sentences.toLocaleString('pt-BR')}</strong><span>frases</span>
          </div>
          <div className="analysis-stat">
            <strong>{analysis.averageSentenceWords.toLocaleString('pt-BR')}</strong><span>palavras por frase</span>
          </div>
          <div className="analysis-stat">
            <strong>{findings}</strong><span>{findings === 1 ? 'ponto para rever' : 'pontos para rever'}</span>
          </div>
        </div>

        <div className="analysis-grid">
          <section className="analysis-card" aria-label="Palavras mais repetidas">
            <div className="analysis-card-head">
              <Repeat size={17} strokeWidth={2} aria-hidden="true" />
              <h3>Palavras repetidas</h3>
              <span className="count-badge">{analysis.repeatedWords.length}</span>
            </div>
            {analysis.repeatedWords.length === 0
              ? emptyLine('Nenhuma repetição relevante.')
              : (
                <ul className="analysis-rank">
                  {analysis.repeatedWords.map((item) => (
                    <li key={item.word}>
                      <span className="analysis-rank-word">{item.word}</span>
                      <span className="analysis-bar" aria-hidden="true">
                        <span style={{ width: `${Math.max(8, Math.round((item.count / maxWordCount) * 100))}%` }} />
                      </span>
                      <span className="analysis-rank-count">{item.count}×</span>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="analysis-card" aria-label="Expressões repetidas">
            <div className="analysis-card-head">
              <Highlighter size={17} strokeWidth={2} aria-hidden="true" />
              <h3>Expressões repetidas</h3>
              <span className="count-badge">{analysis.repeatedPhrases.length}</span>
            </div>
            {analysis.repeatedPhrases.length === 0
              ? emptyLine('Nenhuma expressão repetida 3 vezes ou mais.')
              : (
                <ul className="analysis-phrases">
                  {analysis.repeatedPhrases.map((item) => (
                    <li key={item.phrase}>
                      <span>“{item.phrase}”</span>
                      <span className="count-badge">{item.count}×</span>
                    </li>
                  ))}
                </ul>
              )}
          </section>

          <section className="analysis-card analysis-card-wide" aria-label="Frases longas">
            <div className="analysis-card-head">
              <AlignLeft size={17} strokeWidth={2} aria-hidden="true" />
              <h3>Frases longas</h3>
              <span className="analysis-card-note">mais de 35 palavras</span>
              <span className="count-badge">{analysis.longSentences.length}</span>
            </div>
            {analysis.longSentences.length === 0
              ? emptyLine('Nenhuma frase longa demais.')
              : analysis.longSentences.map((item, i) => (
                <button key={`${item.sceneId}-${i}`} className="analysis-sentence-row" onClick={() => goScene(item.sceneId)}>
                  <span className="row-main">
                    <span className="analysis-sentence">{item.text}</span>
                    <span className="row-desc">{item.sceneTitle}</span>
                  </span>
                  <span className="count-badge">{item.words} palavras</span>
                  <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
                </button>
              ))}
          </section>
        </div>
      </div>
    );
  };
  const renderPresence = () => {
    const entries = presenceMap(p);
    const orderedScenes = orderedNodes(p.nodes).filter((n) => n.type === 'scene');
    return (
      <div className="content-page">
        {toolBack('Presença na história')}
        <p className="muted small">
          Em quais cenas cada personagem e local aparece, pelas fichas vinculadas
          e pelas menções ao nome no texto.
        </p>
        {entries.length === 0 ? (
          <div className="empty">Crie fichas de personagens e locais para ver o mapa de presença.</div>
        ) : entries.map((entry) => {
          const Icon = CARD_LABELS[entry.card.type].icon;
          return (
            <div key={entry.card.id} className="presence-card">
              <div className="presence-head">
                <span className="index-icon" aria-hidden="true"><Icon size={18} strokeWidth={2} /></span>
                <span className="row-main">
                  <span className="row-title">{entry.card.title}</span>
                  <span className="row-desc">
                    {CARD_LABELS[entry.card.type].singular} · {entry.sceneIds.length} de {orderedScenes.length} cena(s)
                    {' · '}{entry.mentions} menção(ões)
                    {entry.lastSceneIndex < 0
                      ? ' · ainda não aparece'
                      : entry.scenesSinceLast > 0
                        ? ` · ausente há ${entry.scenesSinceLast} cena(s)`
                        : ' · aparece na última cena'}
                  </span>
                </span>
              </div>
              {entry.sceneIds.length > 0 && (
                <div className="goal-row presence-scenes">
                  {entry.sceneIds.map((sceneId) => {
                    const target = orderedScenes.find((n) => n.id === sceneId);
                    if (!target) return null;
                    return (
                      <button key={sceneId} className="btn chip-btn" onClick={() => goScene(sceneId)}>
                        {target.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderListen = () => {
    const paragraphs = scene
      ? htmlToText(scene.content).split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)
      : [];
    const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
    return (
      <div className="content-page">
        {toolBack('Leitura em voz alta')}
        <p className="muted small">
          Ouça a cena atual com a voz do aparelho para revisar pelo ouvido.
          {scene ? ` Cena: ${scene.title}.` : ''}
        </p>
        {!supported ? (
          <div className="empty">Leitura em voz alta não disponível neste aparelho.</div>
        ) : paragraphs.length === 0 ? (
          <div className="empty">A cena atual está vazia.</div>
        ) : (
          <>
            <div className="goal-row">
              {ttsState === 'parado' && (
                <button className="btn primary" onClick={startReading}>
                  <Play size={16} strokeWidth={2} aria-hidden="true" /> Ouvir cena
                </button>
              )}
              {ttsState === 'lendo' && (
                <button className="btn" onClick={() => { window.speechSynthesis.pause(); setTtsState('pausado'); }}>
                  <Pause size={16} strokeWidth={2} aria-hidden="true" /> Pausar
                </button>
              )}
              {ttsState === 'pausado' && (
                <button className="btn primary" onClick={() => { window.speechSynthesis.resume(); setTtsState('lendo'); }}>
                  <Play size={16} strokeWidth={2} aria-hidden="true" /> Continuar
                </button>
              )}
              {ttsState !== 'parado' && (
                <button className="btn danger" onClick={stopReading}>
                  <Square size={16} strokeWidth={2} aria-hidden="true" /> Parar
                </button>
              )}
            </div>
            <div className="group-label">Velocidade</div>
            <div className="goal-row">
              {[0.8, 1, 1.25, 1.5].map((rate) => (
                <button key={rate} className={`btn chip-btn${ttsRate === rate ? ' primary' : ''}`}
                  onClick={() => setTtsRate(rate)}>
                  {rate.toLocaleString('pt-BR')}×
                </button>
              ))}
            </div>
            <div className="group-label">Texto da cena</div>
            {paragraphs.map((paragraph, i) => (
              <p key={i} className={`listen-paragraph${ttsState !== 'parado' && i === ttsParagraph ? ' active' : ''}`}>
                {paragraph}
              </p>
            ))}
          </>
        )}
      </div>
    );
  };


  /* Oficina do texto (0.9.0): leitura, diálogo, ritmo, nomes sem
     ficha, frases, cenas fora da média, meta do livro e previsão. */
  const renderOficina = () => {
    const reading = readingTime(p);
    const dialogue = dialogueRatio(p);
    const rhythm = chapterRhythm(p);
    const names = namesWithoutCards(p);
    const variety = sentenceVariety(p);
    const outliers = sceneLengthOutliers(p);
    const goal = p.settings.bookGoal ?? 0;
    const progress = bookGoalProgress(p, goal);
    const forecast = writingPaceForecast(p.writingDays, goal, progress.currentWords);
    const maxChapter = Math.max(1, ...rhythm.chapters.map((c) => c.words));
    return (
      <div className="content-page">
        {toolBack('Oficina do texto')}
        <div className="group-label">Tempo de leitura</div>
        <p className="muted small">O livro inteiro leva cerca de <strong>{formatReadingTime(reading.totalMinutes)}</strong> para ler ({reading.totalWords.toLocaleString('pt-BR')} palavras).</p>
        {reading.chapters.map((c) => (
          <div key={c.chapterId ?? 'sem-capitulo'} className="list-row">
            <div className="row-main"><div className="row-title">{c.title}</div>
            <div className="row-desc">{c.words.toLocaleString('pt-BR')} palavras · {c.sceneCount} cena(s)</div></div>
            <span className="count-badge">{formatReadingTime(c.minutes)}</span>
          </div>
        ))}
        <div className="group-label">Diálogo e narração</div>
        <p className="muted small">{dialogue.dialoguePercent}% do texto é diálogo e {dialogue.narrationPercent}% é narração.</p>
        <div className="group-label">Ritmo por capítulo</div>
        {rhythm.chapters.map((c) => (
          <div key={c.id ?? 'sem'} className="list-row">
            <div className="row-main"><div className="row-title">{c.title}</div>
            <div className="row-desc">{c.words.toLocaleString('pt-BR')} palavras · {c.sceneCount} cena(s)</div>
            <div className="progress-track" aria-hidden="true"><div className="progress-fill" style={{ width: `${Math.round((c.words / maxChapter) * 100)}%` }} /></div></div>
          </div>
        ))}
        <div className="group-label">Nomes sem ficha</div>
        {names.length === 0
          ? <p className="muted small">Nenhum nome frequente sem ficha.</p>
          : names.slice(0, 15).map((n) => (
            <div key={n.name} className="list-row">
              <div className="row-main"><div className="row-title">{n.name}</div>
              <div className="row-desc">Aparece {n.count} vez(es) no texto.</div></div>
              <button className="btn chip-btn" onClick={() => update((proj) => ({
                ...proj,
                cards: [...proj.cards, { id: uid(), type: 'personagem', title: n.name, body: '', linkedSceneIds: [], updatedAt: nowIso() }],
              }))}>Criar ficha</button>
            </div>
          ))}
        <div className="group-label">Frases</div>
        <p className="muted small">Curtas {variety.short.percent}% · médias {variety.medium.percent}% · longas {variety.long.percent}% (média de {variety.averageWords} palavras por frase).</p>
        <div className="group-label">Cenas fora da média</div>
        {outliers.outliers.length === 0
          ? <p className="muted small">Nenhuma cena muito fora da média de {Math.round(outliers.averageWords)} palavras.</p>
          : outliers.outliers.map((o) => (
            <div key={o.sceneId} className="list-row">
              <div className="row-main"><div className="row-title">{o.sceneTitle}</div>
              <div className="row-desc">{o.words.toLocaleString('pt-BR')} palavras ({o.kind === 'longa' ? 'bem mais longa' : 'bem mais curta'} que a média).</div></div>
              <button className="btn chip-btn" onClick={() => goScene(o.sceneId)}>Abrir</button>
            </div>
          ))}
        <div className="group-label">Meta do livro</div>
        <div className="goal-row">
          {[0, 30000, 50000, 80000, 100000].map((value) => (
            <button key={value} className={`btn chip-btn${goal === value ? ' primary' : ''}`}
              onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, bookGoal: value || undefined } }))}>
              {value === 0 ? 'Sem meta' : `${value / 1000} mil`}
            </button>
          ))}
        </div>
        {goal > 0 && (
          <>
            <p className="muted small">{progress.currentWords.toLocaleString('pt-BR')} de {goal.toLocaleString('pt-BR')} palavras ({progress.percent}%). Faltam {progress.remainingWords.toLocaleString('pt-BR')}.</p>
            <div className="progress-track" aria-hidden="true"><div className="progress-fill" style={{ width: `${progress.percentCapped}%` }} /></div>
            {forecast.estimatedDate && <p className="muted small">No ritmo recente, a meta chega por volta de {forecast.estimatedDate.split('-').reverse().join('/')}.</p>}
          </>
        )}
      </div>
    );
  };


  /* Ferramentas 0.11.0: quadro/linhas, consistência/estilo,
     nomes/entrevista, prazo e sinopse. */
  const renderQuadro = () => {
    const cards = corkboard(p);
    const threads = plotThreads(p);
    return (
      <div className="content-page">
        {toolBack('Quadro de cenas')}
        <p className="muted small">Todas as cenas em cartões, com sinopse (nota da cena ou começo do texto), status e tamanho. Toque para abrir.</p>
        <div className="index-grid">
          {cards.map((c) => (
            <button key={c.sceneId} className="index-card" onClick={() => goScene(c.sceneId)}>
              <span className="index-text">
                <span className="card-title">{c.title}</span>
                <span className="card-desc" style={{ display: 'block' }}>
                  {[c.chapterTitle, `${c.words.toLocaleString('pt-BR')} palavras`, STATUS_LABELS[c.status as SceneStatus] ?? c.status].filter(Boolean).join(' · ')}
                </span>
                <span className="card-desc" style={{ display: 'block' }}>{c.synopsis || 'Sem sinopse ainda.'}</span>
                {c.tags.length > 0 && <span className="card-desc" style={{ display: 'block' }}>{c.tags.map((t) => `#${t}`).join(' ')}</span>}
              </span>
              <ChevronRight className="index-chevron" size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="group-label">Linhas narrativas</div>
        <p className="muted small">Marque cenas com etiquetas nas opções da cena no editor (ex.: romance, mistério, passado) para acompanhar cada linha da história.</p>
        {threads.length === 0
          ? <p className="muted small">Nenhuma cena etiquetada ainda.</p>
          : threads.map((t) => (
            <div key={t.tag} className="list-row">
              <div className="row-main"><div className="row-title">#{t.tag}</div>
              <div className="row-desc">{t.sceneIds.length} cena(s) · {t.words.toLocaleString('pt-BR')} palavras · da cena {t.firstIndex + 1} à {t.lastIndex + 1}</div></div>
            </div>
          ))}
      </div>
    );
  };

  const renderConsistencia = () => {
    const pending = pendingTextMarks(p);
    const variants = nameVariants(p);
    const style = styleCheck(p);
    const read = readability(p);
    return (
      <div className="content-page">
        {toolBack('Consistência e estilo')}
        <div className="group-label">Pendências no texto</div>
        <p className="muted small">Marcas como [pesquisar], [TODO] e XXX deixadas no texto para resolver depois.</p>
        {pending.length === 0
          ? <p className="muted small">Nenhuma pendência encontrada.</p>
          : pending.map((m, i) => (
            <button key={i} className="analysis-sentence-row" onClick={() => goScene(m.sceneId)}>
              <span className="row-main"><span className="analysis-sentence">{m.mark} — {m.context}</span>
              <span className="row-desc">{m.sceneTitle}</span></span>
              <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
        <div className="group-label">Nomes com grafias parecidas</div>
        {variants.length === 0
          ? <p className="muted small">Nenhuma grafia parecida detectada.</p>
          : variants.map((v) => (
            <div key={`${v.a}-${v.b}`} className="list-row"><div className="row-main">
              <div className="row-title">{v.a} × {v.b}</div>
              <div className="row-desc">{v.a} aparece {v.countA} vez(es); {v.b}, {v.countB}. É a mesma pessoa?</div>
            </div></div>
          ))}
        <div className="group-label">Estilo</div>
        {style.map((f) => (
          <div key={f.kind} className="list-row"><div className="row-main">
            <div className="row-title">{f.label}</div>
            {f.examples.length > 0 && <div className="row-desc">{f.examples.join(', ')}</div>}
          </div></div>
        ))}
        <div className="group-label">Legibilidade e tamanho</div>
        <p className="muted small">
          {read.label} (índice {read.score}/100) · {read.words.toLocaleString('pt-BR')} palavras ·{' '}
          {read.pages.toLocaleString('pt-BR')} página(s) de manuscrito · {read.characters.toLocaleString('pt-BR')} caracteres.
        </p>
      </div>
    );
  };

  const renderNomes = () => {
    const characters = p.cards.filter((c) => c.type === 'personagem');
    return (
      <div className="content-page">
        {toolBack('Nomes e entrevista')}
        <div className="group-label">Gerador de nomes</div>
        <div className="goal-row">
          {([['fantasia', 'Fantasia'], ['ficcao', 'Ficção científica'], ['realista', 'Realista'], ['lugar', 'Lugares']] as [NameStyle, string][]).map(([style, label]) => (
            <button key={style} className={`btn chip-btn${nameStyle === style ? ' primary' : ''}`}
              onClick={() => { setNameStyle(style); setGeneratedNames(generateNames(style)); }}>{label}</button>
          ))}
          <button className="btn chip-btn" onClick={() => setGeneratedNames(generateNames(nameStyle))}>Gerar de novo</button>
        </div>
        <div className="goal-row" style={{ marginTop: 10 }}>
          {generatedNames.map((name) => (
            <button key={name} className="btn chip-btn" title="Criar ficha com este nome"
              onClick={() => {
                update((proj) => ({ ...proj, cards: [...proj.cards, { id: uid(), type: nameStyle === 'lugar' ? 'local' : 'personagem', title: name, body: '', linkedSceneIds: [], updatedAt: nowIso() }] }));
                showToast(`Ficha criada: ${name}`);
              }}>{name}</button>
          ))}
        </div>
        <p className="muted small">Toque num nome para criar a ficha dele.</p>
        <div className="group-label">Entrevista do personagem</div>
        <p className="muted small">Perguntas para conhecer o personagem antes de escrever. Escolha a ficha e as perguntas entram nela para responder.</p>
        {characters.length === 0
          ? <p className="muted small">Crie uma ficha de personagem primeiro.</p>
          : (
            <div className="goal-row">
              <select aria-label="Personagem da entrevista" value={interviewCardId}
                onChange={(e) => setInterviewCardId(e.target.value)}>
                <option value="">Escolher personagem</option>
                {characters.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
              <button className="btn" disabled={!interviewCardId} onClick={() => {
                const card = characters.find((c) => c.id === interviewCardId);
                if (!card) return;
                update((proj) => ({
                  ...proj,
                  cards: proj.cards.map((c) => c.id === card.id
                    ? { ...c, body: `${c.body ? `${c.body}\n\n` : ''}${characterInterviewTemplate(c.title)}`, updatedAt: nowIso() }
                    : c),
                }));
                showToast(`Entrevista adicionada à ficha de ${card.title}.`);
              }}>Adicionar perguntas à ficha</button>
            </div>
          )}
      </div>
    );
  };

  const renderPrazo = () => {
    const deadline = p.settings.deadline ?? '';
    const plan = deadline ? deadlinePlan(p, deadline) : null;
    return (
      <div className="content-page">
        {toolBack('Prazo do livro')}
        <p className="muted small">Escolha a data para terminar e veja quantas palavras por dia faltam, pela meta total do livro (Oficina do texto).</p>
        <div className="goal-row">
          <input type="date" aria-label="Data para terminar o livro" value={deadline}
            onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, deadline: e.target.value || undefined } }))} />
          {deadline && (
            <button className="btn chip-btn" onClick={() => update((proj) => ({ ...proj, settings: { ...proj.settings, deadline: undefined } }))}>Sem prazo</button>
          )}
        </div>
        {plan && (
          <p className="muted small" style={{ marginTop: 12 }}>
            {plan.reached
              ? 'Meta total alcançada. '
              : plan.overdue
                ? `Prazo vencido há ${Math.abs(plan.daysLeft)} dia(s), faltando ${plan.remainingWords.toLocaleString('pt-BR')} palavras.`
                : `Faltam ${plan.daysLeft} dia(s) e ${plan.remainingWords.toLocaleString('pt-BR')} palavras: cerca de ${plan.wordsPerDay.toLocaleString('pt-BR')} palavras por dia.`}
            {(p.settings.bookGoal ?? 0) === 0 ? ' Defina a meta total na Oficina do texto para o cálculo.' : ''}
          </p>
        )}
      </div>
    );
  };

  const renderSinopse = () => {
    const doc = outlineDocument(p);
    return (
      <div className="content-page">
        {toolBack('Sinopse do livro')}
        <p className="muted small">A estrutura inteira com a sinopse de cada cena, para apresentar o livro ou rever o arco de uma vez.</p>
        <div className="goal-row">
          <button className="btn" onClick={() => downloadFile(`${slugify(p.title)}-sinopse.txt`, doc.txt, 'text/plain;charset=utf-8')}>Baixar .txt</button>
          <button className="btn" onClick={() => downloadFile(`${slugify(p.title)}-sinopse.md`, doc.markdown, 'text/markdown;charset=utf-8')}>Baixar .md</button>
        </div>
        <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', marginTop: 16 }}>{doc.txt}</pre>
      </div>
    );
  };


  /* Ferramentas 0.12.0: planejamento, relações/mundo e publicação. */
  const renderPlanejamento = () => {
    const pov = povReport(p);
    const curve = tensionCurve(p);
    const promises = promiseReport(p);
    const withoutGoal = scenesWithoutGoal(p);
    const sceneOptions = orderedNodes(p.nodes).filter((n) => n.type === 'scene');
    return (
      <div className="content-page">
        {toolBack('Planejamento da história')}
        <div className="group-label">Narrador por cena (POV)</div>
        <p className="muted small">Defina o narrador nas opções da cena no editor. Aqui você vê o equilíbrio entre eles.</p>
        {pov.stats.length === 0
          ? <p className="muted small">Nenhuma cena com narrador definido ainda.</p>
          : pov.stats.map((stat) => (
            <div key={stat.pov} className="list-row"><div className="row-main">
              <div className="row-title">{stat.pov}</div>
              <div className="row-desc">{stat.scenes} cena(s) · {stat.words.toLocaleString('pt-BR')} palavras · maior sequência: {stat.longestRun} cena(s) seguidas</div>
            </div></div>
          ))}
        {pov.withoutPov > 0 && <p className="muted small">{pov.withoutPov} cena(s) sem narrador definido.</p>}
        <div className="group-label">Curva de tensão</div>
        <p className="muted small">Avalie a tensão de cada cena (1 a 5) nas opções da cena e veja o ritmo do livro inteiro.</p>
        {curve.rated === 0
          ? <p className="muted small">Nenhuma cena avaliada ainda.</p>
          : (
            <>
              <div className="tension-chart" aria-label="Curva de tensão das cenas">
                {curve.points.map((point) => (
                  <button key={point.sceneId} className="tension-bar-wrap"
                    title={`${point.title}: tensão ${point.tension ?? 'não avaliada'}`}
                    onClick={() => goScene(point.sceneId)}>
                    <span className="tension-bar" style={{ height: `${(point.tension ?? 0) * 20}%` }} />
                  </button>
                ))}
              </div>
              <p className="muted small">
                {curve.rated} de {curve.points.length} cena(s) avaliadas.
                {curve.flatStretches > 0 ? ` ${curve.flatStretches} trecho(s) com 3 ou mais cenas seguidas de tensão baixa.` : ''}
              </p>
            </>
          )}
        <div className="group-label">Plantios e recompensas</div>
        <p className="muted small">Promessas feitas ao leitor — objetos, segredos, perguntas — e onde cada uma se resolve.</p>
        <div className="goal-row">
          <input placeholder="Nova promessa (ex.: a chave escondida)" aria-label="Nova promessa narrativa"
            value={promiseTitle} onChange={(e) => setPromiseTitle(e.target.value)} style={{ flex: 1 }} />
          <button className="btn" disabled={!promiseTitle.trim()} onClick={() => {
            update((proj) => ({ ...proj, promises: [...(proj.promises ?? []), { id: uid(), title: promiseTitle.trim() }] }));
            setPromiseTitle('');
          }}>Adicionar</button>
        </div>
        {promises.map(({ promise, plantedTitle, resolvedTitle, scenesWaiting }) => (
          <div key={promise.id} className="list-row"><div className="row-main">
            <div className="row-title">{promise.title}</div>
            <div className="row-desc">
              {plantedTitle ? `Plantada em ${plantedTitle}` : 'Sem cena de plantio'}
              {resolvedTitle ? ` · resolvida em ${resolvedTitle}` : scenesWaiting > 10 ? ` · sem recompensa há ${scenesWaiting} cenas` : ' · em aberto'}
            </div>
            <div className="goal-row" style={{ marginTop: 8 }}>
              <select aria-label={`Cena em que ${promise.title} foi plantada`} value={promise.plantedSceneId ?? ''}
                onChange={(e) => update((proj) => ({ ...proj, promises: (proj.promises ?? []).map((x) => x.id === promise.id ? { ...x, plantedSceneId: e.target.value || undefined } : x) }))}>
                <option value="">Plantada em…</option>
                {sceneOptions.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
              </select>
              <select aria-label={`Cena em que ${promise.title} se resolve`} value={promise.resolvedSceneId ?? ''}
                onChange={(e) => update((proj) => ({ ...proj, promises: (proj.promises ?? []).map((x) => x.id === promise.id ? { ...x, resolvedSceneId: e.target.value || undefined } : x) }))}>
                <option value="">Resolve em…</option>
                {sceneOptions.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
              </select>
              <button className="btn chip-btn danger" onClick={() => update((proj) => ({
                ...proj, promises: (proj.promises ?? []).filter((x) => x.id !== promise.id),
              }))}>Excluir</button>
            </div>
          </div></div>
        ))}
        <div className="group-label">Cenas sem objetivo</div>
        <p className="muted small">Objetivo, conflito e desfecho ficam nas opções da cena. Cena sem objetivo costuma ser cena que não anda.</p>
        {withoutGoal.length === 0
          ? <p className="muted small">Todas as cenas têm objetivo definido.</p>
          : withoutGoal.map((item) => (
            <button key={item.sceneId} className="analysis-sentence-row" onClick={() => goScene(item.sceneId)}>
              <span className="row-main"><span className="analysis-sentence">{item.title}</span></span>
              <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
            </button>
          ))}
      </div>
    );
  };

  const renderRelacoes = () => {
    const map = relationshipMap(p);
    return (
      <div className="content-page">
        {toolBack('Relações e mundo')}
        <div className="group-label">Mapa de relacionamentos</div>
        <p className="muted small">Personagens que aparecem juntos nas mesmas cenas (pela ficha ligada ou pelo nome no texto).</p>
        {map.pairs.length === 0
          ? <p className="muted small">Nenhum par de personagens juntos ainda. Crie fichas e ligue às cenas.</p>
          : map.pairs.map((pair) => (
            <div key={`${pair.a}-${pair.b}`} className="list-row"><div className="row-main">
              <div className="row-title">{pair.a} × {pair.b}</div>
              <div className="row-desc">{pair.scenesTogether} cena(s) juntos</div>
            </div></div>
          ))}
        {map.isolated.length > 0 && (
          <p className="muted small">Sem cenas com outros personagens: {map.isolated.join(', ')}.</p>
        )}
        <div className="group-label">Glossário do mundo</div>
        <p className="muted small">Termos inventados e o que significam, para manter a consistência — e virar apêndice do livro.</p>
        <div className="goal-row">
          <input placeholder="Termo" aria-label="Termo do glossário" value={glossaryTerm}
            onChange={(e) => setGlossaryTerm(e.target.value)} style={{ flex: 1 }} />
          <input placeholder="Definição" aria-label="Definição do termo" value={glossaryDef}
            onChange={(e) => setGlossaryDef(e.target.value)} style={{ flex: 2 }} />
          <button className="btn" disabled={!glossaryTerm.trim()} onClick={() => {
            update((proj) => ({ ...proj, glossary: [...(proj.glossary ?? []), { id: uid(), term: glossaryTerm.trim(), definition: glossaryDef.trim() }] }));
            setGlossaryTerm(''); setGlossaryDef('');
          }}>Adicionar</button>
        </div>
        {(p.glossary ?? []).map((term) => (
          <div key={term.id} className="list-row"><div className="row-main">
            <div className="row-title">{term.term}</div>
            {term.definition && <div className="row-desc">{term.definition}</div>}
          </div>
            <button className="btn chip-btn danger" onClick={() => update((proj) => ({
              ...proj, glossary: (proj.glossary ?? []).filter((x) => x.id !== term.id),
            }))}>Excluir</button>
          </div>
        ))}
        {(p.glossary ?? []).length > 0 && (
          <button className="btn" style={{ marginTop: 10 }}
            onClick={() => downloadFile(`${slugify(p.title)}-glossario.md`, glossaryMarkdown(p), 'text/markdown;charset=utf-8')}>
            <Download size={16} strokeWidth={2} aria-hidden="true" /> Baixar glossário (.md)
          </button>
        )}
        <div className="group-label">Referências de pesquisa</div>
        <p className="muted small">Links e fontes da pesquisa do livro, guardados junto com ele.</p>
        <div className="goal-row">
          <input placeholder="Título da referência" aria-label="Título da referência" value={researchTitle}
            onChange={(e) => setResearchTitle(e.target.value)} style={{ flex: 1 }} />
          <input placeholder="https://…" aria-label="Link da referência" value={researchUrl}
            onChange={(e) => setResearchUrl(e.target.value)} style={{ flex: 1 }} />
          <button className="btn" disabled={!researchTitle.trim()} onClick={() => {
            const url = researchUrl.trim();
            update((proj) => ({ ...proj, research: [...(proj.research ?? []), { id: uid(), title: researchTitle.trim(), url: /^https?:\/\//i.test(url) ? url : '' }] }));
            setResearchTitle(''); setResearchUrl('');
          }}>Adicionar</button>
        </div>
        {(p.research ?? []).map((ref) => (
          <div key={ref.id} className="list-row"><div className="row-main">
            <div className="row-title">{ref.title}</div>
            {ref.url && <div className="row-desc"><a href={ref.url} target="_blank" rel="noreferrer">{ref.url}</a></div>}
          </div>
            <button className="btn chip-btn danger" onClick={() => update((proj) => ({
              ...proj, research: (proj.research ?? []).filter((x) => x.id !== ref.id),
            }))}>Excluir</button>
          </div>
        ))}
      </div>
    );
  };

  const renderPublicacao = () => {
    const checks = publishChecklist(p);
    const done = checks.filter((c) => c.done).length;
    return (
      <div className="content-page">
        {toolBack('Publicação')}
        <p className="muted small">Lista de verificação antes de publicar ou enviar o livro: {done} de {checks.length} itens prontos.</p>
        {checks.map((check) => (
          <div key={check.label} className="list-row">
            <span className="index-icon" aria-hidden="true">
              {check.done ? <Check size={18} strokeWidth={2} /> : <Clock size={18} strokeWidth={2} />}
            </span>
            <div className="row-main">
              <div className="row-title">{check.label}</div>
              {!check.done && <div className="row-desc">{check.hint}</div>}
            </div>
          </div>
        ))}
        <p className="muted small">Páginas como dedicatória, sumário, sobre o autor e contracapa entram pela Estrutura, em “Nova página do livro”.</p>
      </div>
    );
  };

  const renderWritingTool = (view: ToolView): ReactNode => {
    if (view === 'estatisticas') return renderStats();
    if (view === 'sprint') return renderSprint();
    if (view === 'analise') return renderAnalysis();
    if (view === 'presenca') return renderPresence();
    if (view === 'leitura') return renderListen();
    if (view === 'oficina') return renderOficina();
    if (view === 'quadro') return renderQuadro();
    if (view === 'consistencia') return renderConsistencia();
    if (view === 'nomes') return renderNomes();
    if (view === 'prazo') return renderPrazo();
    if (view === 'sinopse') return renderSinopse();
    if (view === 'planejamento') return renderPlanejamento();
    if (view === 'relacoes') return renderRelacoes();
    if (view === 'publicacao') return renderPublicacao();
    return null;
  };

  const linkCardSheet = () => {
    if (!scene) return;
    setOverlay(
      <Sheet title="Ligar ficha à cena" onClose={closeOverlay}
        items={p.cards.length === 0
          ? [{ label: 'Nenhuma ficha criada', icon: User, onClick: () => goTool('fichas') }]
          : p.cards.map((card) => ({
            label: card.title,
            icon: CARD_LABELS[card.type].icon,
            detail: CARD_LABELS[card.type].singular,
            checked: card.linkedSceneIds.includes(scene.id),
            onClick: () => update((proj) => ({
              ...proj,
              cards: proj.cards.map((c) => c.id === card.id
                ? {
                  ...c,
                  linkedSceneIds: c.linkedSceneIds.includes(scene.id)
                    ? c.linkedSceneIds.filter((id) => id !== scene.id)
                    : [...c.linkedSceneIds, scene.id],
                }
                : c),
            })),
          }))} />,
    );
  };

  const editorOptions = () => {
    if (!scene) return;
    setOverlay(
      <Sheet title="Opções" onClose={closeOverlay}>
        <div className="sheet-section">Formatação</div>
        <button className="sheet-item" onClick={() => { closeOverlay(); exec('formatBlock', 'blockquote'); }}><Quote className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Citação</button>
        <button className="sheet-item" onClick={() => { closeOverlay(); exec('insertHTML', '<hr><p></p>'); }}><SeparatorHorizontal className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Separador</button>
        <div className="sheet-section">Texto</div>
        <label>Fonte do livro</label>
        <select value={p.settings.font} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, font: e.target.value } }))}>
          {BOOK_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <label>Tamanho da fonte</label>
        <FontSizeStepper initial={p.settings.fontSize} onChange={setFontSize} />
        <label>Recuo de parágrafo</label>
        <select value={p.settings.indent} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, indent: e.target.value as IndentSize } }))}>
          {(Object.keys(INDENT_LABELS) as IndentSize[]).map((k) => <option key={k} value={k}>{INDENT_LABELS[k]}</option>)}
        </select>
        <div className="sheet-section">Revisão</div>
        <button className="sheet-item" disabled={!selectionRange} onClick={() => { closeOverlay(); markSelectionModal(); }}>
          <Highlighter className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />
          <span className="sheet-item-label">Marcar seleção para revisão</span>
        </button>
        <button className="sheet-item" onClick={() => { closeOverlay(); openReview(); }}>
          <Highlighter className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />
          <span className="sheet-item-label">Marcações de revisão</span>
          <span className="sheet-item-detail">{pendingMarks.length} pendente(s)</span>
        </button>
        {scene.type === 'scene' && (
          <>
            <div className="sheet-section">Cena</div>
            <label>Status da cena</label>
            <select value={scene.status === 'final' ? 'pronto' : scene.status} onChange={(e) => setSceneStatus(e.target.value as SceneStatus)}>
              {STATUS_OPTIONS.map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
            </select>
            <label>Linhas narrativas da cena</label>
            <input defaultValue={(scene.tags ?? []).join(', ')} placeholder="Ex.: romance, mistério, passado"
              aria-label="Linhas narrativas da cena, separadas por vírgula"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, tags: parseTags(e.target.value) } : n)),
              }))} />
            <label>Narrador (POV)</label>
            <input defaultValue={scene.pov ?? ''} placeholder="Quem narra esta cena?"
              aria-label="Narrador ou ponto de vista da cena" list="pov-options"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, pov: e.target.value.trim() || undefined } : n)),
              }))} />
            <datalist id="pov-options">
              {p.cards.filter((c) => c.type === 'personagem').map((c) => <option key={c.id} value={c.title} />)}
            </datalist>
            <label>Tensão da cena</label>
            <select value={scene.tension ?? ''} aria-label="Tensão da cena, de 1 a 5"
              onChange={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id
                  ? { ...n, tension: e.target.value ? Number(e.target.value) : undefined } : n)),
              }))}>
              <option value="">Não avaliada</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}{n === 1 ? ' — calma' : n === 5 ? ' — clímax' : ''}</option>)}
            </select>
            <label>Objetivo da cena</label>
            <input defaultValue={scene.goal ?? ''} placeholder="O que o personagem quer aqui?"
              aria-label="Objetivo da cena"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, goal: e.target.value.trim() || undefined } : n)),
              }))} />
            <label>Conflito</label>
            <input defaultValue={scene.conflict ?? ''} placeholder="O que atrapalha?"
              aria-label="Conflito da cena"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, conflict: e.target.value.trim() || undefined } : n)),
              }))} />
            <label>Desfecho</label>
            <input defaultValue={scene.outcome ?? ''} placeholder="Como a cena termina?"
              aria-label="Desfecho da cena"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, outcome: e.target.value.trim() || undefined } : n)),
              }))} />
            <label>Quando acontece na história</label>
            <input defaultValue={scene.storyWhen ?? ''} placeholder="Ex.: manhã do terceiro dia"
              aria-label="Quando a cena acontece na história"
              onBlur={(e) => update((proj) => ({
                ...proj,
                nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, storyWhen: e.target.value.trim() || undefined } : n)),
              }))} />
          </>
        )}
        <button className="sheet-item" onClick={() => update((proj) => ({
          ...proj,
          nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, startingPoint: !n.startingPoint } : n)),
        }))}>
          <Bookmark className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />
          <span className="sheet-item-label">Ponto de partida</span>
          {scene.startingPoint && <Check size={17} strokeWidth={2} aria-hidden="true" />}
        </button>
        <button className="sheet-item" onClick={linkCardSheet}>
          <Link2 className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />
          <span className="sheet-item-label">Ligar ficha</span>
          <span className="sheet-item-detail">{p.cards.filter((c) => c.linkedSceneIds.includes(scene.id)).length} ligada(s)</span>
        </button>
        <div className="sheet-section">Livro</div>
        <button className="sheet-item" onClick={() => { closeOverlay(); goTool('exportar'); }}><Download className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Exportar</button>
        <button className="sheet-item" onClick={() => { closeOverlay(); goTool('buscar'); }}><Search className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Buscar e substituir</button>
        <button className="sheet-item" onClick={() => { closeOverlay(); goTool('versoes'); }}><History className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Registrar versão</button>
        <button className="sheet-item" onClick={() => { closeOverlay(); goTool('livro'); }}><BookOpen className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Dados do livro</button>
        <button className="sheet-item" onClick={props.toggleTheme}>{props.theme === 'dark'
          ? <Sun className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />
          : <Moon className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />}
          <span className="sheet-item-label">{props.theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
          <span className="sheet-item-detail">Tema atual: {props.theme === 'dark' ? 'escuro' : 'claro'}</span>
        </button>
        <button className="sheet-item" onClick={() => { closeOverlay(); props.setFocusMode(true); }}><Focus className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />Modo foco</button>
      </Sheet>,
    );
  };

  const [notesOpen, setNotesOpen] = useState(false);
  const parentChapter = scene?.parentId ? p.nodes.find((n) => n.id === scene.parentId) : undefined;
  const linkedCards = scene ? p.cards.filter((c) => c.linkedSceneIds.includes(scene.id)) : [];

  const renderEditor = () => (
    <>
      <div className="format-strip" role="toolbar" aria-label="Formatação">
        <button className="fmt-btn" aria-label="Negrito" data-tooltip="Negrito" onClick={() => exec('bold')}><Bold size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className="fmt-btn" aria-label="Itálico" data-tooltip="Itálico" onClick={() => exec('italic')}><Italic size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className="fmt-btn pc-only" aria-label="Citação" data-tooltip="Citação" onClick={() => exec('formatBlock', 'blockquote')}><Quote size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className="fmt-btn pc-only" aria-label="Separador" data-tooltip="Separador" onClick={() => exec('insertHTML', '<hr><p></p>')}><SeparatorHorizontal size={17} strokeWidth={2} aria-hidden="true" /></button>
        <span className="sep" />
        <button className={`fmt-btn${currentAlign === 'left' ? ' active' : ''}`} aria-label="Alinhar à esquerda" aria-pressed={currentAlign === 'left'} data-tooltip={currentAlign === 'left' ? 'Alinhado à esquerda' : 'Alinhar à esquerda'} onClick={() => align('left')}><AlignLeft size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className={`fmt-btn${currentAlign === 'center' ? ' active' : ''}`} aria-label="Centralizar" aria-pressed={currentAlign === 'center'} data-tooltip={currentAlign === 'center' ? 'Centralizado' : 'Centralizar'} onClick={() => align('center')}><AlignCenter size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className={`fmt-btn${currentAlign === 'right' ? ' active' : ''}`} aria-label="Alinhar à direita" aria-pressed={currentAlign === 'right'} data-tooltip={currentAlign === 'right' ? 'Alinhado à direita' : 'Alinhar à direita'} onClick={() => align('right')}><AlignRight size={17} strokeWidth={2} aria-hidden="true" /></button>
        <span className="sep pc-only" />
        <button className="fmt-btn pc-only" aria-label="Diminuir fonte" data-tooltip="Diminuir fonte" onClick={() => setFontSize(-1)}>A−</button>
        <span className="pc-only font-size-count" aria-label={`Tamanho da fonte: ${p.settings.fontSize}`}>{p.settings.fontSize}</span>
        <button className="fmt-btn pc-only" aria-label="Aumentar fonte" data-tooltip="Aumentar fonte" onClick={() => setFontSize(1)}>A+</button>
        <select className="bar-select pc-only" style={{ width: 148 }} aria-label="Fonte do livro" value={p.settings.font}
          onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, font: e.target.value } }))}>
          {BOOK_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <select className="bar-select pc-only" style={{ width: 148 }} aria-label="Recuo de parágrafo" value={p.settings.indent}
          onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, indent: e.target.value as IndentSize } }))}>
          {(Object.keys(INDENT_LABELS) as IndentSize[]).map((k) => <option key={k} value={k}>Recuo: {INDENT_LABELS[k]}</option>)}
        </select>
        {scene && (
          <select className="bar-select pc-only" style={{ width: 116 }} aria-label="Status da cena"
            value={scene.status === 'final' ? 'pronto' : scene.status}
            onChange={(e) => setSceneStatus(e.target.value as SceneStatus)}>
            {STATUS_OPTIONS.map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
          </select>
        )}
        <span style={{ flex: 1 }} />
        <button className="fmt-btn review-btn" aria-label="Marcações de revisão" data-tooltip="Revisão" onClick={openReview}>
          <Highlighter size={17} strokeWidth={2} aria-hidden="true" />
          {pendingMarks.length > 0 && <span className="review-count">{pendingMarks.length}</span>}
        </button>
        <button className="fmt-btn pc-only" aria-label="Modo foco" data-tooltip="Modo foco" onClick={() => props.setFocusMode(true)}><Focus size={17} strokeWidth={2} aria-hidden="true" /></button>
        <button className="fmt-btn mobile-only" aria-label="Opções do editor" data-tooltip="Opções" onClick={editorOptions}><MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" /></button>
      </div>
      {sprint && (
        <div className="sprint-banner" aria-live="polite">
          <Timer size={16} strokeWidth={2} aria-hidden="true" />
          <strong>{formatClock(sprint.remainingSec)}</strong>
          <span>{sprintWords.toLocaleString('pt-BR')}/{sprint.goal.toLocaleString('pt-BR')} palavras</span>
          <span className="progress-track sprint-progress">
            <span className="progress-fill" style={{ width: `${sprint.goal > 0 ? Math.min(100, Math.round((sprintWords / sprint.goal) * 100)) : 0}%` }} />
          </span>
          <button className="mini-btn" aria-label={sprint.running ? 'Pausar sprint' : 'Continuar sprint'}
            data-tooltip={sprint.running ? 'Pausar' : 'Continuar'}
            onClick={() => setSprint((cur) => cur ? { ...cur, running: !cur.running } : cur)}>
            {sprint.running ? <Pause size={16} strokeWidth={2} aria-hidden="true" /> : <Play size={16} strokeWidth={2} aria-hidden="true" />}
          </button>
          <button className="mini-btn" aria-label="Encerrar sprint" data-tooltip="Encerrar"
            onClick={() => { showToast(`Sprint encerrado: ${sprintWords.toLocaleString('pt-BR')} palavras.`); setSprint(null); }}>
            <Square size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="editor-scroll">
        {scene ? (
          <>
            <div className="scene-head">
              {parentChapter && <div className="scene-chapter">{parentChapter.title}</div>}
              <div className="scene-title" style={{ fontFamily: p.settings.font }}>{scene.title}</div>
              <div style={{ textAlign: 'center' }}>
                <span className="scene-chip">
                  {scene.type === 'page' ? 'Página do livro' : (
                    <>
                      <span className={`status-dot ${scene.status}`} aria-hidden="true" />
                      {STATUS_LABELS[scene.status]}
                      {scene.startingPoint ? ' · Ponto de partida' : ''}
                    </>
                  )}
                </span>
              </div>
              {linkedCards.length > 0 && (
                <div className="linked-chips" aria-label="Fichas ligadas à cena">
                  {linkedCards.map((card) => {
                    const Icon = CARD_LABELS[card.type].icon;
                    return (
                      <button key={card.id} className="linked-chip" onClick={() => cardForm(card)}>
                        <Icon size={13} strokeWidth={2} aria-hidden="true" /> {card.title}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="scene-notes">
                <button className="scene-notes-toggle" aria-expanded={notesOpen} onClick={() => setNotesOpen((v) => !v)}>
                  <NotebookPen size={15} strokeWidth={2} aria-hidden="true" />
                  Notas da cena
                  <ChevronDown size={15} strokeWidth={2} aria-hidden="true"
                    style={{ transform: notesOpen ? 'rotate(180deg)' : undefined, transition: 'transform .15s ease' }} />
                </button>
                {notesOpen && (
                  <textarea className="scene-notes-input" rows={4} placeholder="Notas desta cena"
                    aria-label="Notas da cena" value={scene.notes ?? ''}
                    onChange={(e) => update((proj) => ({
                      ...proj,
                      nodes: proj.nodes.map((n) => (n.id === scene.id ? { ...n, notes: e.target.value } : n)),
                    }))} />
                )}
              </div>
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
              style={{ fontFamily: p.settings.font, fontSize: p.settings.fontSize, maxWidth: readAppPrefs().editorWidth === 'estreita' ? 560 : readAppPrefs().editorWidth === 'larga' ? 920 : 736 }}
              onInput={saveEditor}
              onPaste={(e) => {
                // Colagem entra só com a formatação do editor: sem
                // script, sem estilos externos, sem perder o texto.
                const html = e.clipboardData.getData('text/html');
                if (!html) return;
                e.preventDefault();
                document.execCommand('insertHTML', false, sanitizeSceneHtml(html));
              }}
              onBlur={applyReviewHighlights}
              onClick={(e) => {
                const el = (e.target as HTMLElement).closest('mark.review-mark') as HTMLElement | null;
                const mark = el?.dataset.markId ? pendingMarks.find((m) => m.id === el.dataset.markId) : undefined;
                if (mark) { setActiveMarkId(mark.id); markSheet(mark); }
              }}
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
      {selectionRange && props.tab !== 'fichas' && props.tab !== 'ferramentas' && (
        <div className="selection-bar" role="toolbar" aria-label="Ações da seleção">
          <button className="btn primary" onMouseDown={(e) => e.preventDefault()} onClick={markSelectionModal}>
            <Highlighter size={16} strokeWidth={2} aria-hidden="true" /> Marcar para revisão
          </button>
        </div>
      )}
    </>
  );
  /* ---------- Fichas ---------- */

  const cardForm = (existing?: Card, presetType?: CardType) => {
    let title = existing?.title ?? '';
    let body = existing?.body ?? '';
    /* 0.8.2: sem seletor de tipo. A ficha nova nasce no tipo da aba
       em que foi criada (Personagens/Locais/Notas) e a existente
       mantém o próprio tipo ao editar. */
    const type: CardType = existing?.type ?? presetType ?? 'personagem';
    const linked = new Set(existing?.linkedSceneIds ?? []);
    setOverlay(
      <Modal title={`${existing ? 'Editar ficha' : 'Nova ficha'} · ${CARD_LABELS[type].singular}`} onClose={closeOverlay}>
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
        <div className="back-row">
          {(props.toolView === 'fichas' || props.cardFilter) && (
            <button className="icon-btn" aria-label={props.cardFilter ? 'Voltar a todas as fichas' : 'Voltar a Ferramentas'}
              data-tooltip="Voltar"
              onClick={() => (props.cardFilter ? props.setCardFilter(null) : props.setToolView('indice'))}>
              <ArrowLeft size={19} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <h2 style={{ fontSize: 22, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Fichas{props.cardFilter ? ` · ${CARD_LABELS[props.cardFilter].plural}` : ''}</h2>
          {/* 0.8.2: Nova ficha só dentro de Personagens/Locais/Notas,
              já no tipo da aba; a aba inicial só escolhe o grupo. */}
          {props.cardFilter && (
            <button className="btn primary" onClick={() => cardForm(undefined, props.cardFilter ?? undefined)}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Nova ficha</button>
          )}
        </div>
        <div className="search-row">
          <Search className="search-icon" size={16} strokeWidth={2} aria-hidden="true" />
          <input type="search" placeholder="Buscar fichas" aria-label="Buscar fichas" value={cardQuery} onChange={(e) => setCardQuery(e.target.value)} />
          {cardQuery && (
            <button className="search-clear" aria-label="Limpar busca" data-tooltip="Limpar" onClick={() => setCardQuery('')}>
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
        {!q && !props.cardFilter && (
          <div className="index-grid" style={{ marginBottom: 18 }}>
            {(Object.keys(CARD_LABELS) as CardType[]).map((k) => (
              <button key={k} className="index-card"
                onClick={() => props.setCardFilter(k)}
                aria-pressed={props.cardFilter === k}>
                <span className="index-icon" aria-hidden="true">{(() => { const Icon = CARD_LABELS[k].icon; return <Icon size={19} strokeWidth={2} />; })()}</span>
                <span>
                  <span className="card-title">{CARD_LABELS[k].plural}</span>
                  <span className="card-desc" style={{ display: 'block' }}>{CARD_LABELS[k].desc}</span>
                </span>
                <span className="count-badge">{p.cards.filter((c) => c.type === k).length}</span>
              </button>
            ))}
          </div>
        )}
        {!q && !props.cardFilter ? null : visible.length === 0 ? (
          <div className="empty">{q ? 'Nenhuma ficha encontrada.' : 'Nenhuma ficha neste grupo.'}</div>
        ) : (
          visible.map((card) => (
            <div key={card.id} className="list-row">
              <span className="index-icon" aria-hidden="true">{(() => { const Icon = CARD_LABELS[card.type].icon; return <Icon size={19} strokeWidth={2} />; })()}</span>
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
                      { label: 'Editar ficha', icon: Pencil, onClick: () => cardForm(card) },
                      { label: 'Mover para a lixeira', icon: Trash2, danger: true, onClick: () => { deleteCard(card); showToast('Ficha movida para a lixeira.'); } },
                    ]} />,
                  )
                }><MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" /></button>
            </div>
          )))
        }
      </div>
    );
  };

  return (
    <div className={`workspace${props.focusMode ? ' focus-mode' : ''}${panelOpen ? '' : ' panel-closed'}`} data-tab={props.tab}>
      <header className="topbar">
        <button className="icon-btn" aria-label="Voltar à biblioteca" data-tooltip="Biblioteca" onClick={props.back}><ArrowLeft size={19} strokeWidth={2} aria-hidden="true" /></button>
        {p.coverDataUrl
          ? <img className="mini-cover" src={p.coverDataUrl} alt="" />
          : <div className="mini-cover-gen" aria-hidden="true"><span /></div>}
        <div className="topbar-title">
          <div className="name" title={p.title}>{p.title}</div>
          <div className="status">
            {props.savedAt ? `Salvo às ${props.savedAt}` : 'Salvamento automático ativo'}
            <span className="status-extra"> · Backup automático ativo</span>
          </div>
        </div>
        {/* Navegação do PC: no celular quem navega é a barra inferior;
            no PC ela não existe, então as abas ficam no topo — sem
            isso, Ferramentas/Fichas em tela cheia não tinham saída
            para o editor (só voltar à biblioteca). */}
        <nav className="topbar-nav pc-only" aria-label="Navegação do livro">
          {([
            ['editor', PenLine, 'Editor'],
            ['fichas', User, 'Fichas'],
            ['ferramentas', Wrench, 'Ferramentas'],
          ] as [Tab, LucideIcon, string][]).map(([key, Icon, label]) => (
            <button key={key} className={`topbar-nav-btn${props.tab === key || (key === 'editor' && props.tab === 'estrutura') ? ' active' : ''}`}
              onClick={() => props.setTab(key)}
              aria-current={props.tab === key ? 'page' : undefined}>
              <Icon size={16} strokeWidth={2} aria-hidden="true" />{label}
            </button>
          ))}
        </nav>
        <button className={`icon-btn pc-only panel-toggle${panelOpen && props.tab !== 'fichas' && props.tab !== 'ferramentas' ? ' active' : ''}`}
          aria-pressed={props.tab === 'fichas' || props.tab === 'ferramentas' ? undefined : panelOpen}
          aria-label={props.tab === 'fichas' || props.tab === 'ferramentas'
            ? 'Voltar ao editor com o painel de estrutura'
            : panelOpen ? 'Ocultar painel de estrutura' : 'Mostrar painel de estrutura'}
          data-tooltip={props.tab === 'fichas' || props.tab === 'ferramentas'
            ? 'Editor'
            : panelOpen ? 'Ocultar painel' : 'Mostrar painel'}
          onClick={() => {
            // Em Fichas/Ferramentas o painel lateral não existe na tela;
            // o botão volta ao editor com a estrutura aberta, em vez de
            // abrir uma lateral vazia.
            if (props.tab === 'fichas' || props.tab === 'ferramentas') {
              setPanelOpen(true);
              props.setTab('editor');
            } else {
              setPanelOpen((v) => !v);
            }
          }}>
          <PanelLeft size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <button className="icon-btn pc-only" aria-label="Buscar e substituir" data-tooltip="Buscar"
          onClick={() => { props.setTab('ferramentas'); props.setToolView('buscar'); }}>
          <Search size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <button className="btn primary pc-only" onClick={() => { props.setTab('ferramentas'); props.setToolView('exportar'); }}>
          <Download size={16} strokeWidth={2} aria-hidden="true" /> Exportar
        </button>
        <button className="icon-btn bordered" aria-label="Opções do editor" data-tooltip="Opções" onClick={editorOptions}>
          <MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className="workspace-body" data-tab={props.tab}>
        <aside className="side-panel">
          <div className="tab-enter" key={props.tab}>
            {props.tab === 'estrutura' || props.tab === 'editor' ? renderStructure() : null}
            {props.tab === 'fichas' && <CardsPanel {...props} renderCards={renderCards} />}
            {props.tab === 'ferramentas' && <ToolsPanel {...props} renderCards={renderCards} renderReview={renderReview} renderWritingTool={renderWritingTool} scene={scene} />}
          </div>
        </aside>
        <main className="main-panel">
          {/* O editor fica sempre montado (só oculto nas outras abas):
              desmontar o contentEditable fazia o texto sumir da tela ao
              voltar de Fichas/Ferramentas, embora continuasse salvo. */}
          <div className="editor-pane" hidden={props.tab === 'fichas' || props.tab === 'ferramentas'}>
            {renderEditor()}
          </div>
          {props.tab !== 'editor' && props.tab !== 'estrutura' && (
            <div className="tab-enter" key={`${props.tab}-${props.toolView}-${props.cardFilter ?? ''}`}>
              {props.tab === 'fichas' && renderCards()}
              {props.tab === 'ferramentas' && <ToolsPanel {...props} renderCards={renderCards} renderReview={renderReview} renderWritingTool={renderWritingTool} scene={scene} />}
            </div>
          )}
        </main>
        <aside className="tools-panel">
          <div className="tab-enter" key={props.toolView}>
            <ToolsPanel {...props} renderCards={renderCards} renderReview={renderReview} renderWritingTool={renderWritingTool} scene={scene} />
          </div>
        </aside>
      </div>
      {props.focusMode && (
        <button className="btn focus-exit" onClick={() => props.setFocusMode(false)}>Sair do foco</button>
      )}
      <nav className="bottom-nav" aria-label="Navegação do livro">
        {([
          ['editor', PenLine, 'Editor'],
          ['estrutura', Layers, 'Estrutura'],
          ['fichas', User, 'Fichas'],
          ['ferramentas', Wrench, 'Ferramentas'],
        ] as [Tab, LucideIcon, string][]).map(([key, Icon, label]) => (
          <button key={key} className={props.tab === key ? 'active' : ''} onClick={() => props.setTab(key)}
            aria-current={props.tab === key ? 'page' : undefined}>
            <Icon className="nav-icon" size={20} strokeWidth={2} aria-hidden="true" />{label}
          </button>
        ))}
      </nav>
      {props.overlay}
      {props.toast && <Toast message={props.toast} onDismiss={props.dismissToast} />}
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
        <button key={k} className={`tree-row${props.cardFilter === k ? ' selected' : ''}`} onClick={() => props.setCardFilter(k)}>
          <span className="tree-icon" aria-hidden="true">{(() => { const Icon = CARD_LABELS[k].icon; return <Icon size={18} strokeWidth={1.8} />; })()}</span>
          <span className="row-title">{CARD_LABELS[k].plural}</span>
          <span className="muted small">{p.cards.filter((c) => c.type === k).length}</span>
        </button>
      ))}
    </div>
  );
}

function ToolsPanel(props: WorkspaceProps & { renderCards: () => ReactNode; renderReview: () => ReactNode; renderWritingTool: (view: ToolView) => ReactNode; scene?: BookNode }) {
  const { project: p, update, setOverlay, closeOverlay, showToast } = props;
  const [versionName, setVersionName] = useState('');
  const [diffVersionId, setDiffVersionId] = useState('');
  const [eventQuery, setEventQuery] = useState('');
  const [search, setSearch] = useState('');
  const [replacement, setReplacement] = useState('');

  const back = (title: string) => (
    <div className="back-row">
      <button className="icon-btn" aria-label="Voltar a Ferramentas" data-tooltip="Voltar" onClick={() => props.setToolView('indice')}><ArrowLeft size={19} strokeWidth={2} aria-hidden="true" /></button>
      <h2 style={{ fontSize: 22, flex: 1 }}>{title}</h2>
      {/* Saída direta para a escrita no PC (no celular, a barra inferior;
          no painel lateral do editor ela já está ao lado). */}
      {props.tab === 'ferramentas' && (
        <button className="btn pc-only" onClick={() => props.setTab('editor')}>
          <PenLine size={15} strokeWidth={2} aria-hidden="true" /> Editor
        </button>
      )}
    </div>
  );

  if (props.toolView === 'fichas') return <>{props.renderCards()}</>;
  if (props.toolView === 'revisao') return <>{props.renderReview()}</>;
  if (['estatisticas', 'sprint', 'analise', 'presenca', 'leitura', 'oficina', 'quadro', 'consistencia', 'nomes', 'prazo', 'sinopse', 'planejamento', 'relacoes', 'publicacao'].includes(props.toolView)) {
    return <>{props.renderWritingTool(props.toolView)}</>;
  }

  if (props.toolView === 'livro') {
    return (
      <div className="content-page">
        {back('Livro')}
        <div className="book-cover-wrap"><Cover project={p} /></div>
        <div className="book-cover-actions">
          <button className="btn" onClick={() =>
            props.pickFile('image/*', async (f) => {
              try {
                const dataUrl = await fileToCoverDataUrl(f);
                update((proj) => ({ ...proj, coverDataUrl: dataUrl }));
                showToast('Capa atualizada.');
              } catch { showToast('Imagem inválida.'); }
            })
          }><ImagePlus size={15} strokeWidth={2} aria-hidden="true" /> {p.coverDataUrl ? 'Trocar capa' : 'Enviar capa'}</button>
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
        <label>Tipo de escrita</label>
        <p className="muted small" style={{ margin: '0 0 8px' }}>
          Um ou mais gêneros. Só identifica o livro e dá os nomes usados
          ao criar itens novos — as ferramentas são as mesmas para todos
          os gêneros, e mudar não apaga nem altera o texto.
        </p>
        <GenrePicker value={normalizeGenres(p.genres)}
          onChange={(genres) => update((proj) => ({ ...proj, genres }))} />
        <label>Fonte do livro</label>
        <select value={p.settings.font} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, font: e.target.value } }))}>
          {BOOK_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <label>Recuo de parágrafo</label>
        <select value={p.settings.indent} onChange={(e) => update((proj) => ({ ...proj, settings: { ...proj.settings, indent: e.target.value as IndentSize } }))}>
          {(Object.keys(INDENT_LABELS) as IndentSize[]).map((k) => <option key={k} value={k}>{INDENT_LABELS[k]}</option>)}
        </select>
        <p className="muted small">{p.nodes.filter((n) => n.type === 'chapter').length} capítulo(s) · {p.nodes.filter((n) => n.type === 'scene').length} cena(s)</p>
      </div>
    );
  }

  if (props.toolView === 'tempo') {
    const q = eventQuery.trim().toLowerCase();
    const yearOf = (date: string) => {
      const m = date.match(/(\d{4})/);
      return m ? Number(m[1]) : null;
    };
    const dateKey = (date: string) => {
      const full = date.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (full) return Number(full[3]) * 10000 + Number(full[2]) * 100 + Number(full[1]);
      const year = yearOf(date);
      return year ? year * 10000 : Number.MAX_SAFE_INTEGER;
    };
    const sorted = [...p.events].sort((a, b) =>
      (a.order ?? dateKey(a.date)) - (b.order ?? dateKey(b.date)) || dateKey(a.date) - dateKey(b.date));
    const events = sorted.filter((e) => !q || `${e.date} ${e.title} ${e.description}`.toLowerCase().includes(q));
    const moveEvent = (ev: TimelineEvent, dir: -1 | 1) => {
      const idx = sorted.findIndex((e) => e.id === ev.id);
      const other = sorted[idx + dir];
      if (!other) return;
      const order = new Map(sorted.map((e, i) => [e.id, i * 10]));
      order.set(ev.id, (idx + dir) * 10);
      order.set(other.id, idx * 10);
      update((proj) => ({
        ...proj,
        events: proj.events.map((e) => ({ ...e, order: order.get(e.id) })),
      }));
    };
    const deleteEvent = (ev: TimelineEvent) => {
      update((proj) => ({
        ...proj,
        events: proj.events.filter((e) => e.id !== ev.id),
        trash: [{ id: uid(), kind: 'evento', label: ev.title, deletedAt: nowIso(), payload: ev }, ...proj.trash],
      }));
      showToast('Evento movido para a lixeira.');
    };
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
                const ev: TimelineEvent = { ...existing, id: existing?.id ?? uid(), date: date.trim(), title: title.trim() || 'Sem título', description };
                return { ...proj, events: existing ? proj.events.map((e) => (e.id === ev.id ? ev : e)) : [...proj.events, ev] };
              });
            }}>Salvar evento</button>
          </div>
        </Modal>,
      );
    };
    const years = p.events.map((e) => yearOf(e.date)).filter((y): y is number => y !== null);
    let lastDecade: number | null = null;
    return (
      <div className="content-page">
        {back('Tempo')}
        <p className="muted small" style={{ marginTop: -6 }}>
          {p.events.length} evento(s){years.length ? ` · ${Math.min(...years)} a ${Math.max(...years)}` : ' na linha do tempo'}
        </p>
        <div className="search-row">
          <Search className="search-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
          <input type="search" placeholder="Buscar na cronologia..." aria-label="Buscar eventos"
            value={eventQuery} onChange={(e) => setEventQuery(e.target.value)} />
          <button className="btn" onClick={() => eventForm()}><Plus size={18} strokeWidth={2} aria-hidden="true" /> Novo evento</button>
        </div>
        {events.length === 0 ? <div className="empty">{q ? 'Nenhum evento encontrado.' : 'Nenhum evento registrado.'}</div>
          : (
            <div className="timeline">
              {events.map((ev) => {
                const year = yearOf(ev.date);
                const decade = year !== null ? Math.floor(year / 10) * 10 : null;
                const showDecade = decade !== null && decade !== lastDecade;
                if (showDecade) lastDecade = decade;
                return (
                  <div key={ev.id}>
                    {showDecade && <div className="timeline-decade">{decade}–{(decade as number) + 9}</div>}
                    <div className="timeline-item">
                      <span className="timeline-dot" aria-hidden="true" />
                      <div className="timeline-main">
                        <div className="timeline-head">
                          <div className="timeline-date">{ev.date || 'Sem data'}</div>
                          <button className="mini-btn" aria-label={`Opções de ${ev.title}`} data-tooltip="Opções"
                            onClick={() =>
                              setOverlay(
                                <Sheet title={ev.title} onClose={closeOverlay} items={[
                                  { label: 'Subir', icon: ArrowUp, onClick: () => moveEvent(ev, -1) },
                                  { label: 'Descer', icon: ArrowDown, onClick: () => moveEvent(ev, 1) },
                                  { label: 'Editar evento', icon: Pencil, onClick: () => eventForm(ev) },
                                  { label: 'Mover para a lixeira', icon: Trash2, danger: true, onClick: () => deleteEvent(ev) },
                                ]} />,
                              )
                            }><MoreHorizontal size={20} strokeWidth={1.9} aria-hidden="true" /></button>
                        </div>
                        <div className="timeline-title">{ev.title}</div>
                        {ev.description && <div className="timeline-desc">{ev.description}</div>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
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
    const drive = props.drive;
    return (
      <div className="content-page">
        {back('Versões e backup')}
        <div className="drive-card">
          <span className="index-icon" aria-hidden="true"><History size={19} strokeWidth={2} /></span>
          <div className="drive-main">
            <div className="card-title">Google Drive</div>
            <div className="card-desc">
              {!drive.configured
                ? 'Sincronização indisponível nesta instalação. O backup local continua ativo.'
                : drive.connected
                  ? `Conectado${drive.lastSyncAt ? ` · ${formatLastSync(drive.lastSyncAt)}` : ''}`
                  : 'Guarde uma cópia dos livros no seu Google Drive e continue escrevendo em outro aparelho.'}
            </div>
            {drive.configured && drive.connected && (
              <label className="drive-auto">
                <input type="checkbox" checked={drive.autoSync}
                  onChange={(e) => drive.setAutoSync(e.target.checked)} />
                Sincronizar automaticamente após salvar
              </label>
            )}
          </div>
          <div className="drive-actions">
            {!drive.configured ? (
              <button className="btn" disabled>Conectar Google Drive</button>
            ) : drive.connected ? (
              <>
                <button className="btn primary" disabled={drive.syncing} onClick={drive.syncNow}>
                  {drive.syncing ? 'Sincronizando…' : 'Sincronizar agora'}
                </button>
                <button className="btn danger" disabled={drive.syncing} onClick={drive.disconnect}>Sair</button>
              </>
            ) : (
              <button className="btn primary" disabled={drive.syncing} onClick={drive.connect}>
                {drive.syncing ? 'Conectando…' : 'Conectar Google Drive'}
              </button>
            )}
          </div>
        </div>
        <p className="muted small">O livro salva sozinho neste aparelho. Versões automáticas guardam o histórico quando a escrita pausa; você também pode guardar uma versão com nome. Restaurar volta o livro àquele momento, e o histórico vai junto no backup e no Drive.</p>
        <div className="version-save-row">
          <input placeholder="Nome da versão (opcional)" aria-label="Nome da versão"
            value={versionName} onChange={(e) => setVersionName(e.target.value)} />
          <button className="btn primary" onClick={() => {
            update((proj) => addVersionSnapshot(proj, createVersionSnapshot(proj, {
              kind: 'manual',
              label: versionName.trim() || `Versão de ${formatDateTime(nowIso())}`,
            })));
            setVersionName('');
            showToast('Versão registrada.');
          }}><Save size={16} strokeWidth={2} aria-hidden="true" /> Guardar</button>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '14px 0' }}>
          <button className="btn" onClick={() => downloadFile(`${slugify(p.title)}.scriptor`, serializeBackup(p), 'application/json')}>
            <Download size={16} strokeWidth={2} aria-hidden="true" /> Baixar backup (.scriptor)
          </button>
          <button className="btn" onClick={() => props.pickFile('.scriptor,.json,application/json', props.importBackupFile)}>
            <Upload size={16} strokeWidth={2} aria-hidden="true" /> Importar backup
          </button>
        </div>
        {diffVersionId && (() => {
          const version = p.versions.find((v) => v.id === diffVersionId);
          const current = props.scene;
          if (!version) return null;
          if (!current) return <p className="muted small">Abra uma cena no editor para comparar com esta versão.</p>;
          const oldScene = version.data.nodes.find((n) => n.id === current.id);
          const parts = wordDiff(
            oldScene ? htmlToText(oldScene.content) : '',
            htmlToText(current.content),
          );
          return (
            <div className="diff-box">
              <div className="group-label">Comparando “{current.title}” com {version.label}</div>
              <p className="muted small">Texto riscado saiu; texto destacado entrou desde essa versão.</p>
              <p className="diff-text">
                {parts.map((part, i) => (
                  <span key={i} className={`diff-${part.kind}`}>{part.text} </span>
                ))}
              </p>
            </div>
          );
        })()}
        {p.versions.length === 0 ? <div className="empty">Nenhuma versão registrada.</div>
          : p.versions.map((v) => (
            <div key={v.id} className="list-row">
              <div className="row-main">
                <div className="row-title">{v.label}{versionKind(v) === 'automatica' ? ' · automática' : ''}</div>
                <div className="row-desc">{formatDateTime(v.createdAt)}{v.summary ? ` — ${v.summary}` : ''}</div>
              </div>
              <button className="btn chip-btn" onClick={() => setDiffVersionId(diffVersionId === v.id ? '' : v.id)}>
                <GitCompareArrows size={14} strokeWidth={2} aria-hidden="true" /> Comparar
              </button>
              <button className="btn chip-btn" onClick={() =>
                setOverlay(
                  <ConfirmModal title="Restaurar versão"
                    message="O livro volta ao estado desta versão. O estado atual continua no salvamento automático até a restauração."
                    confirmLabel="Restaurar" onClose={closeOverlay}
                    onConfirm={() => {
                      update((proj) => ({ ...structuredClone(v.data), versions: proj.versions, deletedAt: null }));
                      showToast('Versão restaurada.');
                    }} />,
                )
              }><RotateCcw size={14} strokeWidth={2} aria-hidden="true" /> Restaurar</button>
              <button className="btn chip-btn danger" onClick={() =>
                setOverlay(
                  <ConfirmModal title="Excluir versão"
                    message={`A versão "${v.label}" será excluída.`}
                    confirmLabel="Excluir" danger onClose={closeOverlay}
                    onConfirm={() => update((proj) => ({
                      ...proj, versions: proj.versions.filter((x) => x.id !== v.id),
                    }))} />,
                )
              }><Trash2 size={14} strokeWidth={2} aria-hidden="true" /> Excluir</button>
            </div>
          ))}
      </div>
    );
  }

  if (props.toolView === 'exportar') {
    const runExport = async (label: string, make: () => Promise<Blob> | Blob, filename: string) => {
      // Espera clara durante a exportação, como na exclusão: o modal
      // trava até concluir e depois oferece abrir o arquivo.
      setOverlay(
        <Modal title={`Exportando em ${label}`} locked onClose={closeOverlay}>
          <p className="muted" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <LoaderCircle className="spin" size={18} strokeWidth={2} aria-hidden="true" />
            Preparando o arquivo… Aguarde a conclusão.
          </p>
        </Modal>,
      );
      try {
        // Deixa o modal aparecer antes do trabalho pesado.
        await new Promise((resolve) => setTimeout(resolve, 60));
        const saved = await saveExportedFile(filename, await make());
        const finish = () => { releaseExportedFile(saved); closeOverlay(); };
        setOverlay(
          <Modal title="Exportação concluída" onClose={finish}>
            <p className="muted" style={{ overflowWrap: 'anywhere' }}>
              {saved.filename} foi salvo{saved.path ? ` em ${saved.path}` : ''}.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={finish}>Fechar</button>
              <button className="btn primary" onClick={() => {
                void openExportedFile(saved).catch(() =>
                  showToast('Não foi possível abrir o arquivo neste aparelho.'));
              }}>Abrir arquivo</button>
            </div>
          </Modal>,
        );
      } catch {
        closeOverlay();
        showToast(`Não foi possível exportar em ${label}.`);
      }
    };
    const base = slugify(p.title);
    const items: { label: string; desc: string; action: () => void }[] = [
      { label: 'PDF', desc: 'Livro paginado, com capa e capítulos', action: () => void runExport('PDF', () => exportPdf(p), `${base}.pdf`) },
      { label: 'EPUB', desc: 'Para leitores digitais e aplicativos de leitura', action: () => void runExport('EPUB', () => exportEpub(p), `${base}.epub`) },
      { label: 'DOCX', desc: 'Para Word e editores compatíveis', action: () => void runExport('DOCX', () => exportDocx(p), `${base}.docx`) },
      { label: 'HTML', desc: 'Página única, com capa embutida', action: () => void runExport('HTML', () => new Blob([exportHtml(p)], { type: 'text/html;charset=utf-8' }), `${base}.html`) },
      { label: 'Markdown (.md)', desc: 'Com títulos, negrito, itálico e citações', action: () => void runExport('Markdown', () => new Blob([exportMarkdown(p)], { type: 'text/markdown;charset=utf-8' }), `${base}.md`) },
      { label: 'Texto (.txt)', desc: 'Livro completo em texto puro', action: () => void runExport('Texto', () => new Blob([exportTxt(p)], { type: 'text/plain;charset=utf-8' }), `${base}.txt`) },
      { label: 'Backup (.scriptor)', desc: 'Livro completo, com capa, fichas, linha do tempo e histórico', action: () => void runExport('Backup', () => new Blob([serializeBackup(p)], { type: 'application/json' }), `${base}.scriptor`) },
      ...(props.scene ? [{ label: 'Cena atual (.txt)', desc: 'Só o texto da cena aberta', action: () => { const ex = exportSceneText(p, props.scene!.id); if (ex) void runExport('Cena', () => new Blob([ex.txt], { type: 'text/plain;charset=utf-8' }), `${ex.fileNameBase}.txt`); } }] : []),
    ];
    return (
      <div className="content-page">
        {back('Exportar')}
        <div className="index-grid">
          {items.map((item) => (
            <button key={item.label} className="index-card" onClick={item.action}>
              <span className="index-icon" aria-hidden="true"><Download size={19} strokeWidth={2} /></span>
              <span className="index-text">
                <span className="card-title">{item.label}</span>
                <span className="card-desc" style={{ display: 'block' }}>{item.desc}</span>
              </span>
              <ChevronRight className="index-chevron" size={18} strokeWidth={2} aria-hidden="true" />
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
          <button className="icon-btn" aria-label="Voltar a Ferramentas" data-tooltip="Voltar" onClick={() => props.setToolView('indice')}><ArrowLeft size={19} strokeWidth={2} aria-hidden="true" /></button>
          <h2 style={{ fontSize: 22, flex: 1 }}>Lixeira</h2>
          <button className="btn danger" disabled={p.trash.length === 0}
            onClick={() =>
              setOverlay(
                <ConfirmModal title="Limpar lixeira"
                  message="Todos os itens da lixeira deste livro serão excluídos definitivamente."
                  confirmLabel="Excluir tudo" danger onClose={closeOverlay}
                  onConfirm={() => update((proj) => ({ ...proj, trash: [] }))} />,
              )
            }><Trash2 size={17} strokeWidth={2} aria-hidden="true" /> Limpar lixeira</button>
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
                            { label: 'Restaurar', icon: RotateCcw, onClick: () => { restore(item); showToast('Item restaurado.'); } },
                            {
                              label: 'Excluir definitivamente', icon: Trash2, danger: true,
                              onClick: () => update((proj) => ({ ...proj, trash: proj.trash.filter((t) => t.id !== item.id) })),
                            },
                          ]} />,
                        )
                      }><MoreHorizontal size={20} strokeWidth={1.9} aria-hidden="true" /></button>
                  </div>
                ))}
              </div>
            );
          })}
      </div>
    );
  }

  const toolGroups: { label: string; tools: { key: ToolView; icon: LucideIcon; title: string; desc: string; count?: number }[] }[] = [
    {
      label: 'Livro e história',
      tools: [
        { key: 'livro', icon: BookOpen, title: 'Livro', desc: 'Dados, capa e diagramação' },
        { key: 'tempo', icon: Clock, title: 'Tempo', desc: 'Linha do tempo da história', count: p.events.length },
        { key: 'fichas', icon: User, title: 'Fichas', desc: 'Personagens, locais e notas', count: p.cards.length },
      ],
    },
    {
      label: 'Escrita',
      tools: [
        { key: 'estatisticas', icon: BarChart3, title: 'Estatísticas', desc: 'Palavras por dia, ritmo e meta diária' },
        { key: 'sprint', icon: Timer, title: 'Sprint de escrita', desc: 'Sessão cronometrada com meta de palavras' },
        { key: 'quadro', icon: LayoutGrid, title: 'Quadro de cenas', desc: 'Cartões das cenas e linhas narrativas' },
        { key: 'nomes', icon: Sparkles, title: 'Nomes e entrevista', desc: 'Gerador de nomes e entrevista do personagem' },
        { key: 'prazo', icon: CalendarClock, title: 'Prazo do livro', desc: 'Data para terminar e palavras por dia' },
        { key: 'planejamento', icon: ListChecks, title: 'Planejamento da história', desc: 'Narrador, tensão, plantios e objetivos' },
        { key: 'relacoes', icon: Network, title: 'Relações e mundo', desc: 'Personagens juntos, glossário e pesquisa' },
      ],
    },
    {
      label: 'Revisão e arquivo',
      tools: [
        { key: 'revisao', icon: Highlighter, title: 'Revisão', desc: 'Trechos marcados para rever', count: pendingReviewMarks(p).length },
        { key: 'analise', icon: Repeat, title: 'Análise de texto', desc: 'Repetições e frases longas para rever' },
        { key: 'presenca', icon: Users, title: 'Presença na história', desc: 'Onde cada personagem e local aparece' },
        { key: 'leitura', icon: Volume2, title: 'Leitura em voz alta', desc: 'Ouvir a cena para revisar pelo ouvido' },
        { key: 'oficina', icon: Wrench, title: 'Oficina do texto', desc: 'Leitura, diálogo, ritmo, meta e nomes sem ficha' },
        { key: 'consistencia', icon: ListChecks, title: 'Consistência e estilo', desc: 'Pendências, grafias, estilo e legibilidade' },
        { key: 'sinopse', icon: FileText, title: 'Sinopse do livro', desc: 'Estrutura com sinopse de cada cena' },
        { key: 'buscar', icon: Search, title: 'Buscar e substituir', desc: 'No texto de todas as cenas' },
        { key: 'versoes', icon: History, title: 'Versões e backup', desc: 'Histórico de versões e backup .scriptor', count: p.versions.length },
        { key: 'publicacao', icon: Book, title: 'Publicação', desc: 'Lista de verificação antes de publicar' },
        { key: 'exportar', icon: Download, title: 'Exportar', desc: 'PDF, EPUB, DOCX, HTML e mais' },
      ],
    },
    {
      label: 'Organização',
      tools: [
        { key: 'lixeira', icon: Trash2, title: 'Lixeira', desc: 'Itens excluídos deste livro', count: p.trash.length },
      ],
    },
  ];
  return (
    <div className="content-page">
      <div className="back-row">
        <h2 style={{ fontSize: 24, flex: 1 }}>Ferramentas</h2>
        {props.tab === 'ferramentas' && (
          <button className="btn pc-only" onClick={() => props.setTab('editor')}>
            <PenLine size={15} strokeWidth={2} aria-hidden="true" /> Voltar ao editor
          </button>
        )}
      </div>
      {toolGroups.map((group) => (
        <div key={group.label}>
          <div className="group-label">{group.label}</div>
          <div className="index-grid">
            {group.tools.map((tool) => (
              <button key={tool.key} className="index-card" onClick={() => props.setToolView(tool.key)}>
                <span className="index-icon" aria-hidden="true">{(() => { const Icon = tool.icon; return <Icon size={19} strokeWidth={2} />; })()}</span>
                <span className="index-text">
                  <span className="card-title">{tool.title}</span>
                  <span className="card-desc" style={{ display: 'block' }}>{tool.desc}</span>
                </span>
                {tool.count !== undefined && <span className="count-badge">{tool.count}</span>}
                <ChevronRight className="index-chevron" size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
