'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, L } from '@hms/ui';
import { rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs, downloadCsv, lastDays } from './shared';
import { Pager, usePaged } from './pager';
/* ----------------------------------------------------------------------------------------------- reports */
export type Json = Record<string, unknown>;
/** One report table, paged. Download CSV (beside it) always exports every row. */
function ReportTable({
  rows,
  name,
  money,
}: {
  rows: Json[];
  name: string;
  money: (k: string, v: unknown) => unknown;
}) {
  const paged = usePaged(rows);
  return rows.length ? (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {Object.keys(rows[0]).map((c) => (
                <th key={c}>{human(c.replace(/([A-Z])/g, '_$1').toLowerCase())}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((r, i) => (
              <tr key={name + i}>
                {Object.entries(r).map(([c, v]) => (
                  <td key={c} className={c.toLowerCase().includes('paise') ? 'n' : ''}>
                    {v === null ? '—' : String(money(c, v))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...paged.pager} />
    </>
  ) : (
    <Notice>
      <L en={'Nothing in this range.'} />
    </Notice>
  );
}
export function Stat({ k, v }: { k: string; v: unknown }) {
  return (
    <li>
      <strong>{v === null || v === undefined ? '—' : String(v)}</strong>
      <span>{human(k.replace(/([A-Z])/g, '_$1').toLowerCase())}</span>
    </li>
  );
}
export function ReportsCenter({ role }: { role: 'staff' | 'admin' | 'doctor' }) {
  const [kind, setKind] = useState<'opd' | 'finance' | 'admin'>('opd'),
    [range, setRange] = useState(lastDays(30)),
    [data, setData] = useState<Json | null>(null);
  const a = useAction();
  const load = () =>
    a.run(async () => setData(await v2<Json>(`reports/${kind}?from=${range.from}&to=${range.to}`)));
  useEffect(() => {
    setData(null);
    void load();
  }, [kind]);
  const tabs: ['opd' | 'finance' | 'admin', string][] = [
    ['opd', 'OPD'],
    ['finance', 'Financial'],
  ];
  if (role === 'admin') tabs.push(['admin', 'Administrative']);
  const obj = (k: string) => (data?.[k] || {}) as Json;
  const arr = (k: string) => (data?.[k] || []) as Json[];
  const money = (k: string, v: unknown) => (k.toLowerCase().includes('paise') ? rupees(Number(v)) : v);
  const csv = (name: string, rows: Json[]) => (
    <Button
      variant="ghost"
      disabled={!rows.length}
      onClick={() => downloadCsv(`${name}-${range.from}-${range.to}.csv`, rows)}
    >
      <L en={'Download CSV'} />
    </Button>
  );
  return (
    <div className="stack">
      <Tabs tabs={tabs} value={kind} onChange={setKind} label="Reports" />
      <Panel title="Report period">
        <div className="queue-controls">
          <Field label="From">
            <input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => setRange({ ...range, from: e.target.value })}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              value={range.to}
              onChange={(e) => setRange({ ...range, to: e.target.value })}
            />
          </Field>
          <Button onClick={() => void load()} disabled={a.busy}>
            <L en={'Show report'} />
          </Button>
        </div>
        {a.feedback}
      </Panel>
      {data && kind === 'opd' && (
        <Panel title="OPD report">
          <ul className="queue-summary">
            {Object.entries(obj('totals')).map(([k, v]) => (
              <Stat key={k} k={k} v={v} />
            ))}
            {Object.entries(obj('patients')).map(([k, v]) => (
              <Stat key={'p' + k} k={k + 'Patients'} v={v} />
            ))}
            {Object.entries(obj('queue')).map(([k, v]) => (
              <Stat key={'q' + k} k={k} v={v} />
            ))}
          </ul>
          <h3>
            <L en="By doctor" />
          </h3>
          <ReportTable rows={arr('doctors')} name="doc" money={money} />
          {csv('opd-doctors', arr('doctors'))}
          <h3>
            <L en="By day" />
          </h3>
          <ReportTable rows={arr('daily')} name="day" money={money} />
          {csv('opd-daily', arr('daily'))}
        </Panel>
      )}
      {data && kind === 'finance' && (
        <Panel title="Financial report">
          <ul className="queue-summary">
            {(['grossPaise', 'discountsPaise', 'refundsPaise', 'netPaise'] as const).map((k) => (
              <li key={k}>
                <strong>{rupees(Number(data[k]))}</strong>
                <span>
                  {human(
                    k
                      .replace('Paise', '')
                      .replace(/([A-Z])/g, '_$1')
                      .toLowerCase(),
                  )}
                </span>
              </li>
            ))}
            <li>
              <strong>{rupees(Number((obj('outstanding') as { paise?: number }).paise || 0))}</strong>
              <span>
                <L en="Outstanding" /> ({String((obj('outstanding') as { count?: number }).count || 0)})
              </span>
            </li>
          </ul>
          <h3>
            <L en="By payment method" />
          </h3>
          <ReportTable rows={arr('byMethod')} name="m" money={money} />
          {csv('finance-methods', arr('byMethod'))}
          <h3>
            <L en="By doctor" />
          </h3>
          <ReportTable rows={arr('byDoctor')} name="d" money={money} />
          {csv('finance-doctors', arr('byDoctor'))}
          <h3>
            <L en="Daily cash closings" />
          </h3>
          <ReportTable rows={arr('closings')} name="c" money={money} />
          <h3>
            <L en="Reconciliation and registers" />
          </h3>
          <ul className="queue-summary">
            {Object.entries(obj('issues')).map(([k, v]) => (
              <Stat key={'i' + k} k={'issues_' + k} v={v} />
            ))}
            {Object.entries(obj('registers')).map(([k, v]) => (
              <Stat key={'r' + k} k={k} v={v} />
            ))}
          </ul>
        </Panel>
      )}
      {data && kind === 'admin' && (
        <Panel title="Administrative report">
          <h3>
            <L en="Pending operational requests" />
          </h3>
          <ul className="queue-summary">
            {Object.entries(obj('pending')).map(([k, v]) => (
              <Stat key={k} k={k} v={v} />
            ))}
          </ul>
          <h3>
            <L en="Notification delivery" />
          </h3>
          <ul className="queue-summary">
            {Object.entries(obj('notifications')).map(([k, v]) => (
              <Stat key={k} k={k} v={v} />
            ))}
          </ul>
          <h3>
            <L en="Staff activity" />
          </h3>
          <ReportTable rows={arr('staffActivity')} name="s" money={money} />
          {csv('staff-activity', arr('staffActivity'))}
        </Panel>
      )}
    </div>
  );
}
