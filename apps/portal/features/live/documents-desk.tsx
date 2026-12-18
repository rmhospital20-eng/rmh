'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { localDay, when, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
/* ----------------------------------------------------------------------------------------------- documents (clinician) */
export type Doc = {
  id: string;
  name: string;
  category: string;
  source: string | null;
  documentDate: string | null;
  mimeType: string;
  byteSize: number;
  lifecycle: string;
  reason: string | null;
  createdAt: string;
  releasedAt: string | null;
  uploadedBy: string;
  thisVisit: boolean;
};
export const categories: [string, string][] = [
  ['previous_report', 'Previous medical report'],
  ['external_prescription', 'External prescription'],
  ['diagnostic_report', 'Diagnostic report'],
  ['discharge_summary', 'Discharge document from another hospital'],
  ['referral', 'Referral'],
  ['other', 'Other'],
];
export const lifeTone: Record<string, 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal'> = {
  pending_verification: 'amber',
  quarantined: 'red',
  verified: 'blue',
  released: 'green',
  rejected: 'red',
  withdrawn: 'amber',
  archived: 'neutral',
};
export function DocumentsDesk({ appointmentId, editable }: { appointmentId: string; editable: boolean }) {
  const [docs, setDocs] = useState<Doc[]>([]),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [category, setCategory] = useState('previous_report'),
    [source, setSource] = useState(''),
    [date, setDate] = useState(''),
    [reason, setReason] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);
  const a = useAction();
  const load = async () => setDocs(await v2<Doc[]>('documents/list?appointment=' + appointmentId));
  useEffect(() => {
    void a.run(load);
    void v2<{ uploadsEnabled: boolean }>('documents/status')
      .then((s) => setEnabled(s.uploadsEnabled))
      .catch(() => setEnabled(false));
  }, [appointmentId]);
  const move = (id: string, to: string, ok: string) =>
    a.run(async () => {
      await v2('documents/move', { id, to, reason: reason[id] || undefined });
      await load();
    }, ok);
  const open = (id: string) =>
    a.run(async () => {
      const r = await v2<{ url: string }>('documents/download?id=' + id);
      window.open(r.url, '_blank', 'noopener,noreferrer');
    });
  return (
    <Panel title="Medical documents">
      <p>
        <L en="Reports and papers from other providers. A patient sees a document only after a clinician has verified and released it." />
      </p>
      {enabled === false && (
        <Notice tone="warning">
          <L
            en={
              'Uploading is off until the hospital connects an approved private malware scanner. Nothing is uploaded or scanned elsewhere.'
            }
          />
        </Notice>
      )}
      {editable && enabled && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = file.current?.files?.[0];
            if (!f) return;
            void a.run(async () => {
              const form = new FormData();
              form.set('appointment', appointmentId);
              form.set('category', category);
              form.set('source', source);
              form.set('documentDate', date);
              form.set('file', f);
              await v2('documents/upload', form);
              if (file.current) file.current.value = '';
              setSource('');
              setDate('');
              await load();
            }, 'Uploaded. It is private until you verify and release it.');
          }}
        >
          <div className="form-row">
            <Field label="Type">
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map(([k, t]) => (
                  <option key={k} value={k}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="From (hospital, lab or doctor)">
              <input maxLength={120} value={source} onChange={(e) => setSource(e.target.value)} />
            </Field>
            <Field label="Document date">
              <input type="date" max={localDay()} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="File (PDF, PNG or JPEG, up to 4 MB)">
              <input ref={file} type="file" required accept="application/pdf,image/png,image/jpeg" />
            </Field>
          </div>
          <Button type="submit" disabled={a.busy}>
            <L en={'Upload'} />
          </Button>
        </form>
      )}
      {!docs.length && (
        <Notice>
          <L en={'No documents.'} />
        </Notice>
      )}
      <div className="ops-items">
        {docs.map((d) => (
          <div key={d.id} className="ops-item">
            <strong>{d.name}</strong> <span className="muted">{(d.byteSize / 1024).toFixed(0)} KB</span>
            <p>
              <Badge tone={lifeTone[d.lifecycle] || 'neutral'}>{human(d.lifecycle)}</Badge>{' '}
              {categories.find(([k]) => k === d.category)?.[1]} {d.source && <>· {d.source}</>}{' '}
              {d.documentDate && <>· {d.documentDate}</>}
            </p>
            <p className="muted">
              {d.uploadedBy} · {when(d.createdAt)} {d.reason && <>· {d.reason}</>}{' '}
              {!d.thisVisit && (
                <>
                  <L en={'· earlier visit'} />
                </>
              )}
            </p>
            <div className="queue-actions">
              {!['rejected', 'quarantined', 'archived'].includes(d.lifecycle) && (
                <Button variant="ghost" onClick={() => void open(d.id)}>
                  <L en={'Open'} />
                </Button>
              )}
              {editable && (
                <>
                  {['pending_verification', 'withdrawn'].includes(d.lifecycle) && (
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() => void move(d.id, 'verified', 'Verified.')}
                    >
                      <L en={'Verify'} />
                    </Button>
                  )}
                  {d.lifecycle === 'verified' && (
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() => void move(d.id, 'released', 'Released to the patient.')}
                    >
                      <L en={'Release to patient'} />
                    </Button>
                  )}
                  {['pending_verification', 'verified', 'released', 'withdrawn', 'rejected'].includes(
                    d.lifecycle,
                  ) && (
                    <>
                      <input
                        aria-label="Reason"
                        placeholder="Reason (needed to reject, withdraw or archive)"
                        maxLength={200}
                        value={reason[d.id] || ''}
                        onChange={(e) => setReason({ ...reason, [d.id]: e.target.value })}
                      />
                      {['pending_verification', 'verified'].includes(d.lifecycle) && (
                        <Button
                          variant="danger"
                          disabled={a.busy}
                          onClick={() => void move(d.id, 'rejected', 'Rejected.')}
                        >
                          <L en={'Reject'} />
                        </Button>
                      )}
                      {d.lifecycle === 'released' && (
                        <Button
                          variant="danger"
                          disabled={a.busy}
                          onClick={() => void move(d.id, 'withdrawn', 'Withdrawn from the patient.')}
                        >
                          <L en={'Withdraw'} />
                        </Button>
                      )}
                      {d.lifecycle !== 'pending_verification' && (
                        <Button
                          variant="ghost"
                          disabled={a.busy}
                          onClick={() => void move(d.id, 'archived', 'Archived.')}
                        >
                          <L en={'Archive'} />
                        </Button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      {a.feedback}
    </Panel>
  );
}
