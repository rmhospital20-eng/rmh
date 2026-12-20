'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, downloadCsv, lastDays } from './shared';
import { Found, methods } from './billing-shared';
import { PrintData, PrintDocument } from './billing-print';
import { Pager, usePaged } from './pager';
/* ----------------------------------------------------------------------------------------------- desk tabs */
export type Dash = Record<string, number | string | boolean>;
export function DashboardTab({ open }: { open: (id: string) => void }) {
  const [date, setDate] = useState(localDay),
    [d, setD] = useState<Dash | null>(null),
    [q, setQ] = useState(''),
    [rows, setRows] = useState<Found[] | null>(null);
  const a = useAction();
  const load = async () => setD(await v2<Dash>('billing/dashboard?date=' + date));
  useEffect(() => {
    void a.run(load);
  }, [date]);
  const tiles: [string, string][] = [
    ['collectionsPaise', "Today's collections"],
    ['cashPaise', 'Cash'],
    ['onlinePaise', 'Online'],
    ['offlineDigitalPaise', 'UPI, card, transfer'],
    ['refundsPaise', 'Refunds'],
    ['netPaise', 'Net collection'],
    ['discountsPaise', 'Discounts'],
    ['outstandingPaise', 'Outstanding'],
  ];
  const counts: [string, string][] = [
    ['pendingReconciliation', 'Pending reconciliation'],
    ['duplicatePayments', 'Duplicate payments'],
    ['failedPayments', 'Failed payments'],
    ['pendingRefunds', 'Open refunds'],
    ['pendingReversals', 'Reversals to approve'],
    ['pendingTransfers', 'Transfers to approve'],
  ];
  return (
    <div className="stack">
      <Panel title="Billing today">
        <div className="queue-controls">
          <Field label="Date">
            <input type="date" value={date} max={localDay()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Button variant="secondary" onClick={() => void a.run(load)}>
            <L en={'Refresh'} />
          </Button>
          {d?.dayClosed ? (
            <Badge tone="green">
              <L en={'Cash closed'} />
            </Badge>
          ) : (
            <Badge tone="amber">
              <L en={'Cash open'} />
            </Badge>
          )}
        </div>
        {d && (
          <>
            <ul className="queue-summary" aria-label="Money">
              {tiles.map(([k, t]) => (
                <li key={k}>
                  <strong>{rupees(Number(d[k]))}</strong>
                  <span>
                    <L en={t} />
                  </span>
                </li>
              ))}
            </ul>
            <ul className="queue-summary" aria-label="Counts">
              {counts.map(([k, t]) => (
                <li key={k}>
                  <strong>{String(d[k])}</strong>
                  <span>
                    <L en={t} />
                  </span>
                </li>
              ))}
              <li>
                <strong>{String(d.outstandingCount)}</strong>
                <span>
                  <L en="Unpaid invoices" />
                </span>
              </li>
            </ul>
          </>
        )}
        {a.feedback}
      </Panel>
      <Panel title="Find an invoice">
        <form
          className="queue-controls"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () =>
              setRows(await v2<Found[]>('billing/find?q=' + encodeURIComponent(q.trim()))),
            );
          }}
        >
          <Field label="Booking reference, invoice or receipt number, MRN or patient name">
            <input required minLength={2} maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en={'Search'} />
          </Button>
        </form>
        {rows && !rows.length && (
          <Notice>
            <L en={'No matching invoice.'} />
          </Notice>
        )}
        <div className="ops-items">
          {rows?.map((r) => (
            <div key={r.appointmentId} className="ops-item">
              <strong>{r.patient}</strong> <span className="muted">{r.mrn}</span> · {r.invoiceNumber} ·{' '}
              {r.reference}
              <p>
                <Badge tone={r.invoiceStatus === 'settled' ? 'green' : 'amber'}>
                  {human(r.invoiceStatus)}
                </Badge>{' '}
                {r.doctor} · {rupees(r.money.netPaise)} · <L en="Balance due" />{' '}
                {rupees(r.money.balancePaise)}
              </p>
              <Button variant="secondary" onClick={() => open(r.appointmentId)}>
                <L en={'Open'} />
              </Button>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
export function Outstanding({ open }: { open: (id: string) => void }) {
  const [rows, setRows] = useState<
    {
      appointmentId: string;
      reference: string;
      invoiceNumber: string;
      issuedAt: string;
      patient: string;
      mrn: string;
      doctor: string;
      appointmentStatus: string;
      balancePaise: number;
      receivedPaise: number;
    }[]
  >([]);
  const a = useAction();
  const pagedRows = usePaged(rows);
  useEffect(() => {
    void a.run(async () => setRows(await v2('billing/outstanding')));
  }, []);
  return (
    <Panel title="Outstanding balances">
      {!rows.length && (
        <Notice>
          <L en={'Nothing is outstanding.'} />
        </Notice>
      )}
      <div className="ops-items">
        {pagedRows.rows.map((r) => (
          <div key={r.appointmentId} className="ops-item">
            <strong>{r.patient}</strong> <span className="muted">{r.mrn}</span> · {r.invoiceNumber}
            <p>
              {r.doctor} · {human(r.appointmentStatus)} · <L en="Balance due" />{' '}
              <strong>{rupees(r.balancePaise)}</strong>{' '}
              {r.receivedPaise > 0 && (
                <>
                  (<L en="part paid" /> {rupees(r.receivedPaise)})
                </>
              )}
            </p>
            <Button variant="secondary" onClick={() => open(r.appointmentId)}>
              <L en={'Open'} />
            </Button>
          </div>
        ))}
        <Pager {...pagedRows.pager} />
      </div>
      {a.feedback}
    </Panel>
  );
}
export function Registers() {
  const [kind, setKind] = useState<'invoice' | 'receipt' | 'credit_note' | 'payment'>('invoice'),
    [range, setRange] = useState(lastDays(30)),
    [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const a = useAction();
  const pagedRows = usePaged(rows);
  const load = () =>
    a.run(async () => setRows(await v2(`billing/register?kind=${kind}&from=${range.from}&to=${range.to}`)));
  useEffect(() => {
    void load();
  }, [kind]);
  const cols = rows[0] ? Object.keys(rows[0]).filter((k) => k !== 'id') : [];
  const show = (k: string, v: unknown) =>
    k.endsWith('Paise')
      ? rupees(Number(v))
      : k.endsWith('At') || k === 'at'
        ? v
          ? when(String(v))
          : ''
        : v === null || v === undefined
          ? ''
          : typeof v === 'boolean'
            ? v
              ? 'Yes'
              : 'No'
            : String(v);
  return (
    <Panel title="Registers">
      <div className="queue-controls">
        <Field label="Register">
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="invoice">
              <L en={'Invoices'} />
            </option>
            <option value="receipt">
              <L en={'Receipts'} />
            </option>
            <option value="credit_note">
              <L en={'Credit notes'} />
            </option>
            <option value="payment">
              <L en={'Payments'} />
            </option>
          </select>
        </Field>
        <Field label="From">
          <input
            type="date"
            value={range.from}
            onChange={(e) => setRange({ ...range, from: e.target.value })}
          />
        </Field>
        <Field label="To">
          <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </Field>
        <Button variant="secondary" onClick={() => void load()}>
          <L en={'Show'} />
        </Button>
        <Button
          variant="secondary"
          disabled={!rows.length}
          onClick={() =>
            downloadCsv(
              `${kind}-register-${range.from}-${range.to}.csv`,
              rows.map(({ id: _id, ...r }) => (void _id, r)),
            )
          }
        >
          <L en={'Download CSV'} />
        </Button>
      </div>
      {!rows.length && (
        <Notice>
          <L en={'No records in this range.'} />
        </Notice>
      )}
      {!!rows.length && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c} className={c.endsWith('Paise') ? 'n' : ''}>
                    {human(
                      c
                        .replace(/([A-Z])/g, ' $1')
                        .toLowerCase()
                        .replaceAll(' ', '_'),
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pagedRows.rows.map((r, i) => (
                <tr key={String(r.id ?? i)}>
                  {cols.map((c) => (
                    <td key={c} className={c.endsWith('Paise') ? 'n' : ''}>
                      {show(c, r[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager {...pagedRows.pager} />
      {a.feedback}
    </Panel>
  );
}
export type RefundRow = {
  id: string;
  status: string;
  kind: string;
  amountPaise: number;
  createdAt: string;
  note: string | null;
  decisionNote: string | null;
  attempts: number;
  payoutMethod: string | null;
  method: string;
  applied: boolean;
  invoiceNumber: string;
  reference: string;
  mine: boolean;
  creditNote: string | null;
  hasProviderId: boolean;
};
export function Refunds() {
  const [rows, setRows] = useState<RefundRow[]>([]),
    [note, setNote] = useState<Record<string, string>>({}),
    [payout, setPayout] = useState<Record<string, string>>({}),
    [ref, setRef] = useState<Record<string, string>>({}),
    [doc, setDoc] = useState<PrintData | null>(null);
  const a = useAction();
  const pagedRows = usePaged(rows);
  const load = async () => setRows(await v2<RefundRow[]>('billing/refunds'));
  useEffect(() => {
    void a.run(load);
  }, []);
  const go = (path: string, body: Record<string, unknown>, ok: string) =>
    a.run(async () => {
      await v2(path, body);
      await load();
    }, ok);
  return (
    <Panel title="Refunds">
      {doc && <PrintDocument data={doc} onClose={() => setDoc(null)} />}
      <Notice>
        <L
          en={
            'A refund is requested by one person and approved by another. A provider refund is only sent when the payment provider is configured.'
          }
        />
      </Notice>
      {!rows.length && (
        <Notice>
          <L en={'No refunds yet.'} />
        </Notice>
      )}
      <div className="ops-items">
        {pagedRows.rows.map((r) => (
          <div key={r.id} className="ops-item">
            <strong>{rupees(r.amountPaise)}</strong> · {human(r.kind)} · {r.invoiceNumber} · {r.reference}
            <p>
              <Badge
                tone={
                  r.status === 'processed'
                    ? 'green'
                    : r.status === 'failed' || r.status === 'rejected'
                      ? 'red'
                      : 'amber'
                }
              >
                {human(r.status)}
              </Badge>{' '}
              {r.method === 'razorpay' ? 'Online payment' : 'Paid at the hospital'}
              {!r.applied && (
                <>
                  {' '}
                  ·{' '}
                  <Badge tone="amber">
                    <L en={'Extra payment'} />
                  </Badge>
                </>
              )}{' '}
              {r.creditNote && <>· {r.creditNote}</>}
            </p>
            <p className="muted">
              {r.note} {r.decisionNote && <>· {r.decisionNote}</>} · {when(r.createdAt)}{' '}
              {r.attempts > 0 && <>· attempts {r.attempts}</>}
            </p>
            <div className="queue-actions">
              {r.status === 'requested' && (
                <>
                  <input
                    aria-label="Note"
                    placeholder="Note (required to reject)"
                    maxLength={300}
                    value={note[r.id] || ''}
                    onChange={(e) => setNote({ ...note, [r.id]: e.target.value })}
                  />
                  <Button
                    variant="secondary"
                    disabled={a.busy || r.mine}
                    onClick={() =>
                      void go(
                        'billing/refund/decide',
                        { id: r.id, approve: true, note: note[r.id] },
                        'Refund approved.',
                      )
                    }
                  >
                    <L en={'Approve'} />
                  </Button>
                  <Button
                    variant="danger"
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/refund/decide',
                        { id: r.id, approve: false, note: note[r.id] },
                        'Refund rejected.',
                      )
                    }
                  >
                    <L en={'Reject'} />
                  </Button>
                  {r.mine && (
                    <span className="muted">
                      <L en={'You requested this; another person approves it.'} />
                    </span>
                  )}
                </>
              )}
              {['approved', 'failed'].includes(r.status) && !r.hasProviderId && (
                <Button
                  disabled={a.busy}
                  onClick={() =>
                    void go(
                      'billing/refund/dispatch',
                      { id: r.id },
                      r.method === 'razorpay'
                        ? 'Refund sent to the provider.'
                        : 'Ready to pay out. Record the payout below.',
                    )
                  }
                >
                  {r.status === 'failed'
                    ? 'Retry'
                    : r.method === 'razorpay'
                      ? 'Send to provider'
                      : 'Start payout'}
                </Button>
              )}
              {r.status === 'processing' && r.method !== 'razorpay' && (
                <>
                  <select
                    aria-label="Payout method"
                    value={payout[r.id] || 'cash'}
                    onChange={(e) => setPayout({ ...payout, [r.id]: e.target.value })}
                  >
                    {methods.map(([k, t]) => (
                      <option key={k} value={k}>
                        {t}
                      </option>
                    ))}
                  </select>
                  {(payout[r.id] || 'cash') !== 'cash' && (
                    <input
                      aria-label="Reference"
                      placeholder="Reference"
                      maxLength={60}
                      value={ref[r.id] || ''}
                      onChange={(e) => setRef({ ...ref, [r.id]: e.target.value })}
                    />
                  )}
                  <Button
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/refund/complete',
                        { id: r.id, method: payout[r.id] || 'cash', reference: ref[r.id] || undefined },
                        'Payout recorded.',
                      )
                    }
                  >
                    <L en={'Mark paid out'} />
                  </Button>
                  <input
                    aria-label="Failure note"
                    placeholder="Why it failed"
                    maxLength={300}
                    value={note[r.id] || ''}
                    onChange={(e) => setNote({ ...note, [r.id]: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/refund/fail',
                        { id: r.id, note: note[r.id] },
                        'Marked as failed. It can be retried.',
                      )
                    }
                  >
                    <L en={'Mark failed'} />
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  void a.run(async () => setDoc(await v2<PrintData>(`document?kind=refund&id=${r.id}`)))
                }
              >
                <L en={'Acknowledgement'} />
              </Button>
            </div>
          </div>
        ))}
        <Pager {...pagedRows.pager} />
      </div>
      {a.feedback}
    </Panel>
  );
}
