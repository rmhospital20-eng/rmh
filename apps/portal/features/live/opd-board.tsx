'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { Entry, Expected, Board, DoctorRow, Overview, stateTone, sourceLabel } from './opd-shared';
import { PaidTransfer } from './paid-transfer';
/* ------------------------------------------------------------------------------------------------ queue board */
export function OpdBoard({ role }: { role: 'doctor' | 'staff' | 'admin' }) {
  const [date, setDate] = useState(localDay),
    [doctor, setDoctor] = useState(''),
    [board, setBoard] = useState<Board | null>(null),
    [doctors, setDoctors] = useState<DoctorRow[]>([]),
    [reason, setReason] = useState<Record<string, string>>({}),
    [target, setTarget] = useState<Record<string, string>>({}),
    [loaded, setLoaded] = useState(false);
  const a = useAction();
  const reception = role !== 'doctor';
  const load = async () => {
    const b = await v2<Board>(`opd/board?date=${date}${doctor ? '&doctor=' + doctor : ''}`);
    setBoard(b);
    setLoaded(true);
  };
  useEffect(() => {
    void a.run(load);
    const t = setInterval(() => void load().catch(() => undefined), 20000);
    return () => clearInterval(t);
  }, [date, doctor]);
  useEffect(() => {
    if (reception)
      void v2<Overview>('schedule/overview')
        .then((o) => setDoctors(o.doctors))
        .catch(() => undefined);
  }, [reception]);
  const act = (entry: Entry, action: string, ok: string, needReason = false) =>
    a.run(async () => {
      const why = (reason[entry.id] || '').trim();
      if (needReason && why.length < 3) throw new Error('Write a short reason (at least 3 characters).');
      await v2('queue/action', { entryId: entry.id, action, reason: why || undefined });
      await load();
    }, ok);
  const checkIn = (x: Expected) =>
    a.run(async () => {
      await api('staff/status', { id: x.id, status: 'checked_in' });
      await load();
    }, `${x.patient} checked in.`);
  const callNext = (doctorId: string) =>
    a.run(async () => {
      await v2('queue/call-next', { doctorId });
      await load();
    }, 'Next patient called.');
  const collect = (e: Entry, method: string) =>
    a.run(async () => {
      await api('staff/collect', { id: e.appointmentId, method });
      await load();
    }, 'Payment recorded.');
  const byDoctor = new Map<string, Entry[]>();
  for (const e of board?.entries || []) byDoctor.set(e.doctorId, [...(byDoctor.get(e.doctorId) || []), e]);
  const s = board?.summary;
  return (
    <Panel title={role === 'doctor' ? 'My queue' : 'OPD queue'}>
      <div className="queue-controls">
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {reception && (
          <Field label="Doctor">
            <select value={doctor} onChange={(e) => setDoctor(e.target.value)}>
              <option value="">
                <L en={'All doctors'} />
              </option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Button variant="secondary" onClick={() => void a.run(load)} disabled={a.busy}>
          <L en="Refresh" />
        </Button>
      </div>
      {s && (
        <ul className="queue-summary" aria-label="Daily summary">
          {(
            [
              ['Expected', s.expected],
              ['Waiting', s.waiting],
              ['In consultation', s.inConsultation],
              ['Completed', s.completed],
              ['No-show', s.noShow],
              ['Cancelled', s.cancelled],
              ['Walk-ins', s.walkIns],
              ['Online', s.online],
              ['Follow-ups', s.followUps],
            ] as [string, number][]
          ).map(([k, v]) => (
            <li key={k}>
              <strong>{v}</strong>
              <span>
                <L en={k} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {a.feedback}
      {!loaded && (
        <Notice>
          <L en={'Loading the queue…'} />
        </Notice>
      )}
      {loaded && !board?.entries.length && !board?.expected.length && (
        <Notice>
          <L en={'No visits for this date.'} />
        </Notice>
      )}
      {[...byDoctor.entries()].map(([doctorId, list]) => (
        <section key={doctorId} className="stack" aria-label={list[0].doctorName}>
          <div className="queue-doctor">
            <h3>{list[0].doctorName}</h3>
            {date === localDay() && (
              <Button variant="secondary" disabled={a.busy} onClick={() => void callNext(doctorId)}>
                <L en="Call next patient" />
              </Button>
            )}
          </div>
          <div className="ops-items">
            {list.map((e) => {
              const live = ['waiting', 'requeued', 'called', 'skipped', 'in_consultation'].includes(e.state);
              return (
                <div key={e.id} className="ops-item queue-entry">
                  <div className="queue-head">
                    <span className="queue-token">{e.tokenLabel}</span>
                    <div>
                      <strong>{e.patient}</strong> <span className="muted">{e.mrn}</span>
                      <p>
                        <Badge tone={stateTone[e.state] || 'neutral'}>{human(e.state)}</Badge>{' '}
                        <Badge tone="neutral">{sourceLabel[e.source] || human(e.source)}</Badge>{' '}
                        {e.priority > 0 && (
                          <Badge tone="amber">
                            {e.priority === 2 ? 'Urgent' : 'Priority'}
                            {e.priorityReason ? ': ' + e.priorityReason : ''}
                          </Badge>
                        )}{' '}
                        {reception && e.invoiceStatus && (
                          <Badge tone={e.invoiceStatus === 'settled' ? 'green' : 'amber'}>
                            {e.invoiceStatus === 'settled'
                              ? e.feePaise === 0
                                ? 'No fee'
                                : 'Paid ' + rupees(e.feePaise)
                              : 'Unpaid ' + rupees(e.feePaise)}
                          </Badge>
                        )}
                      </p>
                      <p className="muted">
                        {e.waitingMinutes !== null && <>Waiting {e.waitingMinutes} min · </>}
                        {e.consultMinutes !== null && <>Consultation {e.consultMinutes} min · </>}
                        {e.callCount > 0 && <>Called {e.callCount}× · </>}
                        {e.reference}
                      </p>
                    </div>
                  </div>
                  {live && (
                    <div className="queue-actions">
                      {['waiting', 'requeued', 'skipped'].includes(e.state) && (
                        <Button
                          variant="secondary"
                          disabled={a.busy}
                          onClick={() => void act(e, 'call', 'Patient called.')}
                        >
                          <L en="Call" />
                        </Button>
                      )}
                      {e.state === 'called' && (
                        <>
                          <Button
                            variant="secondary"
                            disabled={a.busy}
                            onClick={() => void act(e, 'recall', 'Called again.')}
                          >
                            <L en="Recall" />
                          </Button>
                          <Button
                            disabled={a.busy}
                            onClick={() => void act(e, 'start', 'Consultation started.')}
                          >
                            <L en="Start consultation" />
                          </Button>
                        </>
                      )}
                      {e.state === 'in_consultation' && role === 'doctor' && (
                        <Button href="/doctor/care">
                          <L en={'Open consultation'} />
                        </Button>
                      )}
                      {['waiting', 'requeued', 'called'].includes(e.state) && (
                        <Button
                          variant="ghost"
                          disabled={a.busy}
                          onClick={() => void act(e, 'skip', 'Skipped.')}
                        >
                          <L en="Skip" />
                        </Button>
                      )}
                      {e.state === 'skipped' && (
                        <Button
                          variant="ghost"
                          disabled={a.busy}
                          onClick={() => void act(e, 'requeue', 'Back in the queue.')}
                        >
                          <L en="Requeue" />
                        </Button>
                      )}
                    </div>
                  )}
                  {live && e.state !== 'in_consultation' && (
                    <details className="queue-more">
                      <summary>
                        <L en="More actions" />
                      </summary>
                      <Field label="Reason (needed for no-show, cancel, transfer, priority)">
                        <input
                          value={reason[e.id] || ''}
                          maxLength={300}
                          onChange={(ev) => setReason({ ...reason, [e.id]: ev.target.value })}
                        />
                      </Field>
                      <div className="queue-actions">
                        <Button
                          variant="ghost"
                          disabled={a.busy}
                          onClick={() => void act(e, 'no_show', 'Marked no-show.', true)}
                        >
                          <L en="No-show" />
                        </Button>
                        {reception && (
                          <Button
                            variant="danger"
                            disabled={a.busy}
                            onClick={() => void act(e, 'cancel', 'Visit cancelled.', true)}
                          >
                            <L en="Cancel visit" />
                          </Button>
                        )}
                        {role === 'doctor' && (
                          <>
                            <Button
                              variant="ghost"
                              disabled={a.busy}
                              onClick={() =>
                                void a.run(async () => {
                                  const why = (reason[e.id] || '').trim();
                                  if (why.length < 3)
                                    throw new Error('Write a short clinical reason for the priority.');
                                  await v2('queue/priority', {
                                    entryId: e.id,
                                    level: e.priority ? 0 : 1,
                                    reason: why,
                                  });
                                  await load();
                                }, 'Priority updated.')
                              }
                            >
                              <L en={e.priority ? 'Remove priority' : 'Mark priority'} />
                            </Button>
                          </>
                        )}
                      </div>
                      {reception && e.invoiceStatus === 'settled' && e.feePaise > 0 && (
                        <PaidTransfer
                          appointmentId={e.appointmentId}
                          currentDoctor={e.doctorId}
                          doctors={doctors}
                          onDone={load}
                        />
                      )}
                      {reception &&
                        e.source === 'walk_in' &&
                        !(e.invoiceStatus === 'settled' && e.feePaise > 0) && (
                          <div className="queue-actions">
                            <select
                              aria-label="Transfer to doctor"
                              value={target[e.id] || ''}
                              onChange={(ev) => setTarget({ ...target, [e.id]: ev.target.value })}
                            >
                              <option value="">
                                <L en={'Transfer to…'} />
                              </option>
                              {doctors
                                .filter((d) => d.id !== e.doctorId)
                                .map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                            </select>
                            <Button
                              variant="secondary"
                              disabled={a.busy || !target[e.id]}
                              onClick={() =>
                                void a.run(async () => {
                                  await v2('queue/transfer', {
                                    entryId: e.id,
                                    targetDoctorId: target[e.id],
                                    reason: (reason[e.id] || '').trim(),
                                  });
                                  await load();
                                }, 'Transferred with a new token.')
                              }
                            >
                              <L en="Transfer" />
                            </Button>
                          </div>
                        )}
                    </details>
                  )}
                  {reception &&
                    e.invoiceStatus === 'issued' &&
                    !['cancelled', 'no_show'].includes(e.state) && (
                      <div className="queue-actions">
                        {(['cash', 'upi_offline', 'card_offline'] as const).map((m) => (
                          <Button
                            key={m}
                            variant="ghost"
                            disabled={a.busy}
                            onClick={() => void collect(e, m)}
                          >
                            {human(m)}
                          </Button>
                        ))}
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {!!board?.expected.length && (
        <section className="stack">
          <h3>
            <L en="Expected, not yet arrived" />
          </h3>
          <div className="ops-items">
            {board.expected.map((x) => (
              <div key={x.id} className="ops-item">
                <strong>{x.patient}</strong> <span className="muted">{x.mrn}</span>
                <p>
                  {when(x.startsAt)} · {x.doctorName} · {sourceLabel[x.source] || human(x.source)}
                </p>
                {reception && (
                  <Button variant="secondary" disabled={a.busy} onClick={() => void checkIn(x)}>
                    <L en="Check in" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </Panel>
  );
}
