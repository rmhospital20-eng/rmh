'use client';
import { usePathname } from 'next/navigation';
import { LanguageSwitch, L } from '@hms/ui';
export function PatientLanguageBar() {
  const path = usePathname();
  // Booking pages include the switch in their shared patient header.
  if (path === '/display' || path === '/book' || path === '/manage-booking') return null;
  return (
    <div className="portal-language-bar">
      <small>
        <L en="Language" hi="भाषा" />
      </small>
      <LanguageSwitch />
    </div>
  );
}
