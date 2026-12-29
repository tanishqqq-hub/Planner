import { useEffect, useState, type ReactNode } from 'react';
import { Dialog, Field } from './ui';

export type FieldType = 'text' | 'number' | 'date' | 'time' | 'textarea' | 'select' | 'days' | 'money';

export interface FieldSpec {
  name: string;
  label: string;
  type?: FieldType;
  options?: { value: string; label: string }[];
  required?: boolean;
  full?: boolean;
  hint?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  placeholder?: string;
  /** custom control */
  render?: (value: string, onChange: (v: string) => void) => ReactNode;
}

export type FormValues = Record<string, string>;

const DAYS = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '0', label: 'Sun' },
];

export function RecordForm({
  open,
  title,
  fields,
  initial,
  submitLabel = 'Save',
  onSubmit,
  onClose,
  extraFooter,
  dangerAction,
}: {
  open: boolean;
  title: ReactNode;
  fields: FieldSpec[];
  initial: FormValues;
  submitLabel?: string;
  onSubmit: (values: FormValues) => void | Promise<void>;
  onClose: () => void;
  extraFooter?: ReactNode;
  dangerAction?: ReactNode;
}) {
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(initial);
      setErrors({});
      setBusy(false);
    }
  }, [open]);

  const set = (name: string, v: string) => setValues((a) => ({ ...a, [name]: v }));

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    for (const f of fields) {
      const v = (values[f.name] ?? '').trim();
      if (f.required && !v) errs[f.name] = `${f.label} is required.`;
      else if (f.type === 'number' && v) {
        const n = Number(v);
        if (!Number.isFinite(n)) errs[f.name] = 'Enter a number.';
        else if (f.min != null && n < Number(f.min)) errs[f.name] = `Must be ≥ ${f.min}.`;
        else if (f.max != null && n > Number(f.max)) errs[f.name] = `Must be ≤ ${f.max}.`;
      } else if (f.type === 'date' && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
        errs[f.name] = 'Enter a valid date.';
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate() || busy) return;
    setBusy(true);
    try {
      await onSubmit(values);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          {dangerAction}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="rec-form" className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : submitLabel}
          </button>
          {extraFooter}
        </>
      }
    >
      <form id="rec-form" onSubmit={submit} noValidate>
        {fields.map((f) => (
          <div key={f.name} className={f.full || f.type === 'textarea' || f.type === 'days' ? 'full' : ''} style={{ display: 'contents' }}>
            <Field label={f.label} error={errors[f.name]} hint={f.hint} full={f.full || f.type === 'textarea' || f.type === 'days'}>
              {f.render ? (
                f.render(values[f.name] ?? '', (v) => set(f.name, v))
              ) : f.type === 'select' ? (
                <select value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} aria-label={f.label} required={f.required}>
                  {!f.required ? <option value="">—</option> : null}
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea
                  value={values[f.name] ?? ''}
                  onChange={(e) => set(f.name, e.target.value)}
                  placeholder={f.placeholder}
                  aria-label={f.label}
                  rows={4}
                />
              ) : f.type === 'days' ? (
                <div className="checks" role="group" aria-label={f.label}>
                  {DAYS.map((d) => {
                    const list = (values[f.name] ?? '').split(',').filter(Boolean);
                    const on = list.includes(d.value);
                    return (
                      <label key={d.value}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => {
                            const next = on ? list.filter((x) => x !== d.value) : [...list, d.value];
                            set(f.name, next.sort().join(','));
                          }}
                        />
                        {d.label}
                      </label>
                    );
                  })}
                </div>
              ) : (
                <input
                  type={f.type ?? 'text'}
                  value={values[f.name] ?? ''}
                  onChange={(e) => set(f.name, e.target.value)}
                  placeholder={f.placeholder}
                  aria-label={f.label}
                  required={f.required}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  list={f.type === 'text' ? `dl-${f.name}` : undefined}
                />
              )}
            </Field>
            {f.type === 'text' ? (
              <datalist id={`dl-${f.name}`}>
                {(datalists[f.name] ?? []).map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            ) : null}
          </div>
        ))}
      </form>
    </Dialog>
  );
}

/** filled by pages via setDatalistOptions */
const datalists: Record<string, string[]> = {};
export function setDatalistOptions(name: string, opts: string[]) {
  datalists[name] = opts;
}

export function valuesToNumbers(v: FormValues, keys: string[]): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const k of keys) {
    const s = (v[k] ?? '').trim();
    out[k] = s === '' ? undefined : Number(s);
  }
  return out;
}
