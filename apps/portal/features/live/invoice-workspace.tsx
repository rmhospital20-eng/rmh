'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { Detail, FinanceSettings, methods, needsReference, toPaise, fmtMethod } from './billing-shared';
import { PrintData, PrintDocument } from './billing-print';
/* ----------------------------------------------------------------------------------------------- invoice workspace */
export function InvoiceWorkspace({
  appointmentId,
  onChanged,
}: {
  appointmentId: string;
  onChanged: () => void;
}) {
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
