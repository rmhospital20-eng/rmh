'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Avatar, Icon, L } from '@hms/ui';
import { api } from './client';

export type WorkspaceSwitch = { href: string; label: string };

/**
 * Account menu in the workspace header: who is signed in, the other workspaces they can open, and Sign out.
 * Opens on click, closes on Escape, an outside click, or when focus leaves; arrow keys move between items.
 */
export function ProfileMenu({
  name,
  initials,
  roleLabel,
  signIn,
  switches,
  compact,
}: {
  name: string;
  initials: string;
  roleLabel: string;
  /** How this session was opened, e.g. "Signed in with password". */
  signIn: string;
  switches: WorkspaceSwitch[];
  /** Avatar only (mobile bar). */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api('auth/logout', {});
      window.location.replace('/login');
    } catch {
      setBusy(false);
      setError('Could not sign out. Check your connection and try again.');
    }
  }

  return (
    <div
      className="ws-profile"
      ref={box}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`ws-profile-btn${compact ? ' is-compact' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar initials={initials} size="sm" />
        {!compact && (
          <span className="ws-profile-who">
            <strong>{name}</strong>
            <small>{roleLabel}</small>
          </span>
        )}
        {!compact && <Icon name="down" size={14} />}
      </button>
      {open && (
        <div className="ws-profile-menu" id={menuId} role="menu" aria-label="Account" onKeyDown={onMenuKey}>
          <div className="ws-profile-card">
            <Avatar initials={initials} />
            <span>
              <strong>{name}</strong>
              <small>{roleLabel}</small>
            </span>
          </div>
          <p className="ws-profile-signin">
            <Icon name="lock" size={13} />
            <L en={signIn} />
          </p>
          {switches.length > 0 && (
            <div className="ws-profile-group">
              <p>
                <L en="Switch workspace" />
              </p>
              {switches.map((s) => (
                <a key={s.href} href={s.href} role="menuitem">
                  <Icon name="arrow" size={16} />
                  <L en={s.label} />
                </a>
              ))}
            </div>
          )}
          <div className="ws-profile-group">
            {/* aria-disabled, not disabled: a disabled button drops focus, which would close the menu and hide a failure message. */}
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              aria-disabled={busy}
              onClick={signOut}
            >
              <Icon name="logout" size={16} />
              {busy ? <L en="Signing out…" /> : <L en="Sign out" />}
            </button>
          </div>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
