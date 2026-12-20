'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { when, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel, Tabs, lastDays } from './shared';
import { Pager, usePaged } from './pager';
import { ask } from '../../components/confirm';
/* ----------------------------------------------------------------------------------------------- notification centre */
export type Tpl = { key: string; language: 'en' | 'hi'; subject: string; body: string; active: boolean };
export type Job = {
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
  const pagedJobs = usePaged(jobs, state),
    pagedTpl = usePaged(tpl);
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
            {pagedJobs.rows.map((j) => (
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
                    <L
                      en={j.state === 'sent' ? 'Accepted by provider' : human(j.state)}
                      hi={j.state === 'sent' ? 'प्रदाता ने स्वीकार किया' : undefined}
                    />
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
                            !(await ask({
                              title: 'Send again',
                              message: 'This message may already have reached the patient. Send again?',
                              confirmLabel: 'Send again',
                            }))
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
          <Pager {...pagedJobs.pager} />
          {a.feedback}
        </Panel>
      )}
      {tab === 'templates' && (
        <Panel title="Message templates">
          <div className="ops-items">
            {pagedTpl.rows.map((t) => (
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
          <Pager {...pagedTpl.pager} />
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
