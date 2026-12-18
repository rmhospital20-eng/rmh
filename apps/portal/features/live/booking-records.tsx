'use client';
import { useEffect, useRef, useState } from 'react';
import { Brand, Button, Notice, Badge, L } from '@hms/ui';
import { api, when, rupees, human, message, type BookingRecord } from './client';
import { CancelBookingButton } from './manage-booking';
import { MoveAppointment, InvoiceButton } from './care-panel';
import { checkout } from './booking-checkout';
export function BookingRecords({
  rows,
  refresh,
  externalBusy = false,
}: {
  rows: BookingRecord[];
  refresh: () => Promise<void>;
  externalBusy?: boolean;
}) {
  const [busy, setBusy] = useState(''),
    [err, setErr] = useState(''),
    [printId, setPrintId] = useState(''),
    [location, setLocation] = useState<{ name?: string; address?: string; arrivalInstructions?: string }>({});
  useEffect(() => {
    void api<typeof location>('public/settings')
      .then((v) => setLocation(v || {}))
      .catch(() => {});
  }, []);
  const locked = useRef(false);
  async function action(row: BookingRecord, kind: 'pay' | 'recover') {
    if (locked.current || externalBusy) return;
    locked.current = true;
    setBusy(row.id);
    setErr('');
    try {
      if (kind === 'pay') await checkout(row.id, refresh, setErr);
      else if (row.orderId) await api('payments/recover', { orderId: row.orderId });
      await refresh();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy('');
      locked.current = false;
    }
  }
  return (
    <div className={`stack booking-records ${printId ? 'has-print-selection' : ''}`}>
      {err && (
        <div role="alert" className="form-error">
          {err}
        </div>
      )}
      {rows.length === 0 && (
        <Notice>
          <L en="No bookings yet." />
        </Notice>
      )}
      {rows.map((r) => (
        <article className={`surface live-record ${printId === r.id ? 'selected-print' : ''}`} key={r.id}>
          <header className="appointment-print-heading">
            <Brand />
            <h2>{location.name || 'RM Hospital'}</h2>
            <p>{location.address}</p>
          </header>
          <div className="live-card-head">
            <div>
              <h3>{r.doctor}</h3>
              <p>
                {when(r.startsAt)} · {r.patient}
              </p>
            </div>
            <Badge tone={r.status === 'confirmed' ? 'green' : r.status === 'held' ? 'amber' : 'neutral'}>
              {human(r.status)}
            </Badge>
          </div>
          <dl className="live-dl">
            <dt>
              <L en="Booking reference" />
            </dt>
            <dd>{r.reference}</dd>
            <dt>
              <L en="Patient number" />
            </dt>
            <dd>{r.mrn || '—'}</dd>
            <dt>
              <L en="Consultation" />
            </dt>
            <dd>{rupees(r.feePaise)}</dd>
            <dt>
              <L en="Payment" />
            </dt>
            <dd>{human(r.paymentStatus)}</dd>
            <dt>
              <L en="Invoice reference" />
            </dt>
            <dd>{r.invoiceNumber}</dd>
          </dl>
          {r.status === 'held' && r.expiresAt && (
            <p className="text-sm">
              Slot held until {when(r.expiresAt)}. Confirmation requires captured payment.
            </p>
          )}
          {['needs_review', 'order_pending_review'].includes(r.paymentStatus) && (
            <Notice tone="warning">
              <L
                en={
                  'Payment requires review. Do not make another payment until reception has checked your booking.'
                }
              />
            </Notice>
          )}
          <p className="appointment-arrival">{location.arrivalInstructions}</p>
          <div className="live-actions">
            {r.status === 'held' && r.paymentStatus === 'unpaid' && r.paymentChoice === 'online' && (
              <Button disabled={!!busy || externalBusy} onClick={() => void action(r, 'pay')}>
                {busy === r.id ? 'Processing…' : 'Pay securely'}
              </Button>
            )}
            {r.orderId && r.paymentStatus !== 'paid' && (
              <Button
                disabled={!!busy || externalBusy}
                variant="secondary"
                onClick={() => void action(r, 'recover')}
              >
                <L en="Check payment" />
              </Button>
            )}
            <CancelBookingButton row={r} onDone={refresh} disabled={!!busy || externalBusy} />
            {r.status === 'confirmed' && (
              <Button
                variant="secondary"
                onClick={() => {
                  setPrintId(r.id);
                  requestAnimationFrame(() => window.print());
                }}
              >
                <L en="Print confirmation" />
              </Button>
            )}
            {!r.delegated && <InvoiceButton id={r.id} />}
            {r.status === 'confirmed' && !r.delegated && <MoveAppointment id={r.id} onDone={refresh} />}
          </div>
        </article>
      ))}
    </div>
  );
}
