'use client';
import { useEffect, useState } from 'react';
import { brand, Brand, Button, Field, Notice, Badge, L, useLanguage } from '@hms/ui';
import { refundTimingText, type RefundTiming } from '../../lib/refund-presentation';
import { localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs, downloadCsv, lastDays } from './shared';
import { RefundTimingSettings } from './refund-timing-settings';

// Phase 3: billing workspace and printable financial documents. Amounts are integer paise from the database and are only
// formatted here. Every action is authorised again by the database function behind its route.

type Money = {
  invoiceStatus: string;
  totalPaise: number;
  chargesPaise: number;
  discountsPaise: number;
  creditNotesPaise: number;
  netPaise: number;
  receivedPaise: number;
  refundedPaise: number;
  transferredOutPaise: number;
  netReceivedPaise: number;
  balancePaise: number;
  overpaidPaise: number;
};
type Header = {
  legalName: string;
  branch: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  gstRegistered: boolean;
  gstin: string | null;
  taxNote: string | null;
};
type Detail = {
  header: Header;
  invoice: {
    id: string;
    number: string;
    status: string;
    issuedAt: string;
    appointmentId: string;
    reference: string;
    appointmentStatus: string;
    source: string;
  };
  patient: { name: string; mrn: string };
  doctor: string;
  items: { description: string; quantity: number; unitPaise: number; totalPaise: number }[];
  adjustments: {
    kind: string;
    description: string;
    quantity: number;
    amountPaise: number;
    reason: string | null;
    at: string;
  }[];
  payments: {
    id: string;
    method: string;
    label: string | null;
    reference: string | null;
    amountPaise: number;
    status: string;
    applied: boolean;
    at: string | null;
    receiptId: string | null;
    receiptNumber: string | null;
    by: string | null;
  }[];
  refunds: { id: string; status: string; kind: string; amountPaise: number; at: string; paymentId: string }[];
  creditNotes: {
    id: string;
    number: string;
    kind: string;
    amountPaise: number;
    reason: string;
    at: string;
  }[];
  reversals: { id: string; status: string; paymentId: string; reason: string }[];
  money: Money;
};
type Found = {
  appointmentId: string;
  reference: string;
  appointmentStatus: string;
  source: string;
  invoiceNumber: string;
  invoiceStatus: string;
  patient: string;
  mrn: string;
  doctor: string;
  issuedAt: string;
  money: Money;
};
type Service = { id: string; code: string; name: string; pricePaise: number; active: boolean };
type FinanceSettings = {
  fyStartMonth: number;
  numberScope: string;
  invoicePrefix: string;
  receiptPrefix: string;
  creditNotePrefix: string;
  gstRegistered: boolean;
  gstin: string | null;
  taxNote: string | null;
  refundEtaMinDays: number;
  refundEtaMaxDays: number;
  discountApprovalPaise: number;
  offlineMethods: string[];
  legalName: string | null;
  addressText: string | null;
  phone: string | null;
  email: string | null;
  services: Service[];
};
const methods: [string, string][] = [
  ['cash', 'Cash'],
  ['upi_offline', 'UPI (recorded by staff)'],
  ['card_offline', 'Card (recorded by staff)'],
  ['bank_transfer', 'Bank transfer'],
  ['other_offline', 'Other'],
];
const needsReference = (m: string) => ['upi_offline', 'card_offline', 'bank_transfer'].includes(m);
const toPaise = (v: string) => Math.round(Number(v) * 100);
const fmtMethod = (m: string, label?: string | null) =>
  label ? `${human(m)} (${label})` : m === 'razorpay' ? 'Online (Razorpay)' : human(m);

