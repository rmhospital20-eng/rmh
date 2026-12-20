'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon, L } from '@hms/ui';

/** Square icon button for a table row. The label is the tooltip and the accessible name. */
export function IconAction({
  icon,
  label,
  onClick,
  tone = 'neutral',
  disabled,
  pressed,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  tone?: 'neutral' | 'danger';
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ws-iconact${tone === 'danger' ? ' is-danger' : ''}`}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

/** Centered dialog for work that needs more room than a table cell (an invoice, a reschedule). */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="ws-dialog"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="ws-dialog-panel" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>
            <L en={title} />
          </h2>
          <button type="button" className="ws-iconbtn" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="ws-dialog-body">{children}</div>
      </div>
    </div>
  );
}

export const METHODS: [string, string][] = [
  ['cash', 'Cash'],
  ['upi_offline', 'UPI received'],
  ['card_offline', 'Card received'],
  ['bank_transfer', 'Bank transfer'],
];

/** "Collect ₹500" button that opens a short list of payment methods; choosing one records the payment. */
export function CollectMenu({
  amount,
  disabled,
  reference,
  onPick,
}: {
  amount: string;
  disabled?: boolean;
  reference: string;
  onPick: (method: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="ws-collect" ref={box}>
      <button
        type="button"
        className="ws-collect-btn"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Collect payment for ${reference}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="wallet" size={15} />
        <span>
          <L en="Collect" /> {amount}
        </span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="ws-menu" role="menu">
          <p>
            <L en="Payment received by" />
          </p>
          {METHODS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(value);
              }}
            >
              <L en={label} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
