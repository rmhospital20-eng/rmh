'use client';
import { useEffect, useState } from 'react';
import { Brand, Button, Notice, L, brand } from '@hms/ui';
import { api, message, type BookingRecord } from './client';
import { BookingRecords } from './booking-records';
export function MyBookings({ websiteUrl }: { websiteUrl: string }) {
  const [rows, setRows] = useState<BookingRecord[]>([]),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(false);
  const refresh = async () => {
    setRows(await api<BookingRecord[]>('bookings'));
    setLoaded(true);
    setError('');
  };
  useEffect(() => {
    void refresh().catch((e) => {
      setLoaded(true);
      setError(message(e));
    });
  }, []);
  return (
    <main id="main" className="booking-container stack">
      <a className="back-link" href="/patient">
        <L en={'Patient records & preferences'} />
      </a>
      <Brand name={process.env.NEXT_PUBLIC_HOSPITAL_NAME || brand.officialName} href={websiteUrl} />
      <div className="live-card-head">
        <h1>
          <L en="My appointments" />
        </h1>
        <div className="live-actions">
          <Button href="/book">
            <L en="Book a visit" />
          </Button>
          <Button
            variant="secondary"
            onClick={async () => {
              await api('auth/logout', {});
              window.location.replace('/book');
            }}
          >
            <L en="Sign out" />
          </Button>
        </div>
      </div>
      {error && (
        <Notice tone="warning">
          {error}{' '}
          <a href="/book" className="back-link">
            <L en="Verify your mobile to continue." />
          </a>
        </Notice>
      )}
      {loaded && !error && (
        <>
          <BookingRecords rows={rows} refresh={refresh} />
          <Button variant="secondary" onClick={() => void refresh().catch((e) => setError(message(e)))}>
            <L en="Refresh status" />
          </Button>
        </>
      )}
    </main>
  );
}
