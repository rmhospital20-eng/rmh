'use client';
import { useRef, useState } from 'react';
import { Notice, L } from '@hms/ui';
import { message } from './client';

// Small pieces shared by the Phase 3 screens.
export function useAction() {
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [error, setError] = useState(''),
    [code, setCode] = useState('');
  const lock = useRef(false);
  const run = async (task: () => Promise<void>, success = '') => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMsg('');
    setCode('');
    try {
      await task();
      setMsg(success);
    } catch (e) {
      setError(message(e));
      setCode((e as { code?: string }).code || '');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  return {
    busy,
    run,
    code,
    feedback: (
      <div aria-live="polite">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {msg && <Notice tone="success">{msg}</Notice>}
      </div>
    ),
  };
}
export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="surface ops-panel stack">
      <h2>
        <L en={title} />
      </h2>
      {children}
    </section>
  );
}
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: [T, string][];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="ops-tabs" role="group" aria-label={label}>
      {tabs.map(([k, t]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          <L en={t} />
        </button>
      ))}
    </div>
  );
}
function cell(v: unknown) {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  // A cell that starts with a formula character is neutralised so a spreadsheet never runs it.
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const body = [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join(
    '\r\n',
  );
  const url = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
export const lastDays = (n: number) => {
  const to = new Date();
  const from = new Date(to.getTime() - n * 86400000);
  const f = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  return { from: f(from), to: f(to) };
};
