'use client';
import { brand, Brand, Button, Badge, L, useLanguage } from '@hms/ui';
import { refundTimingText, type RefundTiming } from '@hms/core/payments/refund-presentation';
import { when, rupees, human } from './client';
import { Money, Header, Detail, fmtMethod } from './billing-shared';
/* ----------------------------------------------------------------------------------------------- printable documents */
export type PrintData = Record<string, unknown> & { kind: string; header: Header };
export const css = `body{font-family:system-ui,sans-serif;margin:24px;color:#14323a}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{padding:6px 8px;border-bottom:1px solid #d6e2e0;text-align:left;font-size:13px}td.n,th.n{text-align:right}.muted{color:#5b7378;font-size:12px}.tot td{font-weight:700}`;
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
export function InvoiceTable({ d }: { d: Detail }) {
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
