'use client';
import { useEffect, useState } from 'react';
import { Button, Notice, L } from '@hms/ui';
import { api, type BookingRecord } from './client';
import { BookingRecords } from './booking-records';
import { Tabs, Panel, useAction } from './shared';
export function PatientOverview() {
  const [rows, setRows] = useState<BookingRecord[]>([]),
    [tab, setTab] = useState<'upcoming' | 'completed' | 'all'>('upcoming'),
    [loaded, setLoaded] = useState(false);
  const a = useAction();
  const refresh = async () => {
    setRows(await api<BookingRecord[]>('bookings'));
    setLoaded(true);
  };
  useEffect(() => {
    void a.run(refresh);
  }, []);
  const shown = rows.filter(
    (r) =>
      tab === 'all' ||
      (tab === 'completed'
        ? r.status === 'completed'
        : ['held', 'confirmed', 'checked_in', 'in_consultation'].includes(r.status)),
  );
  return (
    <Panel title="Your appointments">
      {a.feedback}
      <div className="live-actions">
        <Button href="/book">Book appointment</Button>
        <Button href="/manage-booking" variant="secondary">
          Manage appointment
        </Button>
        <Button href="/my-bookings" variant="secondary">
          All bookings and refunds
        </Button>
      </div>
      <Tabs
        tabs={[
          ['upcoming', 'Upcoming'],
          ['completed', 'Completed'],
          ['all', 'All appointments'],
        ]}
        value={tab}
        onChange={setTab}
        label="Appointment views"
      />
      {loaded ? (
        <BookingRecords rows={shown} refresh={refresh} />
      ) : (
        <p>
          <L en="Loading your appointments…" hi="आपके अपॉइंटमेंट लोड हो रहे हैं…" />
        </p>
      )}
      <Notice>
        Visit updates and refund status are available with each appointment. Prescription corrections remain
        visible in the records section until acknowledged.
      </Notice>
    </Panel>
  );
}
