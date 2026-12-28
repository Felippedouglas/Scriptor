import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import type { Project } from '../types';
import { shouldCloseSheet } from '../navigation';
import { releaseExportedFile, saveExportedFile } from '../files';

const COVER_COLORS = [
  '#0b0e13', '#1d2733', '#2b2118', '#1e2b22',
  '#2b1e2e', '#33241a', '#14202b', '#3a2c14',
];

export function Cover({ project }: { project: Project }) {
  const seed = [...(project.id + project.title)].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const background = COVER_COLORS[seed % COVER_COLORS.length];
  return (
    <div
      className={`cover${project.coverDataUrl ? '' : ' cover-generated'}`}
      aria-hidden="true"
      style={project.coverDataUrl ? undefined : { background }}
    >
      {project.coverDataUrl ? (
        <img src={project.coverDataUrl} alt="" />
      ) : (
        <>
          <span className="cover-rule" />
          <div className="cover-title">{project.title}</div>
          {project.author.trim() && <div className="cover-author">{project.author}</div>}
        </>
      )}
    </div>
  );
}

/** Trava a rolagem da página enquanto folha/modal está aberto. */
function useScrollLock() {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);
}

/* Último botão tocado/clicado: ancora o menu no PC, como no original. */
let lastAnchorRect: DOMRect | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    const target = (e.target as HTMLElement | null)?.closest?.('button');
    if (target) lastAnchorRect = target.getBoundingClientRect();
  }, true);
}

/**
 * Arrastar para baixo para fechar a folha/modal.
 * Começa na alça/cabeçalho OU em qualquer ponto do conteúdo, desde
 * que a rolagem interna esteja no topo: arrastar para baixo a partir
 * do meio fecha seguindo o dedo; se o conteúdo não estiver no topo,
 * o arrasto rola normalmente e nada é interceptado.
 * Limiar de distância/velocidade fecha, senão volta suave. Um arrasto
 * que se moveu não dispara o clique do item sob o dedo ao soltar.
 */
function useDragClose(onClose: () => void, enabled = true) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const start = useRef<{ y: number; x: number; time: number; id: number; engaged: boolean } | null>(null);
  const suppressClick = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const finish = (delta: number, startedAt: number) => {
    const velocity = delta / Math.max(1, performance.now() - startedAt);
    setDragging(false);
    if (shouldCloseSheet(delta, velocity)) {
      setClosing(true);
      setOffset(window.innerHeight);
      window.setTimeout(() => onCloseRef.current(), 190);
    } else {
      setOffset(0);
    }
  };

  /** true se algum ancestral rolável (até a folha) não está no topo. */
  const scrolledDown = (target: EventTarget | null): boolean => {
    let el = target as HTMLElement | null;
    while (el && el !== container) {
      if (el.scrollHeight > el.clientHeight + 1 && el.scrollTop > 0) return true;
      el = el.parentElement;
    }
    return (container?.scrollTop ?? 0) > 0;
  };
  const interactive = (target: EventTarget | null) =>
    Boolean((target as HTMLElement | null)?.closest?.('input, select, textarea, a, [contenteditable="true"]'));

  // Mouse/caneta: pointer events no contêiner inteiro.
  const onPointerDown = (e: ReactPointerEvent) => {
    if (!enabled || e.pointerType === 'touch' || interactive(e.target)) return;
    if (scrolledDown(e.target)) return;
    start.current = { y: e.clientY, x: e.clientX, time: performance.now(), id: e.pointerId, engaged: false };
  };
  useEffect(() => {
    if (!enabled) return;
    const move = (e: PointerEvent) => {
      const st = start.current;
      if (!st || e.pointerId !== st.id || e.pointerType === 'touch') return;
      const dy = e.clientY - st.y;
      if (!st.engaged) {
        if (dy < 8 || dy < Math.abs(e.clientX - st.x)) return;
        st.engaged = true;
        suppressClick.current = true;
        setDragging(true);
      }
      setOffset(Math.max(0, dy - 8));
    };
    const up = (e: PointerEvent) => {
      const st = start.current;
      if (!st || e.pointerId !== st.id || e.pointerType === 'touch') return;
      start.current = null;
      if (st.engaged) finish(Math.max(0, e.clientY - st.y - 8), st.time);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, container]);

  // Toque: listeners nativos não-passivos para poder segurar a rolagem
  // só quando o arrasto para baixo começa com o conteúdo no topo.
  useEffect(() => {
    if (!enabled || !container) return;
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || interactive(e.target) || scrolledDown(e.target)) { start.current = null; return; }
      start.current = { y: t.clientY, x: t.clientX, time: performance.now(), id: t.identifier, engaged: false };
    };
    const onTouchMove = (e: TouchEvent) => {
      const st = start.current;
      const t = [...e.touches].find((x) => x.identifier === st?.id);
      if (!st || !t) return;
      const dy = t.clientY - st.y;
      if (!st.engaged) {
        if (dy < 8 || dy < Math.abs(t.clientX - st.x)) return;
        if (scrolledDown(e.target)) { start.current = null; return; }
        st.engaged = true;
        suppressClick.current = true;
        setDragging(true);
      }
      e.preventDefault();
      setOffset(Math.max(0, dy - 8));
    };
    const onTouchEnd = (e: TouchEvent) => {
      const st = start.current;
      const t = [...e.changedTouches].find((x) => x.identifier === st?.id);
      if (!st || !t) return;
      start.current = null;
      if (st.engaged) finish(Math.max(0, t.clientY - st.y - 8), st.time);
    };
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd);
    container.addEventListener('touchcancel', onTouchEnd);
    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, container]);

  const onClickCapture = (e: React.MouseEvent) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    containerRef: setContainer,
    containerProps: { onPointerDown, onClickCapture },
    dragProps: { className: 'sheet-drag-zone' },
    style: {
      transform: offset ? `translateY(${offset}px)` : undefined,
      transition: dragging ? 'none' : 'transform .19s ease',
      opacity: closing ? 0.4 : undefined,
    } as React.CSSProperties,
  };
}

