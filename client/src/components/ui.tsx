import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/* ---------------- Toast ---------------- */

type ToastMsg = { id: number; text: string; kind: 'ok' | 'err' | 'info' };
const ToastCtx = createContext<{ toast: (text: string, kind?: ToastMsg['kind']) => void }>({ toast: () => {} });

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const seq = useRef(0);
  const toast = useCallback((text: string, kind: ToastMsg['kind'] = 'info') => {
    const id = ++seq.current;
    setItems((a) => [...a, { id, text, kind }]);
    setTimeout(() => setItems((a) => a.filter((t) => t.id !== id)), 3600);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div id="toast-host" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : t.kind === 'ok' ? 'ok' : ''}`} role="status">
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- Dialog ---------------- */

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  width,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    el.addEventListener('cancel', onCancel);
    return () => el.removeEventListener('cancel', onCancel);
  }, [onClose]);
  return (
    <dialog className="frm" ref={ref} style={width ? { width: `min(${width}px, 94vw)` } : undefined} aria-label={typeof title === 'string' ? title : undefined}>
      <div className="dlg-head">
        <h2>{title}</h2>
        <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close dialog">
          <Icon name="x" />
        </button>
      </div>
      <div className="dlg-body">{children}</div>
      {footer ? <div className="dlg-foot">{footer}</div> : null}
    </dialog>
  );
}

/** Confirm dialog — replaces window.confirm (banned by spec). */
export function useConfirm() {
  const [state, setState] = useState<{ message: string; yes: string; resolve: (v: boolean) => void } | null>(null);
  const confirm = useCallback(
    (message: string, yes = 'Delete') =>
      new Promise<boolean>((resolve) => setState({ message, yes, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const el = state ? (
    <Dialog
      open
      title="Please confirm"
      onClose={() => close(false)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => close(false)}>
            Cancel
          </button>
          <button type="button" className="btn danger-btn" onClick={() => close(true)} autoFocus>
            {state.yes}
          </button>
        </>
      }
    >
      <p>{state.message}</p>
    </Dialog>
  ) : null;
  return { confirm, confirmEl: el };
}

/* ---------------- small primitives ---------------- */

export function Card({ title, icon, actions, children, className = '' }: { title?: ReactNode; icon?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {title ? (
        <h3>
          {icon ? <Icon name={icon} className="h3-ic" /> : null}
          <span>{title}</span>
          {actions ? (
            <>
              <span className="spacer" />
              {actions}
            </>
          ) : null}
        </h3>
      ) : null}
      {children}
    </section>
  );
}

export function Empty({ icon = 'inbox', title, hint, action }: { icon?: string; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={26} />
      <b>{title}</b>
      {hint ? <small>{hint}</small> : null}
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3, block = false }: { lines?: number; block?: boolean }) {
  if (block) return <div className="skel block" aria-hidden="true" />;
  return (
    <div aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skel line" style={{ width: `${100 - i * 12}%` }} />
      ))}
    </div>
  );
}

export function Bar({ pct, danger = false, warn = false, tall = false }: { pct: number; danger?: boolean; warn?: boolean; tall?: boolean }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div className={`bar ${tall ? 'tall' : ''}`} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <i className={danger ? 'danger' : warn ? 'warn' : ''} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Ring({ pct, label, sub, size = 92 }: { pct: number; label: string; sub?: string; size?: number }) {
  const v = Math.max(0, Math.min(100, pct));
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${Math.round(v)}%`}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--ac)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (v / 100) * c}
        />
      </svg>
      <div className="val">
        <span>
          {label}
          {sub ? <small style={{ display: 'block', textAlign: 'center', fontWeight: 400 }}>{sub}</small> : null}
        </span>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={`tab ${o.value === value ? 'on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  children,
  error,
  hint,
  full,
}: {
  label: string;
  children: ReactNode;
  error?: string;
  hint?: string;
  full?: boolean;
}) {
  return (
    <div className={`field ${error ? 'invalid' : ''} ${full ? 'full' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && !error ? <div className="hint">{hint}</div> : null}
      {error ? (
        <div className="err" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
