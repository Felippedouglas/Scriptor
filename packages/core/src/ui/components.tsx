import { useEffect, useRef, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import type { Project } from '../types';

const COVER_COLORS = [
  '#0b0e13', '#1d2733', '#2b2118', '#1e2b22',
  '#2b1e2e', '#33241a', '#14202b', '#3a2c14',
];

export function Cover({ project }: { project: Project }) {
  const seed = [...(project.id + project.title)].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const background = COVER_COLORS[seed % COVER_COLORS.length];
  return (
    <div className="cover" aria-hidden="true" style={project.coverDataUrl ? undefined : { background }}>
      {project.coverDataUrl ? (
        <img src={project.coverDataUrl} alt="" />
      ) : (
        <>
          <div className="cover-title">{project.title}</div>
          <div className="ring" />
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

export interface SheetItem {
  label: string;
  icon?: LucideIcon;
  /** Texto discreto à direita (contagem, tema atual etc.). */
  detail?: string;
  danger?: boolean;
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
  const ref = useRef<HTMLDivElement>(null);
  useScrollLock();
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('.sheet-item, input, select, textarea, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <div className="sheet-title">{title}</div>
          <button className="mini-btn" aria-label="Fechar" title="Fechar" onClick={onClose}>
            <X size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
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
              <span className="sheet-item-label">{item.label}</span>
              {item.detail && <span className="sheet-item-detail">{item.detail}</span>}
            </button>
          );
        })}
        {children}
      </div>
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useScrollLock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 style={{ fontSize: 20 }}>{title}</h2>
          <button className="mini-btn" aria-label="Fechar" title="Fechar" onClick={onClose}>
            <X size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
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

export function downloadFile(filename: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
