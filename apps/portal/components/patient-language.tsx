'use client';
import { usePathname } from 'next/navigation';
import { LanguageSwitch, L } from '@hms/ui';
export function PatientLanguageBar() {
  const path = usePathname();
  if (path === '/display') return null;
  return (
    <div className="portal-language-bar">
      <small>
        <L en="Language" hi="भाषा" />
      </small>
      <LanguageSwitch />
    </div>
  );
}
