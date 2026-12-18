'use client';
import { useEffect, useState } from 'react';
import { Button, Notice, Badge, L } from '@hms/ui';
import { when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs } from './shared';
import { Money } from './billing-shared';
import { PrintData, PrintDocument } from './billing-print';
import { InvoiceWorkspace } from './invoice-workspace';
import { DashboardTab, Outstanding, Registers, Refunds } from './billing-registers';
import { Reconciliation, CashClosing } from './billing-reconciliation';
import { FinanceSettingsTab } from './finance-settings-tab';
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
