'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { Icon, LanguageSwitch, LanguageLink, useLanguage } from '@hms/ui';
import { PatientBooking } from './patient-booking';
import { portalUrl } from '../lib/config';
export const websiteNav = [
  { en: 'Home', hi: 'मुखपृष्ठ', href: '/' },
  { en: 'About us', hi: 'हमारे बारे में', href: '/about' },
  { en: 'Doctors', hi: 'चिकित्सक', href: '/doctors' },
  { en: 'Medical services', hi: 'चिकित्सा सेवाएँ', href: '/services' },
  { en: 'Media & Community', hi: 'मीडिया और समुदाय', href: '/media-community' },
  { en: 'Contact', hi: 'संपर्क', href: '/contact' },
];
const subscribe = () => () => {};
export function WebsiteNavigation({
  bookable,
  patientAccess,
}: {
  bookable: boolean;
  patientAccess: boolean;
}) {
  const lang = useLanguage(),
    pathname = usePathname(),
    menu = useRef<HTMLDetailsElement>(null);
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const path = hydrated ? pathname.replace(/^\/(en|hi)(?=\/|$)/, '') || '/' : '';
  // Rewritten language URLs may differ during SSR; isolate the active marker until hydration.
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);
  const links = websiteNav.map((n) => (
    <LanguageLink
      key={n.href}
      href={n.href}
      aria-current={
        path && (n.href === '/' ? path === '/' : path === n.href || path.startsWith(n.href + '/'))
          ? 'page'
          : undefined
      }
    >
      {n[lang]}
    </LanguageLink>
  ));
  return (
    <>
      <nav aria-label={lang === 'hi' ? 'मुख्य नेविगेशन' : 'Main navigation'} className="desktop-nav">
        {links}
      </nav>
      <div className="nav-actions">
        <LanguageSwitch />
        <div className="header-booking">
          <PatientBooking enabled={bookable} compact />
        </div>
        <details
          className="mobile-menu"
          ref={menu}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && menu.current) {
              menu.current.open = false;
              menu.current.querySelector('summary')?.focus();
            }
          }}
        >
          <summary aria-label={lang === 'hi' ? 'नेविगेशन मेनू' : 'Navigation menu'}>
            <Icon name="menu" size={24} />
            <span>{lang === 'hi' ? 'मेनू' : 'Menu'}</span>
          </summary>
          <nav
            aria-label={lang === 'hi' ? 'मोबाइल नेविगेशन' : 'Mobile navigation'}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('a') && menu.current) menu.current.open = false;
            }}
          >
            {links}
            <LanguageLink href="/health-library">
              {lang === 'hi' ? 'स्वास्थ्य जानकारी' : 'Health library'}
            </LanguageLink>
            {patientAccess && (
              <LanguageLink href={`${portalUrl}/patient`}>
                {lang === 'hi' ? 'रोगी पोर्टल' : 'Patient portal'}
              </LanguageLink>
            )}
            <PatientBooking enabled={bookable} compact />
          </nav>
        </details>
      </div>
    </>
  );
}
