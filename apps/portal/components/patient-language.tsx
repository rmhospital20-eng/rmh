'use client';
import { usePathname } from 'next/navigation';
import { LanguageSwitch, L } from '@hms/ui';
export function PatientLanguageBar() {
  const path = usePathname();
  // Booking pages include the switch in their shared patient header; workspace pages include it in their single header.
  if (
    path === '/display' ||
    path === '/book' ||
    path === '/manage-booking' ||
    /^\/(doctor|staff|admin)(\/|$)/.test(path)
  )
    return null;
  return (
    <div className="portal-language-bar">
      <small>
        <L en="Language" hi="भाषा" />
      </small>
      <LanguageSwitch />
    </div>
  );
}