/* ----------------------------------------------------------------------------------------------- printable documents */
export type PrintData = Record<string, unknown> & { kind: string; header: Header };
const css = `body{font-family:system-ui,sans-serif;margin:24px;color:#14323a}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{padding:6px 8px;border-bottom:1px solid #d6e2e0;text-align:left;font-size:13px}td.n,th.n{text-align:right}.muted{color:#5b7378;font-size:12px}.tot td{font-weight:700}`;
export function PrintDocument({ data, onClose }: { data: PrintData; onClose?: () => void }) {
  const language = useLanguage();
  const h = data.header;
  const d = data as unknown as Record<string, never>;
  const title =
    data.kind === 'invoice'
      ? 'Invoice'
      : data.kind === 'receipt'
        ? 'Payment receipt'
        : data.kind === 'credit_note'
          ? 'Credit note'
          : data.kind === 'refund'
            ? 'Refund acknowledgement'
            : 'Billing statement';
  const m = (data.money || null) as Money | null;
  const id = `doc-${data.kind}`;
  const download = () => {
    const el = document.getElementById(id);
    if (!el) return;
    const pageTitle = document.createElement('title');
    pageTitle.textContent = `${brand.officialName} — ${title}`;
    const html = `<!doctype html><meta charset="utf-8">${pageTitle.outerHTML}<style>${css}</style>${el.innerHTML}`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replaceAll(' ', '-').toLowerCase()}-${String((data as { number?: string }).number || (data.invoice as { number?: string } | undefined)?.number || 'document')}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const inv = data.invoice as Detail['invoice'] | undefined;
  const pt = (data.patient || null) as { name: string; mrn: string } | null;
  return (
    <section className="surface ops-panel stack print-host">
      <div className="no-print queue-actions">
        <Button onClick={() => window.print()}>
          <L en={'Print'} />
        </Button>
        <Button variant="secondary" onClick={download}>
          <L en={'Download'} />
        </Button>
        {onClose && (
          <Button variant="ghost" onClick={onClose}>
            <L en={'Close'} />
          </Button>
        )}
      </div>
      <div id={id} className="print-sheet">
        <header className="print-head">
          <Brand href="" sub="" />
          <div>
            <h1>{h.legalName}</h1>
            <p className="muted">
              {h.branch}
              {h.address ? ` · ${h.address}` : ''}
              {h.phone ? ` · ${h.phone}` : ''}
              {h.email ? ` · ${h.email}` : ''}
            </p>
            {h.gstRegistered && h.gstin && <p className="muted">GSTIN: {h.gstin}</p>}
            {h.taxNote && <p className="muted">{h.taxNote}</p>}
          </div>
        </header>
        <h2>
          <L en={title} />
        </h2>
        <p>
          {data.kind === 'invoice' && inv && (
            <>
              <strong>{inv.number}</strong> · {when(inv.issuedAt)} · <L en="Booking" /> {inv.reference}
            </>
          )}
          {data.kind !== 'invoice' && data.kind !== 'statement' && data.kind !== 'refund' && (
            <>
              <strong>{String(d.number)}</strong> · {when(String(d.issuedAt))} · <L en="Invoice" />{' '}
              {String(d.invoiceNumber)}
            </>
          )}
          {data.kind === 'refund' && (
            <>
              <L en="Refund" /> {String(d.refundId).slice(0, 8).toUpperCase()} · {when(String(d.requestedAt))}{' '}
              · <L en="Invoice" /> {String(d.invoiceNumber)}
            </>
          )}
          {data.kind === 'statement' && (
            <>
              {String(d.from)} – {String(d.to)}
            </>
          )}
        </p>
        {pt && (
          <p>
            <L en="Patient" />: {pt.name} ({pt.mrn})
            {data.kind === 'invoice' && (data as unknown as Detail).doctor
              ? ` · ${(data as unknown as Detail).doctor}`
              : ''}
          </p>
        )}
        {data.kind === 'invoice' && <InvoiceTable d={data as unknown as Detail} />}
        {data.kind === 'receipt' && (
          <table>
            <tbody>
              <tr>
                <td>
                  <L en="Amount received" />
                </td>
                <td className="n">{rupees(Number(d.amountPaise))}</td>
              </tr>
              <tr>
                <td>
                  <L en="Method" />
                </td>
                <td className="n">
                  {fmtMethod(String(d.method), d.label as string | null)}
                  {d.reference ? ` · ${String(d.reference)}` : ''}
                </td>
              </tr>
              {m && (
                <tr>
                  <td>
                    <L en="Balance on the invoice" />
                  </td>
                  <td className="n">{rupees(m.balancePaise)}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        {data.kind === 'receipt' && Boolean(d.reversed) && (
          <p>
            <Badge tone="red">
              <L en={'Reversed'} />
            </Badge>{' '}
            <L en="This payment was recorded in error and has been reversed. It is no longer a valid receipt." />
          </p>
        )}
        {data.kind === 'credit_note' && (
          <table>
            <tbody>
              <tr>
                <td>
                  <L en="Credit" /> ({human(String(d.creditKind))})
                </td>
                <td className="n">{rupees(Number(d.amountPaise))}</td>
              </tr>
              <tr>
                <td>
                  <L en="Reason" />
                </td>
                <td className="n">{String(d.reason)}</td>
              </tr>
            </tbody>
          </table>
        )}
        {data.kind === 'refund' && (
          <>
            <table>
              <tbody>
                <tr>
                  <td>
                    <L en="Refund amount" />
                  </td>
                  <td className="n">{rupees(Number(d.amountPaise))}</td>
                </tr>
                <tr>
                  <td>
                    <L en="Status" />
                  </td>
                  <td className="n">{human(String(d.status))}</td>
                </tr>
                <tr>
                  <td>
                    <L en="Refund method" />
                  </td>
                  <td className="n">{String(d.method)}</td>
                </tr>
              </tbody>
            </table>
            <p className="muted">
              {refundTimingText(
                data.refundInfo as RefundTiming | undefined,
                String(data.status || ''),
                language,
                data.method === 'Original payment method' ? 'provider' : 'hospital',
              )}
            </p>
          </>
        )}
        {data.kind === 'statement' && (
          <table>
            <thead>
              <tr>
                <th>
                  <L en={'Invoice'} />
                </th>
                <th>
                  <L en={'Booking'} />
                </th>
                <th>
                  <L en={'Date'} />
                </th>
                <th className="n">
                  <L en={'Net'} />
                </th>
                <th className="n">
                  <L en={'Received'} />
                </th>
                <th className="n">
                  <L en={'Balance'} />
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                d.invoices as unknown as {
                  number: string;
                  reference: string;
                  issuedAt: string;
                  money: Money;
                }[]
              ).map((r) => (
                <tr key={r.number}>
                  <td>{r.number}</td>
                  <td>{r.reference}</td>
                  <td>{when(r.issuedAt)}</td>
                  <td className="n">{rupees(r.money.netPaise)}</td>
                  <td className="n">{rupees(r.money.netReceivedPaise)}</td>
                  <td className="n">{rupees(r.money.balancePaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted">
          <L en="Computer-generated document." />
        </p>
      </div>
    </section>
  );
}
function InvoiceTable({ d }: { d: Detail }) {
  const m = d.money;
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>
              <L en="Description" />
            </th>
            <th className="n">
              <L en="Qty" />
            </th>
            <th className="n">
              <L en="Amount" />
            </th>
          </tr>
        </thead>
        <tbody>
          {d.items.map((i, k) => (
            <tr key={'i' + k}>
              <td>{i.description}</td>
              <td className="n">{i.quantity}</td>
              <td className="n">{rupees(i.totalPaise)}</td>
            </tr>
          ))}
          {d.adjustments.map((a, k) => (
            <tr key={'a' + k}>
              <td>
                {a.kind === 'discount' ? 'Discount' : a.description}
                {a.reason ? ` (${a.reason})` : ''}
              </td>
              <td className="n">{a.kind === 'discount' ? '' : a.quantity}</td>
              <td className="n">
                {a.kind === 'discount' ? '−' : ''}
                {rupees(a.amountPaise)}
              </td>
            </tr>
          ))}
          {d.creditNotes.map((c) => (
            <tr key={c.id}>
              <td>
                Credit note {c.number} ({human(c.kind)})
              </td>
              <td />
              <td className="n">−{rupees(c.amountPaise)}</td>
            </tr>
          ))}
          <tr className="tot">
            <td colSpan={2}>
              <L en="Net amount" />
            </td>
            <td className="n">{rupees(m.netPaise)}</td>
          </tr>
        </tbody>
      </table>
      <table>
        <tbody>
          {d.payments
            .filter((p) => p.applied && p.status !== 'reversed')
            .map((p) => (
              <tr key={p.id}>
                <td>
                  {p.at ? when(p.at) : ''} · {fmtMethod(p.method, p.label)}
                  {p.reference ? ` · ${p.reference}` : ''}
                  {p.receiptNumber ? ` · ${p.receiptNumber}` : ''}
                </td>
                <td className="n">{rupees(p.amountPaise)}</td>
              </tr>
            ))}
          <tr className="tot">
            <td>
              <L en="Balance due" />
            </td>
            <td className="n">{rupees(m.balancePaise)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/* ----------------------------------------------------------------------------------------------- invoice workspace */
function InvoiceWorkspace({ appointmentId, onChanged }: { appointmentId: string; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null),
    [fin, setFin] = useState<FinanceSettings | null>(null),
    [doc, setDoc] = useState<PrintData | null>(null),
    [amount, setAmount] = useState(''),
    [method, setMethod] = useState('cash'),
    [reference, setReference] = useState(''),
    [label, setLabel] = useState(''),
    [reqId, setReqId] = useState(() => crypto.randomUUID()),
    [service, setService] = useState(''),
    [qty, setQty] = useState('1'),
    [disc, setDisc] = useState(''),
    [discWhy, setDiscWhy] = useState(''),
    [refAmount, setRefAmount] = useState<Record<string, string>>({}),
    [refNote, setRefNote] = useState<Record<string, string>>({}),
    [refKind, setRefKind] = useState<Record<string, string>>({}),
    [revWhy, setRevWhy] = useState<Record<string, string>>({}),
    [cnAmount, setCnAmount] = useState(''),
    [cnWhy, setCnWhy] = useState('');
  const a = useAction();
  const load = async () => {
    const x = await v2<Detail>('billing/invoice?appointment=' + appointmentId);
    setD(x);
    setAmount(x.money.balancePaise ? String(x.money.balancePaise / 100) : '');
  };
  useEffect(() => {
    void a.run(load);
    void v2<FinanceSettings>('billing/finance')
      .then(setFin)
      .catch(() => undefined);
  }, [appointmentId]);
  const after = async () => {
    await load();
    setReqId(crypto.randomUUID());
    onChanged();
  };
  const open = (kind: string, id: string) =>
    a.run(async () => setDoc(await v2<PrintData>(`document?kind=${kind}&id=${id}`)));
  if (!d) return <Panel title="Invoice">{a.feedback}</Panel>;
  const m = d.money;
  const live =
    ['issued', 'settled'].includes(d.invoice.status) &&
    ['confirmed', 'checked_in', 'in_consultation', 'completed'].includes(d.invoice.appointmentStatus);
  return (
    <Panel title={`Invoice ${d.invoice.number}`}>
      {doc && <PrintDocument data={doc} onClose={() => setDoc(null)} />}
      <p>
        <strong>{d.patient.name}</strong> <span className="muted">{d.patient.mrn}</span> · {d.doctor} ·{' '}
        {d.invoice.reference} ·{' '}
        <Badge
          tone={d.invoice.status === 'settled' ? 'green' : d.invoice.status === 'void' ? 'red' : 'amber'}
        >
          {human(d.invoice.status)}
        </Badge>{' '}
        <Badge tone="neutral">{human(d.invoice.appointmentStatus)}</Badge>
      </p>
      <ul className="queue-summary" aria-label="Amounts">
        {(
          [
            ['Net', m.netPaise],
            ['Received', m.netReceivedPaise],
            ['Balance due', m.balancePaise],
            ['Overpaid', m.overpaidPaise],
          ] as [string, number][]
        ).map(([k, v]) => (
          <li key={k}>
            <strong>{rupees(v)}</strong>
            <span>
              <L en={k} />
            </span>
          </li>
        ))}
      </ul>
      <Button variant="secondary" onClick={() => void open('invoice', d.invoice.id)}>
        <L en={'Print invoice'} />
      </Button>
      <table className="ledger">
        <tbody>
          {d.items.map((i, k) => (
            <tr key={'i' + k}>
              <td>{i.description}</td>
              <td className="n">{rupees(i.totalPaise)}</td>
            </tr>
          ))}
          {d.adjustments.map((x, k) => (
            <tr key={'a' + k}>
              <td>
                {x.kind === 'discount' ? 'Discount' : x.description}{' '}
                {x.reason && <span className="muted">({x.reason})</span>}
              </td>
              <td className="n">
                {x.kind === 'discount' ? '−' : ''}
                {rupees(x.amountPaise)}
              </td>
            </tr>
          ))}
          {d.creditNotes.map((c) => (
            <tr key={c.id}>
              <td>
                {c.number} · {human(c.kind)} <span className="muted">{c.reason}</span>{' '}
                <Button variant="ghost" onClick={() => void open('credit_note', c.id)}>
                  <L en={'Print'} />
                </Button>
              </td>
              <td className="n">−{rupees(c.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>
        <L en="Payments" />
      </h3>
      {!d.payments.length && (
        <Notice>
          <L en={'No payments yet.'} />
        </Notice>
      )}
      <div className="ops-items">
        {d.payments.map((p) => {
          const rv = d.reversals.find((r) => r.paymentId === p.id);
          const refs = d.refunds.filter((r) => r.paymentId === p.id);
          return (
            <div key={p.id} className="ops-item">
              <strong>{rupees(p.amountPaise)}</strong> · {fmtMethod(p.method, p.label)}{' '}
              {p.reference && <span className="muted">{p.reference}</span>}
              <p>
                <Badge tone={p.status === 'captured' ? 'green' : p.status === 'reversed' ? 'red' : 'amber'}>
                  {human(p.status)}
                </Badge>{' '}
                {!p.applied && (
                  <Badge tone="amber">
                    <L en={'Not applied to the invoice'} />
                  </Badge>
                )}{' '}
                {p.at ? when(p.at) : ''} {p.by ? `· ${p.by}` : ''}
              </p>
              {refs.map((r) => (
                <p key={r.id} className="muted">
                  Refund {human(r.kind)} {rupees(r.amountPaise)} · {human(r.status)}{' '}
                  <Button variant="ghost" onClick={() => void open('refund', r.id)}>
                    <L en={'Print acknowledgement'} />
                  </Button>
                </p>
              ))}
              <div className="queue-actions">
                {p.receiptId && (
                  <Button variant="ghost" onClick={() => void open('receipt', p.receiptId!)}>
                    {p.receiptNumber}
                  </Button>
                )}
                {['captured', 'partially_refunded', 'reconciliation_required'].includes(p.status) && (
                  <details className="queue-more">
                    <summary>
                      <L en="Refund this payment" />
                    </summary>
                    <div className="form-row">
                      <Field label="Amount (₹)">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={refAmount[p.id] || ''}
                          onChange={(e) => setRefAmount({ ...refAmount, [p.id]: e.target.value })}
                        />
                      </Field>
                      <Field label="Kind">
                        <select
                          value={refKind[p.id] || (p.applied ? 'partial' : 'duplicate_payment')}
                          onChange={(e) => setRefKind({ ...refKind, [p.id]: e.target.value })}
                        >
                          {(p.applied
                            ? ['partial', 'full', 'cancellation', 'other']
                            : ['duplicate_payment', 'other']
                          ).map((k) => (
                            <option key={k} value={k}>
                              {human(k)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Reason">
                        <input
                          maxLength={300}
                          value={refNote[p.id] || ''}
                          onChange={(e) => setRefNote({ ...refNote, [p.id]: e.target.value })}
                        />
                      </Field>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() =>
                        void a.run(async () => {
                          await v2('billing/refund/request', {
                            paymentId: p.id,
                            amountPaise: toPaise(refAmount[p.id] || '0'),
                            kind: refKind[p.id] || (p.applied ? 'partial' : 'duplicate_payment'),
                            note: refNote[p.id] || '',
                          });
                          await after();
                        }, 'Refund requested. A different person approves it in Refunds.')
                      }
                    >
                      <L en={'Request refund'} />
                    </Button>
                  </details>
                )}
                {p.status === 'captured' &&
                  p.applied &&
                  !['razorpay', 'transfer'].includes(p.method) &&
                  !rv &&
                  !refs.length && (
                    <details className="queue-more">
                      <summary>
                        <L en="Recorded in error?" />
                      </summary>
                      <Field label="Reason">
                        <input
                          maxLength={300}
                          value={revWhy[p.id] || ''}
                          onChange={(e) => setRevWhy({ ...revWhy, [p.id]: e.target.value })}
                        />
                      </Field>
                      <Button
                        variant="danger"
                        disabled={a.busy}
                        onClick={() =>
                          void a.run(async () => {
                            await v2('billing/reversal/request', {
                              paymentId: p.id,
                              reason: revWhy[p.id] || '',
                            });
                            await after();
                          }, 'Reversal requested. A different person must approve it.')
                        }
                      >
                        <L en={'Request reversal'} />
                      </Button>
                    </details>
                  )}
                {rv && <Badge tone="amber">Reversal {human(rv.status)}</Badge>}
              </div>
            </div>
          );
        })}
      </div>
      {live && m.balancePaise > 0 && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('billing/collect', {
                appointmentId,
                amountPaise: toPaise(amount),
                method,
                label: label || undefined,
                reference: reference || undefined,
                requestId: reqId,
              });
              await after();
            }, 'Payment recorded.');
          }}
        >
          <h3>
            <L en="Record a payment" />
          </h3>
          <Notice>
            <L
              en={
                'Record only money that was actually received. A reference you type is a note, not proof of payment.'
              }
            />
          </Notice>
          <div className="form-row">
            <Field label="Amount (₹)">
              <input
                type="number"
                required
                step="0.01"
                min="0.01"
                max={m.balancePaise / 100}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </Field>
            <Field label="Method">
              <select value={method} onChange={(e) => setMethod(e.target.value)}>
                {methods
                  .filter(([k]) => !fin || fin.offlineMethods.includes(k))
                  .map(([k, t]) => (
                    <option key={k} value={k}>
                      {t}
                    </option>
                  ))}
              </select>
            </Field>
            {needsReference(method) && (
              <Field label="Reference">
                <input
                  required
                  minLength={3}
                  maxLength={60}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </Field>
            )}
            {method === 'other_offline' && (
              <Field label="Method name">
                <input
                  required
                  minLength={2}
                  maxLength={40}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </Field>
            )}
          </div>
          <Button type="submit" disabled={a.busy}>
            <L en={'Record payment'} />
          </Button>
        </form>
      )}
      {live && (
        <div className="form-row">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await v2('billing/adjust', {
                  appointmentId,
                  kind: 'service_charge',
                  serviceId: service,
                  quantity: Number(qty),
                });
                await after();
              }, 'Charge added.');
            }}
          >
            <h3>
              <L en="Add a service charge" />
            </h3>
            <Field label="Service">
              <select required value={service} onChange={(e) => setService(e.target.value)}>
                <option value="">
                  <L en={'Choose'} />
                </option>
                {fin?.services
                  .filter((s) => s.active && s.pricePaise > 0)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {rupees(s.pricePaise)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Quantity">
              <input type="number" min={1} max={100} value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
            <Button type="submit" variant="secondary" disabled={a.busy || !service}>
              <L en={'Add charge'} />
            </Button>
          </form>
          {d.invoice.status === 'issued' && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void a.run(async () => {
                  await v2('billing/adjust', {
                    appointmentId,
                    kind: 'discount',
                    amountPaise: toPaise(disc),
                    reason: discWhy,
                  });
                  setDisc('');
                  setDiscWhy('');
                  await after();
                }, 'Discount applied.');
              }}
            >
              <h3>
                <L en="Give a discount" />
              </h3>
              <Field label="Amount (₹)">
                <input
                  type="number"
                  required
                  step="0.01"
                  min="0.01"
                  max={m.balancePaise / 100}
                  value={disc}
                  onChange={(e) => setDisc(e.target.value)}
                />
              </Field>
              <Field label="Reason (required)">
                <input
                  required
                  minLength={3}
                  maxLength={200}
                  value={discWhy}
                  onChange={(e) => setDiscWhy(e.target.value)}
                />
              </Field>
              {fin && (
                <p className="muted">Discounts above {rupees(fin.discountApprovalPaise)} need an approver.</p>
              )}
              <Button type="submit" variant="secondary" disabled={a.busy}>
                <L en={'Apply discount'} />
              </Button>
            </form>
          )}
        </div>
      )}
      {live && m.netPaise > 0 && (
        <details className="queue-more">
          <summary>
            <L en="Correct the invoice with a credit note (administrator)" />
          </summary>
          <div className="form-row">
            <Field label="Amount (₹)">
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={cnAmount}
                onChange={(e) => setCnAmount(e.target.value)}
              />
            </Field>
            <Field label="Reason">
              <input maxLength={200} value={cnWhy} onChange={(e) => setCnWhy(e.target.value)} />
            </Field>
          </div>
          <Button
            variant="secondary"
            disabled={a.busy}
            onClick={() =>
              void a.run(async () => {
                await v2('billing/credit-note', {
                  appointmentId,
                  amountPaise: toPaise(cnAmount),
                  reason: cnWhy,
                });
                setCnAmount('');
                setCnWhy('');
                await after();
              }, 'Credit note issued. Refund any overpayment from the payment above.')
            }
          >
            <L en={'Issue credit note'} />
          </Button>
        </details>
      )}
      {a.feedback}
    </Panel>
  );
}

/* ----------------------------------------------------------------------------------------------- desk tabs */
type Dash = Record<string, number | string | boolean>;
function DashboardTab({ open }: { open: (id: string) => void }) {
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
function Outstanding({ open }: { open: (id: string) => void }) {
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
        {rows.map((r) => (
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
      </div>
      {a.feedback}
    </Panel>
  );
}
function Registers() {
  const [kind, setKind] = useState<'invoice' | 'receipt' | 'credit_note' | 'payment'>('invoice'),
    [range, setRange] = useState(lastDays(30)),
    [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const a = useAction();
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
              {rows.map((r, i) => (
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
      {a.feedback}
    </Panel>
  );
}
type RefundRow = {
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
function Refunds() {
  const [rows, setRows] = useState<RefundRow[]>([]),
    [note, setNote] = useState<Record<string, string>>({}),
    [payout, setPayout] = useState<Record<string, string>>({}),
    [ref, setRef] = useState<Record<string, string>>({}),
    [doc, setDoc] = useState<PrintData | null>(null);
  const a = useAction();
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
        {rows.map((r) => (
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
      </div>
      {a.feedback}
    </Panel>
  );
}
type Issue = {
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
type Reversal = {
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
type Transfer = {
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
function Reconciliation() {
  const [issues, setIssues] = useState<Issue[]>([]),
    [revs, setRevs] = useState<Reversal[]>([]),
    [xfers, setXfers] = useState<Transfer[]>([]),
    [note, setNote] = useState<Record<string, string>>({});
  const a = useAction();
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
          {issues.map((i) => (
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
        </div>
      </Panel>
      <Panel title="Payment reversals">
        {!revs.length && (
          <Notice>
            <L en={'No reversal requests.'} />
          </Notice>
        )}
        <div className="ops-items">
          {revs.map((r) => (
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
        </div>
      </Panel>
      <Panel title="Paid visit transfers">
        {!xfers.length && (
          <Notice>
            <L en={'No transfer requests.'} />
          </Notice>
        )}
        <div className="ops-items">
          {xfers.map((t) => (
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
        </div>
      </Panel>
      {a.feedback}
    </div>
  );
}
type CashPreview = {
  date: string;
  openingPaise: number;
  hasPrior: boolean;
  receiptsPaise: number;
  refundsPaise: number;
  reversalsPaise: number;
  expectedPaise: number;
  closed: boolean;
};
type Closing = {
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
function CashClosing() {
  const [date, setDate] = useState(localDay),
    [p, setP] = useState<CashPreview | null>(null),
    [hist, setHist] = useState<Closing[]>([]),
    [counted, setCounted] = useState(''),
    [opening, setOpening] = useState(''),
    [why, setWhy] = useState('');
  const a = useAction();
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
              {hist.map((h) => (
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
      </Panel>
    </div>
  );
}
function FinanceSettingsTab() {
  const [f, setF] = useState<FinanceSettings | null>(null),
    [sv, setSv] = useState({ code: '', name: '', price: '' });
  const a = useAction();
  const load = async () => setF(await v2<FinanceSettings>('billing/finance'));
  useEffect(() => {
    void a.run(load);
  }, []);
  if (!f) return <Panel title="Finance settings">{a.feedback}</Panel>;
  const set = <K extends keyof FinanceSettings>(k: K, v: FinanceSettings[K]) => setF({ ...f, [k]: v });
  return (
    <div className="stack">
      <Panel title="Numbering, tax and refund settings">
        <Notice>
          <L
            en={
              'Number formats are provisional until the hospital&apos;s accountant approves them. GST is not assumed: nothing about GST is printed unless it is switched on here. Existing numbers are never changed.'
            }
          />
        </Notice>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('billing/finance/set', {
                fyStartMonth: f.fyStartMonth,
                numberScope: f.numberScope,
                invoicePrefix: f.invoicePrefix,
                receiptPrefix: f.receiptPrefix,
                creditNotePrefix: f.creditNotePrefix,
                gstRegistered: f.gstRegistered,
                gstin: f.gstRegistered ? f.gstin || '' : '',
                taxNote: f.taxNote || '',
                refundEtaMinDays: f.refundEtaMinDays,
                refundEtaMaxDays: f.refundEtaMaxDays,
                discountApprovalPaise: f.discountApprovalPaise,
                offlineMethods: f.offlineMethods,
                legalName: f.legalName || '',
                addressText: f.addressText || '',
                phone: f.phone || '',
                email: f.email || '',
              });
              await load();
            }, 'Settings saved.');
          }}
        >
          <div className="form-row">
            <Field label="Invoice prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.invoicePrefix}
                onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Receipt prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.receiptPrefix}
                onChange={(e) => set('receiptPrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Credit note prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.creditNotePrefix}
                onChange={(e) => set('creditNotePrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Financial year starts in month">
              <input
                type="number"
                min={1}
                max={12}
                value={f.fyStartMonth}
                onChange={(e) => set('fyStartMonth', Number(e.target.value))}
              />
            </Field>
            <Field label="Numbering scope">
              <select value={f.numberScope} onChange={(e) => set('numberScope', e.target.value)}>
                <option value="organization">
                  <L en={'Whole hospital'} />
                </option>
                <option value="branch">
                  <L en={'Each branch'} />
                </option>
              </select>
            </Field>
          </div>
          <div className="form-row">
            <Field label="Legal name on documents">
              <input
                maxLength={150}
                value={f.legalName || ''}
                onChange={(e) => set('legalName', e.target.value)}
              />
            </Field>
            <Field label="Address on documents">
              <input
                maxLength={300}
                value={f.addressText || ''}
                onChange={(e) => set('addressText', e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <input maxLength={30} value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="E-mail">
              <input maxLength={120} value={f.email || ''} onChange={(e) => set('email', e.target.value)} />
            </Field>
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              checked={f.gstRegistered}
              onChange={(e) => set('gstRegistered', e.target.checked)}
            />{' '}
            <L en="The hospital is registered for GST" />
          </label>
          {f.gstRegistered && (
            <div className="form-row">
              <Field label="GSTIN">
                <input maxLength={20} value={f.gstin || ''} onChange={(e) => set('gstin', e.target.value)} />
              </Field>
              <Field label="Tax note on documents">
                <input
                  maxLength={300}
                  value={f.taxNote || ''}
                  onChange={(e) => set('taxNote', e.target.value)}
                />
              </Field>
            </div>
          )}
          <div className="form-row">
            <Field label="Refund estimate from (working days)">
              <input
                type="number"
                min={0}
                max={60}
                value={f.refundEtaMinDays}
                onChange={(e) => set('refundEtaMinDays', Number(e.target.value))}
              />
            </Field>
            <Field label="Refund estimate to (working days)">
              <input
                type="number"
                min={0}
                max={60}
                value={f.refundEtaMaxDays}
                onChange={(e) => set('refundEtaMaxDays', Number(e.target.value))}
              />
            </Field>
            <Field label="Discount needing an approver above (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={f.discountApprovalPaise / 100}
                onChange={(e) => set('discountApprovalPaise', toPaise(e.target.value))}
              />
            </Field>
          </div>
          <fieldset>
            <legend>
              <L en="Payment methods staff may record" />
            </legend>
            {methods.map(([k, t]) => (
              <label key={k} className="check-field">
                <input
                  type="checkbox"
                  checked={f.offlineMethods.includes(k)}
                  onChange={(e) =>
                    set(
                      'offlineMethods',
                      e.target.checked ? [...f.offlineMethods, k] : f.offlineMethods.filter((x) => x !== k),
                    )
                  }
                />{' '}
                {t}
              </label>
            ))}
          </fieldset>
          <Button type="submit" disabled={a.busy}>
            <L en={'Save settings'} />
          </Button>
        </form>
      </Panel>
      <RefundTimingSettings />
      <Panel title="Service charges">
        <div className="ops-items">
          {f.services.map((s) => (
            <div key={s.id} className="ops-item">
              {s.code} · {s.name} · {rupees(s.pricePaise)}{' '}
              {!s.active && (
                <Badge tone="neutral">
                  <L en={'Inactive'} />
                </Badge>
              )}{' '}
              <Button
                variant="ghost"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await v2('billing/service/save', {
                      id: s.id,
                      code: s.code,
                      name: s.name,
                      pricePaise: s.pricePaise,
                      active: !s.active,
                    });
                    await load();
                  })
                }
              >
                {s.active ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          ))}
        </div>
        <form
          className="queue-controls"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('billing/service/save', {
                id: null,
                code: sv.code,
                name: sv.name,
                pricePaise: toPaise(sv.price),
                active: true,
              });
              setSv({ code: '', name: '', price: '' });
              await load();
            }, 'Service added.');
          }}
        >
          <Field label="Code">
            <input
              required
              pattern="[A-Za-z0-9_-]{2,20}"
              value={sv.code}
              onChange={(e) => setSv({ ...sv, code: e.target.value })}
            />
          </Field>
          <Field label="Name">
            <input
              required
              minLength={2}
              maxLength={100}
              value={sv.name}
              onChange={(e) => setSv({ ...sv, name: e.target.value })}
            />
          </Field>
          <Field label="Price (₹)">
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={sv.price}
              onChange={(e) => setSv({ ...sv, price: e.target.value })}
            />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en={'Add service'} />
          </Button>
        </form>
        {a.feedback}
      </Panel>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- the desk */
export function BillingDesk({ role }: { role: 'staff' | 'admin' }) {
  const [tab, setTab] = useState<
      'today' | 'outstanding' | 'registers' | 'refunds' | 'reconcile' | 'cash' | 'settings'
    >('today'),
    [open, setOpen] = useState<string | null>(null),
    [tick, setTick] = useState(0);
  const tabs: [
    'today' | 'outstanding' | 'registers' | 'refunds' | 'reconcile' | 'cash' | 'settings',
    string,
  ][] = [
    ['today', 'Today & find'],
    ['outstanding', 'Outstanding'],
    ['registers', 'Registers'],
    ['refunds', 'Refunds'],
    ['reconcile', 'Reconciliation'],
    ['cash', 'Cash closing'],
  ];
  if (role === 'admin') tabs.push(['settings', 'Settings']);
  return (
    <div className="stack">
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Billing sections" />
      {open && <InvoiceWorkspace appointmentId={open} onChanged={() => setTick(tick + 1)} />}
      {open && (
        <Button variant="ghost" onClick={() => setOpen(null)}>
          <L en={'Close invoice'} />
        </Button>
      )}
      {tab === 'today' && <DashboardTab key={tick} open={setOpen} />}
      {tab === 'outstanding' && <Outstanding key={tick} open={setOpen} />}
      {tab === 'registers' && <Registers />}
      {tab === 'refunds' && <Refunds key={tick} />}
      {tab === 'reconcile' && <Reconciliation key={tick} />}
      {tab === 'cash' && <CashClosing key={tick} />}
      {tab === 'settings' && <FinanceSettingsTab />}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- patient: my bills */
type MyBill = {
  id: string;
  number: string;
  status: string;
  issuedAt: string;
  reference: string;
  doctor: string;
  money: Money;
  receipts: { id: string; number: string; amountPaise: number }[];
  creditNotes: { id: string; number: string; amountPaise: number }[];
  refunds: { id: string; status: string; amountPaise: number }[];
};
export function MyBills() {
  const [rows, setRows] = useState<MyBill[] | null>(null),
    [doc, setDoc] = useState<PrintData | null>(null);
  const a = useAction();
  useEffect(() => {
    void a.run(async () => setRows(await v2<MyBill[]>('patient/billing')));
  }, []);
  const open = (kind: string, id: string) =>
    a.run(async () => setDoc(await v2<PrintData>(`document?kind=${kind}&id=${id}`)));
  return (
    <Panel title="My bills and receipts">
      {doc && <PrintDocument data={doc} onClose={() => setDoc(null)} />}
      {rows && !rows.length && (
        <Notice>
          <L en={'No bills yet.'} />
        </Notice>
      )}
      <div className="ops-items">
        {rows?.map((b) => (
          <div key={b.id} className="ops-item">
            <strong>{b.number}</strong> · {b.reference} · {b.doctor} · {when(b.issuedAt)}
            <p>
              <Badge tone={b.status === 'settled' ? 'green' : 'amber'}>{human(b.status)}</Badge>{' '}
              {rupees(b.money.netPaise)} · <L en="Balance due" /> {rupees(b.money.balancePaise)}
            </p>
            <div className="queue-actions">
              <Button variant="secondary" onClick={() => void open('invoice', b.id)}>
                <L en={'Invoice'} />
              </Button>
              {b.receipts.map((r) => (
                <Button key={r.id} variant="ghost" onClick={() => void open('receipt', r.id)}>
                  {r.number}
                </Button>
              ))}
              {b.creditNotes.map((c) => (
                <Button key={c.id} variant="ghost" onClick={() => void open('credit_note', c.id)}>
                  {c.number}
                </Button>
              ))}
              {b.refunds.map((r) => (
                <Button key={r.id} variant="ghost" onClick={() => void open('refund', r.id)}>
                  Refund {human(r.status)}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {a.feedback}
    </Panel>
  );
}
