'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { when, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, downloadJson } from './shared';
/* ----------------------------------------------------------------------------------------------- privacy: patient */
export type PState = {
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
export const optionalLabel: Record<string, string> = {
  marketing_communications: 'Hospital news and offers (optional; your care never depends on it)',
  feedback_surveys: 'Feedback surveys (optional)',
};
export const requestKinds: [string, string][] = [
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
