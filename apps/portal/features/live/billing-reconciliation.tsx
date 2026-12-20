'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { toPaise } from './billing-shared';
import { Pager, usePaged } from './pager';
export type Issue = {
  id: string;
  kind: string;
  status: string;
  amountPaise: number | null;
  detail: string | null;
  resolution: string | null;
  createdAt: string;
  invoiceNumber: string | null;
  reference: string | null;
  refundStatus: string | null;
  providerPaymentId: string | null;
};
export type Reversal = {
  id: string;
  status: string;
  reason: string;
  amountPaise: number;
  requestedAt: string;
  method: string;
  reference: string | null;
  invoiceNumber: string;
  requestedBy: string;
  mine: boolean;
};
export type Transfer = {
  id: string;
  status: string;
  reason: string;
  receivedPaise: number;
  newFeePaise: number;
  carriedPaise: number;
  additionalDuePaise: number;
  refundDuePaise: number;
  requestedAt: string;
  reference: string;
  patient: string;
  fromDoctor: string;
  toDoctor: string;
  mine: boolean;
};
export function Reconciliation() {
  const [issues, setIssues] = useState<Issue[]>([]),
    [revs, setRevs] = useState<Reversal[]>([]),
    [xfers, setXfers] = useState<Transfer[]>([]),
    [note, setNote] = useState<Record<string, string>>({});
  const a = useAction();
  const pagedXfers = usePaged(xfers);
  const pagedRevs = usePaged(revs);
  const pagedIssues = usePaged(issues);
  const load = async () => {
    const [i, r, t] = await Promise.all([
      v2<Issue[]>('billing/issues'),
      v2<Reversal[]>('billing/reversals'),
      v2<Transfer[]>('billing/transfers'),
    ]);
    setIssues(i);
    setRevs(r);
    setXfers(t);
  };
  useEffect(() => {
    void a.run(load);
  }, []);
  const go = (path: string, body: Record<string, unknown>, ok: string) =>
    a.run(async () => {
      await v2(path, body);
      await load();
    }, ok);
  return (
    <div className="stack">
      <Panel title="Reconciliation issues">
        <Notice>
          <L
            en={
              'Extra or late payments never change a paid booking. Each one is recorded here until it is refunded or explained.'
            }
          />
        </Notice>
        {!issues.length && (
          <Notice>
            <L en={'No issues.'} />
          </Notice>
        )}
        <div className="ops-items">
          {pagedIssues.rows.map((i) => (
            <div key={i.id} className="ops-item">
              <strong>{human(i.kind)}</strong> {i.amountPaise !== null && rupees(i.amountPaise)} ·{' '}
              {i.invoiceNumber} {i.reference && `· ${i.reference}`}
              <p>
                <Badge tone={['resolved', 'dismissed'].includes(i.status) ? 'green' : 'amber'}>
                  {human(i.status)}
                </Badge>{' '}
                {i.detail} {i.refundStatus && <>· refund {human(i.refundStatus)}</>}
              </p>
              {i.resolution && <p className="muted">{i.resolution}</p>}
              {i.status === 'open' && (
                <div className="queue-actions">
                  {i.kind === 'duplicate_capture' || i.kind === 'late_capture' ? (
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() => void go('billing/issue/refund', { id: i.id }, 'Refund requested.')}
                    >
                      <L en={'Refund the extra payment'} />
                    </Button>
                  ) : null}
                  <input
                    aria-label="Resolution"
                    placeholder="How it was resolved"
                    maxLength={300}
                    value={note[i.id] || ''}
                    onChange={(e) => setNote({ ...note, [i.id]: e.target.value })}
                  />
                  <Button
                    variant="ghost"
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/issue/resolve',
                        { id: i.id, resolution: note[i.id], dismiss: false },
                        'Marked resolved.',
                      )
                    }
                  >
                    <L en={'Resolved'} />
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/issue/resolve',
                        { id: i.id, resolution: note[i.id], dismiss: true },
                        'Dismissed.',
                      )
                    }
                  >
                    <L en={'Dismiss'} />
                  </Button>
                </div>
              )}
            </div>
          ))}
          <Pager {...pagedIssues.pager} />
        </div>
      </Panel>
      <Panel title="Payment reversals">
        {!revs.length && (
          <Notice>
            <L en={'No reversal requests.'} />
          </Notice>
        )}
        <div className="ops-items">
          {pagedRevs.rows.map((r) => (
            <div key={r.id} className="ops-item">
              <strong>{rupees(r.amountPaise)}</strong> · {human(r.method)} {r.reference} · {r.invoiceNumber}
              <p>
                <Badge tone={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : 'amber'}>
                  {human(r.status)}
                </Badge>{' '}
                {r.reason} · {r.requestedBy} · {when(r.requestedAt)}
              </p>
              {r.status === 'requested' && (
                <div className="queue-actions">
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
                        'billing/reversal/decide',
                        { id: r.id, approve: true, note: note[r.id] },
                        'Payment reversed.',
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
                        'billing/reversal/decide',
                        { id: r.id, approve: false, note: note[r.id] },
                        'Reversal rejected.',
                      )
                    }
                  >
                    <L en={'Reject'} />
                  </Button>
                </div>
              )}
            </div>
          ))}
          <Pager {...pagedRevs.pager} />
        </div>
      </Panel>
      <Panel title="Paid visit transfers">
        {!xfers.length && (
          <Notice>
            <L en={'No transfer requests.'} />
          </Notice>
        )}
        <div className="ops-items">
          {pagedXfers.rows.map((t) => (
            <div key={t.id} className="ops-item">
              <strong>{t.patient}</strong> · {t.reference} · {t.fromDoctor} → {t.toDoctor}
              <p>
                <Badge tone={t.status === 'completed' ? 'green' : t.status === 'rejected' ? 'red' : 'amber'}>
                  {human(t.status)}
                </Badge>{' '}
                Paid {rupees(t.receivedPaise)} · new fee {rupees(t.newFeePaise)} · carried{' '}
                {rupees(t.carriedPaise)}
                {t.additionalDuePaise > 0 && <> · additional {rupees(t.additionalDuePaise)}</>}
                {t.refundDuePaise > 0 && <> · refund due {rupees(t.refundDuePaise)}</>}
              </p>
              <p className="muted">{t.reason}</p>
              {t.status === 'requested' && (
                <div className="queue-actions">
                  <input
                    aria-label="Note"
                    placeholder="Note (required to reject)"
                    maxLength={300}
                    value={note[t.id] || ''}
                    onChange={(e) => setNote({ ...note, [t.id]: e.target.value })}
                  />
                  <Button
                    disabled={a.busy}
                    onClick={() =>
                      void go(
                        'billing/transfer/decide',
                        { id: t.id, approve: true, note: note[t.id] },
                        'Transfer approved and completed.',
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
                        'billing/transfer/decide',
                        { id: t.id, approve: false, note: note[t.id] },
                        'Transfer rejected.',
                      )
                    }
                  >
                    <L en={'Reject'} />
                  </Button>
                </div>
              )}
            </div>
          ))}
          <Pager {...pagedXfers.pager} />
        </div>
      </Panel>
      {a.feedback}
    </div>
  );
}
export type CashPreview = {
  date: string;
  openingPaise: number;
  hasPrior: boolean;
  receiptsPaise: number;
  refundsPaise: number;
  reversalsPaise: number;
  expectedPaise: number;
  closed: boolean;
};
export type Closing = {
  id: string;
  businessDate: string;
  openingPaise: number;
  receiptsPaise: number;
  refundsPaise: number;
  reversalsPaise: number;
  expectedPaise: number;
  countedPaise: number;
  differencePaise: number;
  explanation: string | null;
  closedAt: string;
  closedBy: string;
};
export function CashClosing() {
  const [date, setDate] = useState(localDay),
    [p, setP] = useState<CashPreview | null>(null),
    [hist, setHist] = useState<Closing[]>([]),
    [counted, setCounted] = useState(''),
    [opening, setOpening] = useState(''),
    [why, setWhy] = useState('');
  const a = useAction();
  const pagedHist = usePaged(hist);
  const load = async () => {
    setP(await v2<CashPreview>('billing/cash?date=' + date));
    setHist(await v2<Closing[]>('billing/cash/history'));
  };
  useEffect(() => {
    void a.run(load);
  }, [date]);
  const diff =
    p && counted !== ''
      ? toPaise(counted) -
        (p.expectedPaise + (!p.hasPrior && opening !== '' ? toPaise(opening) - p.openingPaise : 0))
      : 0;
  return (
    <div className="stack">
      <Panel title="Daily cash closing">
        <Field label="Business date">
          <input type="date" max={localDay()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {p && (
          <>
            <table className="ledger">
              <tbody>
                <tr>
                  <td>
                    <L en={'Opening balance'} />
                  </td>
                  <td className="n">{rupees(p.openingPaise)}</td>
                </tr>
                <tr>
                  <td>
                    <L en={'Cash received'} />
                  </td>
                  <td className="n">{rupees(p.receiptsPaise)}</td>
                </tr>
                <tr>
                  <td>
                    <L en={'Cash refunds paid out'} />
                  </td>
                  <td className="n">−{rupees(p.refundsPaise)}</td>
                </tr>
                <tr>
                  <td>
                    <L en={'Reversals of cash entries'} />
                  </td>
                  <td className="n">−{rupees(p.reversalsPaise)}</td>
                </tr>
                <tr className="tot">
                  <td>
                    <L en={'Expected in the drawer'} />
                  </td>
                  <td className="n">{rupees(p.expectedPaise)}</td>
                </tr>
              </tbody>
            </table>
            {p.closed ? (
              <Notice tone="success">
                <L en={'This day is closed. Closed records are never edited.'} />
              </Notice>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void a.run(async () => {
                    await v2('billing/cash/close', {
                      date,
                      countedPaise: toPaise(counted),
                      openingPaise: !p.hasPrior && opening !== '' ? toPaise(opening) : null,
                      explanation: why || undefined,
                    });
                    await load();
                  }, 'Day closed.');
                }}
              >
                {!p.hasPrior && (
                  <Field label="Opening balance (first closing only, ₹)">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={opening}
                      onChange={(e) => setOpening(e.target.value)}
                    />
                  </Field>
                )}
                <Field label="Counted cash (₹)">
                  <input
                    type="number"
                    required
                    step="0.01"
                    min="0"
                    value={counted}
                    onChange={(e) => setCounted(e.target.value)}
                  />
                </Field>
                {counted !== '' && diff !== 0 && (
                  <Field label={`Difference ${rupees(diff)}: explain (required)`}>
                    <input
                      required
                      minLength={3}
                      maxLength={300}
                      value={why}
                      onChange={(e) => setWhy(e.target.value)}
                    />
                  </Field>
                )}
                <Button type="submit" disabled={a.busy || counted === ''}>
                  <L en={'Close the day'} />
                </Button>
              </form>
            )}
          </>
        )}
        {a.feedback}
      </Panel>
      <Panel title="Closing history">
        {!hist.length && (
          <Notice>
            <L en={'No closings yet.'} />
          </Notice>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>
                  <L en={'Date'} />
                </th>
                <th className="n">
                  <L en={'Expected'} />
                </th>
                <th className="n">
                  <L en={'Counted'} />
                </th>
                <th className="n">
                  <L en={'Difference'} />
                </th>
                <th>
                  <L en={'Explanation'} />
                </th>
                <th>
                  <L en={'Closed by'} />
                </th>
              </tr>
            </thead>
            <tbody>
              {pagedHist.rows.map((h) => (
                <tr key={h.id}>
                  <td>{h.businessDate}</td>
                  <td className="n">{rupees(h.expectedPaise)}</td>
                  <td className="n">{rupees(h.countedPaise)}</td>
                  <td className="n">{rupees(h.differencePaise)}</td>
                  <td>{h.explanation}</td>
                  <td>
                    {h.closedBy} · {when(h.closedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager {...pagedHist.pager} />
      </Panel>
    </div>
  );
}
