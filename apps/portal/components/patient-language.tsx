'use client';
import { usePathname } from 'next/navigation';
import { LanguageSwitch, L } from '@hms/ui';
export function PatientLanguageBar() {
  const path = usePathname();
  if (
    !['/book', '/manage-booking', '/my-bookings', '/patient'].some(
      (p) => path === p || path.startsWith(p + '/'),
    )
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
