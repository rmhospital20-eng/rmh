'use client';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Brand, Icon, L, brand } from '@hms/ui';
import { human } from './client';
import { ProfileMenu } from './profile-menu';
import { groupNav, navDescriptions, type NavItem } from '../../lib/workspace-nav';
import type { StaffContext } from '../../lib/server/supabase';
import type { Role } from '@hms/types';

const NAV_SCROLL_KEY = 'hms.nav.scroll';
const NAV_COLLAPSED_KEY = 'hms.nav.collapsed';

// The collapsed choice lives on <html> (set before first paint by layout.tsx); components read it from there.
const watchCollapsed = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
};
const isCollapsed = () => document.documentElement.classList.contains('ws-collapsed');

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';

/**
 * One frame for every staff, doctor and admin screen: grouped sidebar, page header, and a drawer on small screens.
 * Pages render only their own content inside it.
 */
export function WorkspaceShell({
  role,
  current,
  nav,
  context,
  websiteUrl,
  title,
  children,
}: {
  role: Role;
  current: string;
  nav: NavItem[];
  context?: StaffContext;
  websiteUrl?: string;
  title?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const collapsed = useSyncExternalStore(watchCollapsed, isCollapsed, () => false);
  const navRef = useRef<HTMLElement>(null);
  const groups = groupNav(nav);
  const active = nav.find((n) => n.id === current);
  const name = context?.name || brand.officialName;
  const signIn = context?.mfaRequired === false ? 'Signed in with password' : 'Signed in with MFA';
  const roles = context?.roles ?? [];
  const roleLabel = roles.length ? roles.map(human).join(', ') : human(role);
  const switches = [
    roles.includes('doctor') && role !== 'doctor' && { href: '/doctor/overview', label: 'Doctor workspace' },
    roles.includes('super_admin') &&
      role !== 'admin' && { href: '/admin/overview', label: 'Admin workspace' },
    roles.some((r) => ['receptionist', 'billing', 'nurse', 'content_manager'].includes(r)) &&
      role !== 'staff' && { href: '/staff/overview', label: 'Staff workspace' },
  ].filter(Boolean) as { href: string; label: string }[];

  // Every menu click loads a new page, which would put the sidebar back at the top.
  // Keep where the reader had scrolled to, and make sure the open page's link is in view.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const saved = Number(sessionStorage.getItem(NAV_SCROLL_KEY));
    if (saved > 0) nav.scrollTop = saved;
    const link = nav.querySelector<HTMLElement>('a.is-active');
    if (link) {
      const top = link.offsetTop - nav.offsetTop;
      if (top < nav.scrollTop || top + link.offsetHeight > nav.scrollTop + nav.clientHeight)
        nav.scrollTop = Math.max(0, top - nav.clientHeight / 2);
    }
  }, []);

  // The drawer closes on Escape and the page behind it does not scroll while it is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  // Desktop only: the sidebar shrinks to an icon rail. The choice is remembered, and layout.tsx applies it before first paint.
  function toggleCollapsed() {
    const next = !collapsed;
    document.documentElement.classList.toggle('ws-collapsed', next);
    try {
      localStorage.setItem(NAV_COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      /* private mode: the choice just is not remembered */
    }
  }

  return (
    <div className="ws-shell">
      <header className="ws-mobilebar">
        <button
          type="button"
          className="ws-iconbtn"
          aria-label="Open navigation"
          aria-expanded={open}
          aria-controls="ws-sidebar"
          onClick={() => setOpen(true)}
        >
          <Icon name="menu" size={22} />
        </button>
        <Brand href={websiteUrl || '/login'} />
        <ProfileMenu
          compact
          name={name}
          initials={initials(name)}
          roleLabel={roleLabel}
          signIn={signIn}
          switches={switches}
        />
      </header>
      <header className="ws-header">
        <Brand href={websiteUrl || '/login'} />
        <div className="ws-header-side">
          <ProfileMenu
            name={name}
            initials={initials(name)}
            roleLabel={roleLabel}
            signIn={signIn}
            switches={switches}
          />
        </div>
      </header>
      {open && <div className="ws-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside id="ws-sidebar" className={`ws-sidebar${open ? ' is-open' : ''}`} aria-label="Workspace">
        <div className="ws-sidebar-head">
          <Brand href={websiteUrl || '/login'} />
          <button
            type="button"
            className="ws-iconbtn ws-close"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        <nav
          ref={navRef}
          className="ws-nav"
          aria-label="Workspace navigation"
          onScroll={(e) => sessionStorage.setItem(NAV_SCROLL_KEY, String(e.currentTarget.scrollTop))}
        >
          {groups.map((g) => (
            <div className="ws-nav-group" key={g.label || 'top'}>
              {g.label && (
                <p className="ws-nav-label">
                  <L en={g.label} />
                </p>
              )}
              {g.items.map((n) => (
                <a
                  key={n.id}
                  href={`/${role}/${n.id}`}
                  className={n.id === current ? 'is-active' : ''}
                  aria-current={n.id === current ? 'page' : undefined}
                  title={n.label}
                  onClick={() => setOpen(false)}
                >
                  <Icon name={n.icon} size={18} />
                  <span>
                    <L en={n.label} />
                  </span>
                </a>
              ))}
            </div>
          ))}
        </nav>
        <button
          type="button"
          className="ws-edge-toggle"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-pressed={collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <Icon name="chevron" size={14} />
        </button>
      </aside>
      <main id="main" className="ws-main">
        <header className="ws-pagehead">
          <div>
            <h1>
              <L en={title || active?.label || 'Module not available'} />
            </h1>
            {navDescriptions[current] && (
              <p>
                <L en={navDescriptions[current]} />
              </p>
            )}
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
