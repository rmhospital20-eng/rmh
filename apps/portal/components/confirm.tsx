'use client';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Button, L } from '@hms/ui';

/*
 * Confirmation and "give a reason" dialogs that look like the rest of the portal, in place of the browser's
 * confirm() and prompt(). Call ask() or askReason() from any event handler and await the answer:
 *
 *   if (!(await ask('Cancel this visit?'))) return;
 *   const reason = await askReason({ message: 'Why is this being deactivated?' }); // null if dismissed
 *
 * <ConfirmHost /> is mounted once in the root layout and shows requests one at a time.
 */
export type AskOptions = {
  title?: string;
  message: string;
  /** Short "what will change" lines shown as a list under the message. */
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" colours the confirm button red and puts the first focus on Cancel. */
  tone?: 'default' | 'danger';
};
export type AskReasonOptions = AskOptions & { label?: string; placeholder?: string; minLength?: number };

type Request = {
  id: number;
  kind: 'confirm' | 'reason';
  title: string;
  message: string;
  details: string[];
  confirmLabel: string;
  cancelLabel: string;
  tone: 'default' | 'danger';
  label: string;
  placeholder: string;
  minLength: number;
  resolve: (value: boolean | string | null) => void;
};

const NONE: Request[] = [];
let queue: Request[] = NONE;
let nextId = 1;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const emit = () => listeners.forEach((fn) => fn());

function enqueue<T>(
  kind: Request['kind'],
  input: AskOptions | AskReasonOptions | string,
  dismissed: T,
): Promise<T> {
  const o: AskReasonOptions = typeof input === 'string' ? { message: input } : input;
  return new Promise<T>((resolve) => {
    queue = [
      ...queue,
      {
        id: nextId++,
        kind,
        title: o.title ?? (kind === 'reason' ? 'Reason required' : 'Please confirm'),
        message: o.message,
        details: o.details ?? [],
        confirmLabel: o.confirmLabel ?? (kind === 'reason' ? 'Submit' : 'Confirm'),
        cancelLabel: o.cancelLabel ?? 'Cancel',
        tone: o.tone ?? 'default',
        label: (o as AskReasonOptions).label ?? 'Reason',
        placeholder: (o as AskReasonOptions).placeholder ?? '',
        minLength: (o as AskReasonOptions).minLength ?? 3,
        resolve: (v) => resolve((v ?? dismissed) as T),
      },
    ];
    emit();
  });
}

/** Resolves true when the person confirms, false when they cancel, press Escape or click outside. */
export const ask = (input: AskOptions | string) => enqueue<boolean>('confirm', input, false);
/** Resolves with the typed reason (trimmed, at least minLength characters) or null when dismissed. */
export const askReason = (input: AskReasonOptions | string) => enqueue<string | null>('reason', input, null);

function settle(id: number, value: boolean | string | null) {
  const request = queue.find((r) => r.id === id);
  if (!request) return;
  queue = queue.filter((r) => r.id !== id);
  emit();
  request.resolve(value);
}

export function ConfirmHost() {
  const requests = useSyncExternalStore(
    subscribe,
    () => queue,
    () => NONE,
  );
  const current = requests[0];
  return current ? <ConfirmDialog key={current.id} request={current} /> : null;
}

function ConfirmDialog({ request: r }: { request: Request }) {
  const [text, setText] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const valid = r.kind === 'confirm' || text.trim().length >= r.minLength;
  const cancel = () => settle(r.id, r.kind === 'confirm' ? false : null);
  const confirm = () => valid && settle(r.id, r.kind === 'confirm' ? true : text.trim());

  // Focus moves into the dialog and returns to what had it before. Risky actions start on Cancel.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const target =
      r.kind === 'reason'
        ? panel.current?.querySelector<HTMLElement>('textarea')
        : panel.current?.querySelector<HTMLElement>(
            r.tone === 'danger' ? '[data-cancel] button' : '[data-confirm] button',
          );
    target?.focus();
    return () => before?.focus?.();
  }, [r.kind, r.tone]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
    } else if (e.key === 'Enter' && r.kind === 'confirm' && r.tone !== 'danger') {
      e.preventDefault();
      confirm();
    } else if (e.key === 'Tab') {
      // Keep Tab inside the dialog.
      const items = [
        ...(panel.current?.querySelectorAll<HTMLElement>('textarea, button:not(:disabled)') ?? []),
      ];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div
      className="ws-dialog ws-confirm-layer"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && cancel()}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panel}
        className={`ws-dialog-panel ws-confirm${r.tone === 'danger' ? ' is-danger' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <div className="ws-dialog-body">
          <h2 id={titleId}>
            <L en={r.title} />
          </h2>
          <p id={bodyId}>
            <L en={r.message} />
          </p>
          {r.details.length > 0 && (
            <ul className="ws-confirm-details">
              {r.details.map((d) => (
                <li key={d}>
                  <L en={d} />
                </li>
              ))}
            </ul>
          )}
          {r.kind === 'reason' && (
            <label className="ws-confirm-field">
              <span>
                <L en={r.label} />
              </span>
              <textarea
                rows={3}
                maxLength={500}
                value={text}
                placeholder={r.placeholder}
                onChange={(e) => setText(e.target.value)}
              />
              {text.length > 0 && !valid && (
                <small>
                  <L en={`Enter at least ${r.minLength} characters.`} />
                </small>
              )}
            </label>
          )}
        </div>
        <footer className="ws-confirm-actions">
          <span data-cancel>
            <Button variant="secondary" onClick={cancel}>
              {r.cancelLabel}
            </Button>
          </span>
          <span data-confirm>
            <Button variant={r.tone === 'danger' ? 'danger' : 'primary'} disabled={!valid} onClick={confirm}>
              {r.confirmLabel}
            </Button>
          </span>
        </footer>
      </div>
    </div>
  );
}