/** Posição do painel ancorado ao botão (PC), limitada à janela. */
function useAnchoredStyle(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});
  useEffect(() => {
    if (!enabled || window.innerWidth < 640 || !lastAnchorRect || !ref.current) return;
    const rect = lastAnchorRect;
    const panel = ref.current.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    const below = rect.bottom + 6;
    const top = below + panel.height > window.innerHeight - 12
      ? Math.max(12, rect.top - panel.height - 6)
      : below;
    setStyle({ position: 'fixed', left, top, width, margin: 0 });
  }, [enabled]);
  return { ref, style, anchored: Boolean(style.position) };
}

export interface SheetItem {
  label: string;
  icon?: LucideIcon;
  /** Texto discreto à direita (contagem, tema atual etc.). */
  detail?: string;
  danger?: boolean;
  /** Marca de ativo (check) à direita. */
  checked?: boolean;
  onClick: () => void;
}

export function Sheet({
  title,
  items,
  children,
  onClose,
}: {
  title: string;
  items?: SheetItem[];
  children?: ReactNode;
  onClose: () => void;
}) {
  const drag = useDragClose(onClose);
  const [closing, setClosing] = useState(false);
  // Fechar pelo fundo/X/Escape sai animado; escolher um item fecha na
  // hora (a ação pode abrir outra folha/modal em seguida).
  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 170);
  };
  const anchor = useAnchoredStyle(true);
  const { containerRef } = drag;
  const setSheetRef = useCallback((el: HTMLDivElement | null) => {
    (anchor.ref as React.MutableRefObject<HTMLDivElement | null>).current = el;
    containerRef(el);
  }, [anchor.ref, containerRef]);
  useScrollLock();
  useEffect(() => {
    anchor.ref.current?.querySelector<HTMLElement>('.sheet-item, input, select, textarea, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);
  return (
    <div className={`sheet-backdrop${anchor.anchored ? ' anchored' : ''}${closing ? ' closing' : ''}`} onClick={requestClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={setSheetRef}
        {...drag.containerProps}
        style={{ ...anchor.style, ...drag.style }}
        onClick={(e) => e.stopPropagation()}
      >
        <div {...drag.dragProps}>
          <div className="sheet-handle" aria-hidden="true" />
          <div className="sheet-head">
            <div className="sheet-title">{title}</div>
            <button className="mini-btn" aria-label="Fechar" data-tooltip="Fechar" onClick={requestClose}>
              <X size={19} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="sheet-body">
          {items?.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                className={`sheet-item${item.danger ? ' danger' : ''}`}
                onClick={() => {
                  onClose();
                  item.onClick();
                }}
              >
                {Icon && <Icon className="sheet-item-icon" size={18} strokeWidth={2} aria-hidden="true" />}
                <span className="sheet-item-text">
                  <span className="sheet-item-label">{item.label}</span>
                  {item.detail && <span className="sheet-item-detail">{item.detail}</span>}
                </span>
                {item.checked && <span className="sheet-item-check" aria-hidden="true">✓</span>}
              </button>
            );
          })}
          {children}
        </div>
      </div>
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  locked = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  /** Durante uma operação (excluir, baixar): não fecha por fora/Escape/arrasto. */
  locked?: boolean;
}) {
  const drag = useDragClose(onClose, !locked);
  const [closing, setClosing] = useState(false);
  const requestClose = () => {
    if (closing || locked) return;
    setClosing(true);
    window.setTimeout(onClose, 170);
  };
  useScrollLock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !locked) requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, locked]);
  return (
    <div className={`modal-backdrop${closing ? ' closing' : ''}`} onClick={locked ? undefined : requestClose} role="presentation">
      <div
        className="modal"
        ref={drag.containerRef}
        {...drag.containerProps}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-busy={locked || undefined}
        style={locked ? undefined : drag.style}
        onClick={(e) => e.stopPropagation()}
      >
        <div {...(locked ? {} : drag.dragProps)}>
          <div className="sheet-handle modal-handle" aria-hidden="true" />
          <div className="modal-head">
            <h2 style={{ fontSize: 20 }}>{title}</h2>
            <button className="mini-btn" aria-label="Fechar" data-tooltip="Fechar"
              disabled={locked} onClick={requestClose}>
              <X size={19} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Mensagem inferior (toast): arrastar para a esquerda ou direita
 * dispensa, saindo animada para o lado do arrasto. Arrasto curto
 * volta ao lugar. Também some sozinha pelo tempo do chamador.
 */
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState(0);
  const start = useRef<{ x: number; time: number; pointerId: number } | null>(null);
  const dragging = useRef(false);

  // Nova mensagem: volta ao centro.
  useEffect(() => { setDx(0); setLeaving(0); }, [message]);

  const onPointerDown = (e: ReactPointerEvent) => {
    start.current = { x: e.clientX, time: performance.now(), pointerId: e.pointerId };
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!dragging.current || !start.current || e.pointerId !== start.current.pointerId) return;
    setDx(e.clientX - start.current.x);
  };
  const finish = (e: ReactPointerEvent) => {
    if (!dragging.current || !start.current || e.pointerId !== start.current.pointerId) return;
    const delta = e.clientX - start.current.x;
    const velocity = delta / Math.max(1, performance.now() - start.current.time);
    dragging.current = false;
    start.current = null;
    if (Math.abs(delta) > 70 || Math.abs(velocity) > 0.45) {
      const direction = delta >= 0 ? 1 : -1;
      setLeaving(direction);
      window.setTimeout(onDismiss, 200);
    } else {
      setDx(0);
    }
  };
  const offset = leaving ? leaving * (window.innerWidth + 80) : dx;
  return (
    <div
      className="toast"
      role="status"
      aria-live="polite"
      style={{
        transform: `translateX(calc(-50% + ${offset}px))`,
        opacity: leaving ? 0 : Math.max(0.35, 1 - Math.abs(dx) / 260),
        transition: dragging.current && !leaving ? 'none' : 'transform .2s ease, opacity .2s ease',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      {message}
    </div>
  );
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted" style={{ overflowWrap: 'anywhere' }}>{message}</p>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button
          className={`btn${danger ? ' danger' : ' primary'}`}
          onClick={() => {
            onClose();
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function downloadFile(
  filename: string, content: string, type = 'text/plain;charset=utf-8',
  notify?: (msg: string) => void,
) {
  downloadBlob(filename, new Blob([content], { type }), notify);
}

/** Mesmo caminho da exportação principal (Downloads no Android/desktop):
 *  download por link blob não funciona no WebView nem no Tauri. */
export function downloadBlob(filename: string, blob: Blob, notify?: (msg: string) => void) {
  void saveExportedFile(filename, blob)
    .then((saved) => {
      notify?.(`Salvo em ${saved.location}: ${saved.filename}`);
      releaseExportedFile(saved);
    })
    .catch(() => notify?.('Não foi possível salvar o arquivo.'));
}

/** Reduz a imagem enviada e devolve data URL JPEG (capa). */
export function fileToCoverDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 640;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagem inválida.'));
    };
    img.src = url;
  });
}
