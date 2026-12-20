'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { when, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs, downloadJson } from './shared';
import { Pager, usePaged } from './pager';
/* ----------------------------------------------------------------------------------------------- privacy: administration */
export type Req = {
  id: string;
  kind: string;
  status: string;
  detail: string;
  createdAt: string;
  dueAt: string;
  overdue: boolean;
  response: string | null;
  mrn: string;
  name: string | null;
  onHold: boolean;
  events: { event: string; to: string | null; note: string | null; at: string }[];
};
export type Retention = {
  policies: {
    id: string;
    dataClass: string;
    retentionYears: number | null;
    actionAfter: string;
    legalBasis: string | null;
    status: string;
    approvedAt: string | null;
  }[];
  holds: {
    id: string;
    mrn: string;
    reason: string;
    reference: string | null;
    placedAt: string;
    releasedAt: string | null;
  }[];
};
export const dataClasses = [
  'clinical_records',
  'prescriptions',
  'documents',
  'financial_records',
  'audit_logs',
  'notifications',
  'consent_records',
  'privacy_requests',
];
export function PrivacyAdmin() {
  const [tab, setTab] = useState<'requests' | 'notice' | 'retention' | 'holds'>('requests'),
    [reqs, setReqs] = useState<Req[]>([]),
    [ret, setRet] = useState<Retention | null>(null),
    [note, setNote] = useState<Record<string, string>>({}),
    [p, setP] = useState({ dataClass: 'audit_logs', years: '', action: 'review', basis: '' }),
    [h, setH] = useState({ mrn: '', reason: '', reference: '' });
  const a = useAction();
  const pagedReqs = usePaged(reqs),
    pagedHolds = usePaged(ret?.holds ?? []);
  const load = async () => {
    const [r, t] = await Promise.all([v2<Req[]>('privacy/requests'), v2<Retention>('privacy/retention')]);
    setReqs(r);
    setRet(t);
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
      <Tabs
        tabs={[
          ['requests', 'Requests'],
          ['notice', 'Privacy notice'],
          ['retention', 'Retention policy'],
          ['holds', 'Legal holds'],
        ]}
        value={tab}
        onChange={setTab}
        label="Privacy sections"
      />
      {tab === 'requests' && (
        <Panel title="Privacy and grievance requests">
          <Notice>
            <L
              en={
                'Administrators see the request and the MRN. Only the records custodian sees the patient&apos;s name and can prepare an export.'
              }
            />
          </Notice>
          {!reqs.length && (
            <Notice>
              <L en={'No requests.'} />
            </Notice>
          )}
          <div className="ops-items">
            {pagedReqs.rows.map((r) => (
              <div key={r.id} className="ops-item">
                <strong>{human(r.kind)}</strong> · {r.mrn} {r.name && <>· {r.name}</>}{' '}
                <Badge tone={r.status === 'completed' ? 'green' : r.status === 'rejected' ? 'red' : 'amber'}>
                  {human(r.status)}
                </Badge>{' '}
                {r.overdue && (
                  <Badge tone="red">
                    <L en={'Overdue'} />
                  </Badge>
                )}{' '}
                {r.onHold && (
                  <Badge tone="amber">
                    <L en={'Legal hold'} />
                  </Badge>
                )}
                <p>{r.detail}</p>
                <p className="muted">
                  {when(r.createdAt)} · due {when(r.dueAt)} {r.response && <>· {r.response}</>}
                </p>
                {['received', 'in_review'].includes(r.status) && (
                  <div className="queue-actions">
                    <input
                      aria-label="Reply"
                      placeholder="Reply to the patient (required to finish)"
                      maxLength={1000}
                      value={note[r.id] || ''}
                      onChange={(e) => setNote({ ...note, [r.id]: e.target.value })}
                    />
                    {r.status === 'received' && (
                      <Button
                        variant="secondary"
                        disabled={a.busy}
                        onClick={() =>
                          void go(
                            'privacy/request/update',
                            { id: r.id, status: 'in_review' },
                            'Marked in review.',
                          )
                        }
                      >
                        <L en={'Start review'} />
                      </Button>
                    )}
                    <Button
                      disabled={a.busy}
                      onClick={() =>
                        void go(
                          'privacy/request/update',
                          { id: r.id, status: 'completed', note: note[r.id] },
                          'Completed.',
                        )
                      }
                    >
                      <L en={'Complete'} />
                    </Button>
                    <Button
                      variant="danger"
                      disabled={a.busy}
                      onClick={() =>
                        void go(
                          'privacy/request/update',
                          { id: r.id, status: 'rejected', note: note[r.id] },
                          'Rejected with a reason.',
                        )
                      }
                    >
                      <L en={'Reject'} />
                    </Button>
                    {['access', 'export'].includes(r.kind) && r.status === 'in_review' && (
                      <Button
                        variant="ghost"
                        disabled={a.busy}
                        onClick={() =>
                          void a.run(async () =>
                            downloadJson(`export-${r.mrn}.json`, await v2('privacy/export?id=' + r.id)),
                          )
                        }
                      >
                        <L en={'Prepare export (custodian)'} />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <Pager {...pagedReqs.pager} />
          {a.feedback}
        </Panel>
      )}
      {tab === 'notice' && (
        <Panel title="Versioned privacy policy">
          <p>
            <L
              en={
                'Privacy notices now use the bilingual draft, review, legal approval and publication workflow. Published history cannot be edited.'
              }
            />
          </p>
          <Button href="/admin/policies">
            <L en={'Open policy management'} />
          </Button>
        </Panel>
      )}
      {tab === 'retention' && (
        <Panel title="Retention policy (configuration only)">
          <Notice>
            <L
              en={
                'Nothing is deleted automatically. No period is assumed: enter what your legal advice approves, then approve it. Medical, financial and audit records stay until a reviewed process is built.'
              }
            />
          </Notice>
          <div className="ops-items">
            {ret?.policies.map((x) => (
              <div key={x.id} className="ops-item">
                <strong>{human(x.dataClass)}</strong> · {x.retentionYears ?? '—'} years ·{' '}
                {human(x.actionAfter)}{' '}
                <Badge tone={x.status === 'approved' ? 'green' : 'amber'}>{human(x.status)}</Badge>
                <p className="muted">{x.legalBasis}</p>
                {x.status === 'draft' && (
                  <Button
                    variant="secondary"
                    disabled={a.busy}
                    onClick={() =>
                      void go('privacy/retention/approve', { dataClass: x.dataClass }, 'Approved.')
                    }
                  >
                    <L en={'Approve'} />
                  </Button>
                )}
              </div>
            ))}
          </div>
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              void go(
                'privacy/retention/save',
                { dataClass: p.dataClass, years: Number(p.years), action: p.action, basis: p.basis },
                'Saved as a draft.',
              );
            }}
          >
            <Field label="Kind of record">
              <select value={p.dataClass} onChange={(e) => setP({ ...p, dataClass: e.target.value })}>
                {dataClasses.map((c) => (
                  <option key={c} value={c}>
                    {human(c)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Years">
              <input
                required
                type="number"
                min={1}
                max={100}
                value={p.years}
                onChange={(e) => setP({ ...p, years: e.target.value })}
              />
            </Field>
            <Field label="After that">
              <select value={p.action} onChange={(e) => setP({ ...p, action: e.target.value })}>
                <option value="review">
                  <L en={'Review'} />
                </option>
                <option value="archive">
                  <L en={'Archive'} />
                </option>
                <option value="anonymise">
                  <L en={'Anonymise'} />
                </option>
              </select>
            </Field>
            <Field label="Legal basis or advice reference">
              <input
                required
                minLength={3}
                maxLength={300}
                value={p.basis}
                onChange={(e) => setP({ ...p, basis: e.target.value })}
              />
            </Field>
            <Button type="submit" disabled={a.busy}>
              <L en={'Save draft'} />
            </Button>
          </form>
          {a.feedback}
        </Panel>
      )}
      {tab === 'holds' && (
        <Panel title="Legal holds">
          <Notice>
            <L
              en={
                'A hold marks a patient&apos;s records as needed for a legal matter. It is placed and released by the records custodian only.'
              }
            />
          </Notice>
          <div className="ops-items">
            {pagedHolds.rows.map((x) => (
              <div key={x.id} className="ops-item">
                <strong>{x.mrn}</strong> · {x.reason} {x.reference && <>· {x.reference}</>}{' '}
                <Badge tone={x.releasedAt ? 'neutral' : 'amber'}>
                  {x.releasedAt ? 'Released' : 'Active'}
                </Badge>
                {!x.releasedAt && (
                  <div className="queue-actions">
                    <input
                      aria-label="Release note"
                      placeholder="Why it is released"
                      maxLength={300}
                      value={note[x.id] || ''}
                      onChange={(e) => setNote({ ...note, [x.id]: e.target.value })}
                    />
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() =>
                        void go('privacy/hold/release', { id: x.id, note: note[x.id] }, 'Released.')
                      }
                    >
                      <L en={'Release'} />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Pager {...pagedHolds.pager} />
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              void go(
                'privacy/hold/place',
                { mrn: h.mrn, reason: h.reason, reference: h.reference || undefined },
                'Hold placed.',
              );
            }}
          >
            <Field label="Patient MRN">
              <input
                required
                minLength={3}
                maxLength={40}
                value={h.mrn}
                onChange={(e) => setH({ ...h, mrn: e.target.value })}
              />
            </Field>
            <Field label="Reason">
              <input
                required
                minLength={3}
                maxLength={300}
                value={h.reason}
                onChange={(e) => setH({ ...h, reason: e.target.value })}
              />
            </Field>
            <Field label="Reference (optional)">
              <input
                maxLength={80}
                value={h.reference}
                onChange={(e) => setH({ ...h, reference: e.target.value })}
              />
            </Field>
            <Button type="submit" disabled={a.busy}>
              <L en={'Place hold'} />
            </Button>
          </form>
          {a.feedback}
        </Panel>
      )}
    </div>
  );
}
