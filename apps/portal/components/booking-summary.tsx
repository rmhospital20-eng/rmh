'use client';
import { useEffect, useState } from 'react';
import { Icon, L } from '@hms/ui';
export function BookingSummary({ children, total }: { children: React.ReactNode; total?: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 761px)');
    const sync = () => setOpen(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return (
    <details
      className="booking-summary-disclosure"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span>
          <Icon name="calendar" size={17} />
          <L en="Appointment summary" hi="अपॉइंटमेंट का विवरण" />
        </span>
        {total && <strong>{total}</strong>}
        <Icon name="down" size={16} />
      </summary>
      <div className="booking-summary-content">{children}</div>
    </details>
  );
}
