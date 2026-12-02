'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs, downloadCsv, downloadJson, lastDays } from './shared';

// Phase 3: medical documents, privacy, notification management, reports and the waiting-room display.

/* ----------------------------------------------------------------------------------------------- documents (clinician) */
type Doc = {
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
const categories: [string, string][] = [
  ['previous_report', 'Previous medical report'],
  ['external_prescription', 'External prescription'],
  ['diagnostic_report', 'Diagnostic report'],
  ['discharge_summary', 'Discharge document from another hospital'],
  ['referral', 'Referral'],
  ['other', 'Other'],
];
const lifeTone: Record<string, 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal'> = {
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

/* ----------------------------------------------------------------------------------------------- privacy: patient */
type PState = {
  notice: { version: string; title: string; bodyEn: string; bodyHi: string | null } | null;
  acknowledgedVersion: string | null;
  needsAcknowledgement: boolean;
  language: string;
  optional: { purpose: string; granted: boolean }[];
  history: { purpose: string; version: string; status: string; at: string }[];
  requests: {
    id: string;
    kind: string;
    status: string;
    detail: string;
    createdAt: string;
    dueAt: string;
    response: string | null;
    canDownload: boolean;
  }[];
};
const optionalLabel: Record<string, string> = {
  marketing_communications: 'Hospital news and offers (optional; your care never depends on it)',
  feedback_surveys: 'Feedback surveys (optional)',
};
const requestKinds: [string, string][] = [
  ['access', 'See the information you hold about me'],
  ['export', 'Give me a copy of my information'],
  ['correction', 'Correct my information'],
  ['restriction', 'Limit how my information is used'],
  ['erasure_review', 'Ask for my information to be reviewed for deletion'],
  ['consent_withdrawal', 'Withdraw an optional consent'],
  ['grievance', 'Make a complaint about my privacy'],
];
export function PrivacyCenter() {
  const [s, setS] = useState<PState | null>(null),
    [kind, setKind] = useState('access'),
    [detail, setDetail] = useState('');
  const a = useAction();
  const load = async () => setS(await v2<PState>('patient/privacy'));
  useEffect(() => {
    void a.run(load);
  }, []);
  if (!s) return <Panel title="Privacy and consent">{a.feedback}</Panel>;
  return (
    <div className="stack">
      <Panel title="Privacy and consent">
        {s.notice ? (
          <>
            <h3>{s.notice.title}</h3>
            <p className="muted">Version {s.notice.version}</p>
            <div className="notice-body">
              {(s.language === 'hi' && s.notice.bodyHi ? s.notice.bodyHi : s.notice.bodyEn)
                .split('\n')
                .map((l, i) => (
                  <p key={i}>{l}</p>
                ))}
            </div>
            {s.needsAcknowledgement ? (
              <Button
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await v2('patient/privacy/ack', { version: s.notice!.version });
                    await load();
                  }, 'Thank you. Your acknowledgement is recorded.')
                }
              >
                <L en={'I have read this notice'} />
              </Button>
            ) : (
              <Notice tone="success">You acknowledged version {s.acknowledgedVersion}.</Notice>
            )}
          </>
        ) : (
          <Notice>
            <L en={'The hospital has not published a privacy notice yet.'} />
          </Notice>
        )}
        <h3>
          <L en="Optional choices" />
        </h3>
        <p className="muted">
          <L en="These are separate from the information needed for your care and treatment. You can change them at any time." />
        </p>
        {s.optional.map((o) => (
          <label key={o.purpose} className="check-field">
            <input
              type="checkbox"
              checked={o.granted}
              disabled={a.busy}
              onChange={(e) =>
                void a.run(async () => {
                  await v2('patient/privacy/consent', { purpose: o.purpose, granted: e.target.checked });
                  await load();
                })
              }
            />{' '}
            {optionalLabel[o.purpose] || human(o.purpose)}
          </label>
        ))}
        <Field label="Language for messages from the hospital">
          <select
            value={s.language}
            onChange={(e) =>
              void a.run(async () => {
                await v2('patient/privacy/language', { language: e.target.value });
                await load();
              }, 'Saved.')
            }
          >
            <option value="en">
              <L en={'English'} />
            </option>
            <option value="hi">हिन्दी</option>
          </select>
        </Field>
        {a.feedback}
      </Panel>
      <Panel title="My privacy requests">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('patient/privacy/request', { kind, detail });
              setDetail('');
              await load();
            }, 'Request sent. The hospital will reply here.');
          }}
        >
          <Field label="What do you need?">
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {requestKinds.map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Details">
            <textarea
              required
              minLength={3}
              maxLength={1000}
              rows={3}
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en={'Send request'} />
          </Button>
        </form>
        <div className="ops-items">
          {s.requests.map((r) => (
            <div key={r.id} className="ops-item">
              <strong>{requestKinds.find(([k]) => k === r.kind)?.[1] || human(r.kind)}</strong>{' '}
              <Badge tone={r.status === 'completed' ? 'green' : r.status === 'rejected' ? 'red' : 'amber'}>
                {human(r.status)}
              </Badge>
              <p>{r.detail}</p>
              <p className="muted">
                {when(r.createdAt)} · reply due by {when(r.dueAt)} {r.response && <>· {r.response}</>}
              </p>
              <div className="queue-actions">
                {r.canDownload && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void a.run(async () =>
                        downloadJson('my-information.json', await v2('patient/privacy/export', { id: r.id })),
                      )
                    }
                  >
                    <L en={'Download my information'} />
                  </Button>
                )}
                {['received', 'in_review'].includes(r.status) && (
                  <Button
                    variant="ghost"
                    disabled={a.busy}
                    onClick={() =>
                      void a.run(async () => {
                        await v2('patient/privacy/withdraw', { id: r.id });
                        await load();
                      }, 'Request withdrawn.')
                    }
                  >
                    <L en={'Withdraw'} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="My consent and notice history">
        {!s.history.length && (
          <Notice>
            <L en={'Nothing recorded yet.'} />
          </Notice>
        )}
        <ul>
          {s.history.map((h, i) => (
            <li key={i}>
              {when(h.at)} · {human(h.purpose)} · {human(h.status)} · version {h.version}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- privacy: administration */
type Req = {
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
type Retention = {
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
const dataClasses = [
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
            {reqs.map((r) => (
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
            {ret?.holds.map((x) => (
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

/* ----------------------------------------------------------------------------------------------- notification centre */
type Tpl = { key: string; language: 'en' | 'hi'; subject: string; body: string; active: boolean };
type Job = {
  id: string;
  channel: string;
  template: string;
  state: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  nextAttemptAt: string;
  reference: string;
};
export function NotificationCenter() {
  const [tab, setTab] = useState<'history' | 'templates' | 'summary'>('history'),
    [tpl, setTpl] = useState<Tpl[]>([]),
    [jobs, setJobs] = useState<Job[]>([]),
    [state, setState] = useState(''),
    [sum, setSum] = useState<{
      byState: Record<string, number>;
      byChannel: Record<string, number>;
      byTemplate: Record<string, number>;
    } | null>(null),
    [range, setRange] = useState(lastDays(30)),
    [edit, setEdit] = useState<Tpl | null>(null);
  const a = useAction();
  const loadJobs = async () =>
    setJobs(await v2<Job[]>('notifications/history' + (state ? '?state=' + state : '')));
  useEffect(() => {
    void a.run(loadJobs);
  }, [state]);
  useEffect(() => {
    if (tab === 'templates') void a.run(async () => setTpl(await v2<Tpl[]>('notifications/templates')));
    if (tab === 'summary')
      void a.run(async () => setSum(await v2(`notifications/summary?from=${range.from}&to=${range.to}`)));
  }, [tab]);
  return (
    <div className="stack">
      <Notice>
        <L
          en={
            'Real SMS, WhatsApp and e-mail delivery is switched off until the hospital sets up its providers. Messages only say that something is waiting in the portal; they never carry clinical details.'
          }
        />
      </Notice>
      <Tabs
        tabs={[
          ['history', 'Delivery history'],
          ['templates', 'Templates'],
          ['summary', 'Summary'],
        ]}
        value={tab}
        onChange={setTab}
        label="Notification sections"
      />
      {tab === 'history' && (
        <Panel title="Delivery history">
          <Field label="Show">
            <select value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">
                <L en={'All'} />
              </option>
              {['queued', 'processing', 'sent', 'failed', 'dead_letter'].map((s) => (
                <option key={s} value={s}>
                  {human(s)}
                </option>
              ))}
            </select>
          </Field>
          {!jobs.length && (
            <Notice>
              <L en={'No notifications.'} />
            </Notice>
          )}
          <div className="ops-items">
            {jobs.map((j) => (
              <div key={j.id} className="ops-item">
                <strong>{human(j.template)}</strong> · {j.channel} · {j.reference}
                <p>
                  <Badge
                    tone={
                      j.state === 'sent'
                        ? 'green'
                        : ['failed', 'dead_letter'].includes(j.state)
                          ? 'red'
                          : 'amber'
                    }
                  >
                    <L en={j.state==='sent'?'Accepted by provider':human(j.state)} hi={j.state==='sent'?'प्रदाता ने स्वीकार किया':undefined} />
                  </Badge>{' '}
                  attempts {j.attempts} {j.lastError && <>· {human(j.lastError)}</>} · {when(j.createdAt)}
                </p>
                {['failed', 'dead_letter'].includes(j.state) &&
                  !['not_eligible', 'superseded'].includes(j.lastError || '') && (
                    <Button
                      variant="secondary"
                      disabled={a.busy}
                      onClick={() =>
                        void a.run(async () => {
                          if (
                            j.lastError === 'delivery_unknown' &&
                            !confirm('This message may already have reached the patient. Send again?')
                          )
                            return;
                          await v2('notifications/retry', {
                            id: j.id,
                            confirm: j.lastError === 'delivery_unknown',
                          });
                          await loadJobs();
                        }, 'Queued again.')
                      }
                    >
                      <L en={'Retry'} />
                    </Button>
                  )}
              </div>
            ))}
          </div>
          {a.feedback}
        </Panel>
      )}
      {tab === 'templates' && (
        <Panel title="Message templates">
          <div className="ops-items">
            {tpl.map((t) => (
              <div key={t.key + t.language} className="ops-item">
                <strong>{human(t.key)}</strong> · {t.language === 'hi' ? 'हिन्दी' : 'English'}{' '}
                {!t.active && (
                  <Badge tone="neutral">
                    <L en={'Off'} />
                  </Badge>
                )}
                <p>{t.body}</p>
                <Button variant="ghost" onClick={() => setEdit(t)}>
                  <L en={'Edit'} />
                </Button>
              </div>
            ))}
          </div>
          {edit && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void a.run(async () => {
                  await v2('notifications/template/save', {
                    key: edit.key,
                    language: edit.language,
                    subject: edit.subject,
                    body: edit.body,
                    active: edit.active,
                  });
                  setTpl(await v2<Tpl[]>('notifications/templates'));
                  setEdit(null);
                }, 'Template saved.');
              }}
            >
              <h3>
                {human(edit.key)} · {edit.language}
              </h3>
              <Field label="Subject (e-mail)">
                <input
                  required
                  minLength={3}
                  maxLength={120}
                  value={edit.subject}
                  onChange={(e) => setEdit({ ...edit, subject: e.target.value })}
                />
              </Field>
              <Field label="Message (no diagnoses, medicines or test results)">
                <textarea
                  required
                  minLength={10}
                  maxLength={500}
                  rows={3}
                  value={edit.body}
                  onChange={(e) => setEdit({ ...edit, body: e.target.value })}
                />
              </Field>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={edit.active}
                  onChange={(e) => setEdit({ ...edit, active: e.target.checked })}
                />{' '}
                Active
              </label>
              <div className="queue-actions">
                <Button type="submit" disabled={a.busy}>
                  <L en={'Save'} />
                </Button>
                <Button variant="ghost" onClick={() => setEdit(null)}>
                  <L en={'Cancel'} />
                </Button>
              </div>
            </form>
          )}
          {a.feedback}
        </Panel>
      )}
      {tab === 'summary' && (
        <Panel title="Delivery summary">
          <div className="queue-controls">
            <Field label="From">
              <input
                type="date"
                value={range.from}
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
            <Button
              variant="secondary"
              onClick={() =>
                void a.run(async () =>
                  setSum(await v2(`notifications/summary?from=${range.from}&to=${range.to}`)),
                )
              }
            >
              <L en={'Show'} />
            </Button>
          </div>
          {sum &&
            (['byState', 'byChannel', 'byTemplate'] as const).map((k) => (
              <ul key={k} className="queue-summary" aria-label={k}>
                {Object.entries(sum[k]).map(([name, c]) => (
                  <li key={name}>
                    <strong>{c}</strong>
                    <span>{human(name)}</span>
                  </li>
                ))}
              </ul>
            ))}
          {a.feedback}
        </Panel>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- reports */
type Json = Record<string, unknown>;
function Stat({ k, v }: { k: string; v: unknown }) {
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
  const table = (rows: Json[], name: string) =>
    rows.length ? (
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
            {rows.map((r, i) => (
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
    ) : (
      <Notice>
        <L en={'Nothing in this range.'} />
      </Notice>
    );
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
          {table(arr('doctors'), 'doc')}
          {csv('opd-doctors', arr('doctors'))}
          <h3>
            <L en="By day" />
          </h3>
          {table(arr('daily'), 'day')}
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
          {table(arr('byMethod'), 'm')}
          {csv('finance-methods', arr('byMethod'))}
          <h3>
            <L en="By doctor" />
          </h3>
          {table(arr('byDoctor'), 'd')}
          {csv('finance-doctors', arr('byDoctor'))}
          <h3>
            <L en="Daily cash closings" />
          </h3>
          {table(arr('closings'), 'c')}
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
          {table(arr('staffActivity'), 's')}
          {csv('staff-activity', arr('staffActivity'))}
        </Panel>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- waiting-room display */
type Display = {
  updatedAt: string;
  doctors: {
    doctor: string;
    room: string | null;
    nowServing: { token: string; state: string }[];
    next: string[];
    waiting: number;
  }[];
};
export function WaitingDisplay() {
  const [d, setD] = useState<Display | null>(null),
    [err, setErr] = useState('');
  useEffect(() => {
    const load = () =>
      v2<Display>('display')
        .then((x) => {
          setD(x);
          setErr('');
        })
        .catch(() => setErr('The display could not be updated. Showing the last information.'));
    void load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
  return (
    <main id="main" className="waiting-display" aria-live="polite">
      <h1>
        <L en="Please wait for your token" />
      </h1>
      {err && <p className="waiting-note">{err}</p>}
      {d && !d.doctors.length && (
        <p className="waiting-note">
          <L en={'No patients are waiting.'} />
        </p>
      )}
      <div className="waiting-grid">
        {d?.doctors.map((x) => (
          <section key={x.doctor} className="waiting-card" aria-label={x.doctor}>
            <h2>
              {x.doctor}
              {x.room ? ` · ${x.room}` : ''}
            </h2>
            <p className="waiting-label">
              <L en="Now" />
            </p>
            <p className="waiting-now">
              {x.nowServing.length ? x.nowServing.map((n) => n.token).join('  ') : '—'}
            </p>
            <p className="waiting-label">
              <L en="Next" /> ({x.waiting})
            </p>
            <p className="waiting-next">{x.next.length ? x.next.join('   ') : '—'}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
