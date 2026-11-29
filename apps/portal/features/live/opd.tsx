'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human, message } from './client';
import { v2 } from './v2-client';

// Phase 2: OPD queue, reception desk (search, registration, walk-ins, follow-ups), review desk and scheduling admin.
// Every action is authorised again by the database function behind the route; this file only decides what to show.

type Entry = {
  id: string;
  token: number;
  tokenLabel: string;
  state: string;
  priority: number;
  priorityReason: string | null;
  source: string;
  doctorId: string;
  doctorName: string;
  enteredAt: string;
  calledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  callCount: number;
  appointmentId: string;
  reference: string;
  appointmentStatus: string;
  patient: string;
  mrn: string;
  invoiceStatus: string | null;
  feePaise: number;
  waitingMinutes: number | null;
  consultMinutes: number | null;
};
type Expected = {
  id: string;
  reference: string;
  source: string;
  patient: string;
  mrn: string;
  doctorName: string;
  startsAt: string;
  invoiceStatus: string | null;
  feePaise: number;
};
type Summary = Record<
  | 'booked'
  | 'expected'
  | 'waiting'
  | 'inConsultation'
  | 'completed'
  | 'noShow'
  | 'cancelled'
  | 'walkIns'
  | 'online'
  | 'followUps',
  number
>;
type Board = { date: string; scope: string; entries: Entry[]; expected: Expected[]; summary: Summary };
type DoctorRow = {
  id: string;
  name: string;
  dailyLimit: number | null;
  walkinLimit: number | null;
  availableNow: boolean;
  schedules: { id: string; weekday: number; start: string; end: string; minutes: number }[];
  breaks: { id: string; weekday: number; start: string; end: string; label: string }[];
};
type Overview = {
  settings: {
    walkinEnabled: boolean;
    walkinDailyLimit: number;
    sameDayBooking: boolean;
    bookingCutoffMinutes: number;
    maxAdvanceDays: number;
    followupWindowDays: number;
    queueOrdering: string;
  };
  doctors: DoctorRow[];
  holidays: { id: string; date: string; label: string }[];
};
type PatientHit = {
  id: string;
  mrn: string;
  name: string;
  birthDate: string | null;
  dobBasis: string;
  sex: string | null;
  ageYears: number | null;
  phoneHint: string | null;
  activeVisits: { id: string; reference: string; status: string; doctor: string; source: string }[] | null;
};
type Candidate = {
  id: string;
  mrn: string;
  name: string;
  reason: string;
  blocking: boolean;
  birthDate: string | null;
};

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const stateTone: Record<string, 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal'> = {
  expected: 'neutral',
  checked_in: 'blue',
  waiting: 'blue',
  requeued: 'blue',
  called: 'amber',
  in_consultation: 'teal',
  completed: 'green',
  skipped: 'amber',
  no_show: 'red',
  cancelled: 'red',
};
const sourceLabel: Record<string, string> = {
  online: 'Online booking',
  reception: 'Reception booking',
  walk_in: 'Walk-in',
  follow_up: 'Follow-up',
};

function useAction() {
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (task: () => Promise<void>, success = '') => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      await task();
      setMsg(success);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  return {
    busy,
    run,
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
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="surface ops-panel stack">
      <h2>
        <L en={title} />
      </h2>
      {children}
    </section>
  );
}
const ageText = (p: { ageYears: number | null; dobBasis: string }) =>
  p.ageYears === null ? 'Age unknown' : `${p.dobBasis === 'estimated' ? '~' : ''}${p.ageYears} y`;
const reasonText: Record<string, string> = {
  same_name_and_birth_date: 'Same name and date of birth',
  same_name_and_phone: 'Same name and phone number',
  similar_name_and_birth_date: 'Similar name, same date of birth',
  similar_name_and_phone: 'Similar name, same phone number',
  shared_phone: 'Shares a phone number (family members often do)',
};

/* ------------------------------------------------------------------------------------------------ paid transfer */
type TransferQuote = {
  eligible: boolean;
  reason: string | null;
  receivedPaise: number;
  newFeePaise: number;
  carriedPaise: number;
  additionalDuePaise: number;
  refundDuePaise: number;
  doctor: string;
};
const transferWhy: Record<string, string> = {
  visit_started: 'The consultation has started.',
  unpaid: 'The visit is unpaid: use the ordinary transfer.',
  balance_due: 'The invoice still has a balance.',
  doctor_unavailable: 'That doctor is not available now.',
  capacity: 'That doctor has reached the limit for today.',
  same_doctor: 'Choose a different doctor.',
  not_found: 'That doctor is not available at this branch.',
};
function PaidTransfer({
  appointmentId,
  currentDoctor,
  doctors,
  onDone,
}: {
  appointmentId: string;
  currentDoctor: string;
  doctors: DoctorRow[];
  onDone: () => Promise<void>;
}) {
  const [target, setTarget] = useState(''),
    [why, setWhy] = useState(''),
    [q, setQ] = useState<TransferQuote | null>(null);
  const a = useAction();
  return (
    <div className="stack">
      <p className="muted">
        <L en="Paid visit: the money stays on record. Billing approves the move and the difference in fee is shown first." />
      </p>
      <div className="queue-actions">
        <select
          aria-label="Move to doctor"
          value={target}
          onChange={(ev) => {
            setTarget(ev.target.value);
            setQ(null);
          }}
        >
          <option value="">
            <L en={'Move to…'} />
          </option>
          {doctors
            .filter((d) => d.id !== currentDoctor)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
        <Button
          variant="secondary"
          disabled={a.busy || !target}
          onClick={() =>
            void a.run(async () =>
              setQ(
                await v2<TransferQuote>(
                  `billing/transfer/quote?appointment=${appointmentId}&target=${target}`,
                ),
              ),
            )
          }
        >
          <L en="Check fees" />
        </Button>
      </div>
      {q && (
        <Notice tone={q.eligible ? 'info' : 'warning'}>
          {q.eligible
            ? `Paid ${rupees(q.receivedPaise)}; ${q.doctor} charges ${rupees(q.newFeePaise)}. ${q.additionalDuePaise > 0 ? 'Additional to collect: ' + rupees(q.additionalDuePaise) + '. ' : ''}${q.refundDuePaise > 0 ? 'Refund due after approval: ' + rupees(q.refundDuePaise) + '.' : ''}`
            : transferWhy[q.reason || ''] || 'This visit cannot be transferred.'}
        </Notice>
      )}
      {q?.eligible && (
        <div className="queue-actions">
          <input
            aria-label="Reason for the transfer"
            placeholder="Reason"
            maxLength={300}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
          <Button
            disabled={a.busy || why.trim().length < 3}
            onClick={() =>
              void a.run(async () => {
                await v2('billing/transfer/request', {
                  appointmentId,
                  targetDoctorId: target,
                  reason: why.trim(),
                });
                await onDone();
              }, 'Sent for billing approval.')
            }
          >
            <L en="Send for billing approval" />
          </Button>
        </div>
      )}
      {a.feedback}
    </div>
  );
}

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

/* ------------------------------------------------------------------------------------------------ reception */
const blank = {
  name: '',
  dobBasis: 'exact',
  birth: '',
  ageYears: '',
  sex: 'unknown',
  phone: '',
  phoneBelongsTo: '',
  email: '',
  address: '',
  emergencyName: '',
  emergencyPhone: '',
  guardianName: '',
  guardianRelationship: '',
  guardianPhone: '',
};
export function ReceptionDesk() {
  const [q, setQ] = useState(''),
    [hits, setHits] = useState<PatientHit[] | null>(null),
    [picked, setPicked] = useState<PatientHit | null>(null),
    [form, setForm] = useState(blank),
    [showForm, setShowForm] = useState(false),
    [consent, setConsent] = useState(false),
    [dupes, setDupes] = useState<Candidate[] | null>(null),
    [distinct, setDistinct] = useState(''),
    [doctors, setDoctors] = useState<DoctorRow[]>([]),
    [doctor, setDoctor] = useState(''),
    [checkIn, setCheckIn] = useState(true),
    [done, setDone] = useState<{ token?: string; reference: string; fee: number; doctor: string } | null>(
      null,
    ),
    [followDate, setFollowDate] = useState(localDay()),
    [slots, setSlots] = useState<{ id: string; doctor: string; startsAt: string }[]>([]),
    [followFrom, setFollowFrom] = useState('');
  const a = useAction();
  useEffect(() => {
    void v2<Overview>('schedule/overview')
      .then((o) => setDoctors(o.doctors))
      .catch(() => undefined);
  }, []);
  const set = (k: keyof typeof blank, v: string) => setForm({ ...form, [k]: v });
  const today = localDay(),
    eighteenYearsAgo = `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
  const minor =
    (form.dobBasis === 'exact' && form.birth && form.birth > eighteenYearsAgo) ||
    (form.dobBasis === 'estimated' && form.ageYears !== '' && Number(form.ageYears) < 18);
  const search = () =>
    a.run(async () => {
      setHits(await v2<PatientHit[]>('patients/search?q=' + encodeURIComponent(q.trim())));
    });
  const register = (withReason: boolean) =>
    a.run(async () => {
      const body = {
        name: form.name.trim(),
        dobBasis: form.dobBasis,
        birth: form.dobBasis === 'exact' ? form.birth || null : null,
        ageYears: form.dobBasis === 'estimated' && form.ageYears !== '' ? Number(form.ageYears) : null,
        sex: form.sex,
        phone: form.phone.trim() || undefined,
        phoneBelongsTo: form.phoneBelongsTo.trim() || undefined,
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        emergencyName: form.emergencyName.trim() || undefined,
        emergencyPhone: form.emergencyPhone.trim() || undefined,
        guardianName: form.guardianName.trim() || undefined,
        guardianRelationship: form.guardianRelationship.trim() || undefined,
        guardianPhone: form.guardianPhone.trim() || undefined,
        distinctReason: withReason ? distinct.trim() : undefined,
        consent: true,
      };
      const r = await v2<{
        ok: boolean;
        id?: string;
        mrn?: string;
        sharedPhone?: boolean;
        duplicates?: Candidate[];
      }>('patients/register', body);
      if (!r.ok) {
        setDupes(r.duplicates || []);
        return;
      }
      setDupes(null);
      setDistinct('');
      setForm(blank);
      setConsent(false);
      setShowForm(false);
      setHits([]);
      setPicked({
        id: r.id!,
        mrn: r.mrn!,
        name: body.name,
        birthDate: body.birth,
        dobBasis: body.dobBasis,
        sex: body.sex,
        ageYears: body.ageYears,
        phoneHint: null,
        activeVisits: null,
      });
    }, 'Patient registered.');
  const chooseExisting = (c: Candidate) => {
    setPicked({
      id: c.id,
      mrn: c.mrn,
      name: c.name,
      birthDate: c.birthDate,
      dobBasis: 'exact',
      sex: null,
      ageYears: null,
      phoneHint: null,
      activeVisits: null,
    });
    setDupes(null);
    setShowForm(false);
  };
  const walkin = () =>
    a.run(async () => {
      if (!picked || !doctor) throw new Error('Choose a patient and a doctor.');
      const r = await v2<{
        reference: string;
        feePaise: number;
        doctor?: string;
        queue?: { tokenLabel?: string };
      }>('walkin/create', { patientId: picked.id, doctorId: doctor, checkIn, consent: true });
      setDone({
        token: r.queue?.tokenLabel,
        reference: r.reference,
        fee: r.feePaise,
        doctor: doctors.find((d) => d.id === doctor)?.name || '',
      });
    }, 'Walk-in visit created.');
  const findSlots = () =>
    a.run(async () => {
      const all = await api<{ id: string; doctor: string; startsAt: string }[]>(
        'staff/slots?date=' + followDate,
      );
      setSlots(all);
    });
  return (
    <div className="stack">
      <Panel title="Find a patient">
        <p>
          <L en="Search by MRN, mobile number, name, date of birth (YYYY-MM-DD) or booking reference." />
        </p>
        <form
          className="queue-controls"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Field label="Search">
            <input value={q} onChange={(e) => setQ(e.target.value)} minLength={2} maxLength={100} required />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Search" />
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setShowForm(true);
              setPicked(null);
              setDone(null);
            }}
          >
            <L en="Register new patient" />
          </Button>
        </form>
        {hits && !hits.length && (
          <Notice>
            <L en={'No matching patient. Register a new patient if this is a new person.'} />
          </Notice>
        )}
        <div className="ops-items">
          {hits?.map((h) => (
            <div key={h.id} className="ops-item">
              <strong>{h.name}</strong> <span className="muted">{h.mrn}</span>
              <p>
                {ageText(h)} · {human(h.sex || 'unknown')} · {h.phoneHint || 'No phone on file'}
              </p>
              {!!h.activeVisits?.length && (
                <p>
                  <Badge tone="amber">
                    <L en={'Active visit'} />
                  </Badge>{' '}
                  {h.activeVisits.map((v) => `${v.doctor} (${human(v.status)})`).join(', ')}
                </p>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  setPicked(h);
                  setDone(null);
                  setShowForm(false);
                }}
              >
                <L en="Select" />
              </Button>
            </div>
          ))}
        </div>
      </Panel>

      {showForm && (
        <Panel title="Register new patient">
          <Notice>
            <L
              en={
                'Only the name, date of birth (or an estimated age) and sex are required. A patient does not need a smartphone, an e-mail address or their own mobile number.'
              }
            />
          </Notice>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              setDupes(null);
              void register(false);
            }}
          >
            <Field label="Full name">
              <input
                required
                minLength={2}
                maxLength={100}
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </Field>
            <div className="form-row">
              <Field label="Date of birth">
                <select value={form.dobBasis} onChange={(e) => set('dobBasis', e.target.value)}>
                  <option value="exact">
                    <L en={'Exact date'} />
                  </option>
                  <option value="estimated">
                    <L en={'Estimated age'} />
                  </option>
                  <option value="unknown">
                    <L en={'Not known'} />
                  </option>
                </select>
              </Field>
              {form.dobBasis === 'exact' && (
                <Field label="Birth date">
                  <input
                    type="date"
                    required
                    max={localDay()}
                    value={form.birth}
                    onChange={(e) => set('birth', e.target.value)}
                  />
                </Field>
              )}
              {form.dobBasis === 'estimated' && (
                <Field label="Estimated age (years)">
                  <input
                    type="number"
                    required
                    min={0}
                    max={130}
                    value={form.ageYears}
                    onChange={(e) => set('ageYears', e.target.value)}
                  />
                </Field>
              )}
              <Field label="Sex">
                <select value={form.sex} onChange={(e) => set('sex', e.target.value)}>
                  {['female', 'male', 'other', 'unknown'].map((x) => (
                    <option key={x} value={x}>
                      {human(x)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="form-row">
              <Field label="Mobile number (optional)">
                <input
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                />
              </Field>
              <Field label="Whose number is this? (optional)">
                <input
                  placeholder="Self, parent, spouse…"
                  maxLength={100}
                  value={form.phoneBelongsTo}
                  onChange={(e) => set('phoneBelongsTo', e.target.value)}
                />
              </Field>
              <Field label="E-mail (optional)">
                <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
              </Field>
            </div>
            <Field label="Address (optional)">
              <input maxLength={300} value={form.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <div className="form-row">
              <Field label="Emergency contact name (optional)">
                <input
                  maxLength={100}
                  value={form.emergencyName}
                  onChange={(e) => set('emergencyName', e.target.value)}
                />
              </Field>
              <Field label="Emergency contact phone (optional)">
                <input
                  type="tel"
                  value={form.emergencyPhone}
                  onChange={(e) => set('emergencyPhone', e.target.value)}
                />
              </Field>
            </div>
            {minor && (
              <fieldset className="stack">
                <legend>
                  <L en="Guardian (required for a child)" />
                </legend>
                <div className="form-row">
                  <Field label="Guardian name">
                    <input
                      required
                      maxLength={100}
                      value={form.guardianName}
                      onChange={(e) => set('guardianName', e.target.value)}
                    />
                  </Field>
                  <Field label="Relationship">
                    <input
                      maxLength={60}
                      value={form.guardianRelationship}
                      onChange={(e) => set('guardianRelationship', e.target.value)}
                    />
                  </Field>
                  <Field label="Guardian phone">
                    <input
                      type="tel"
                      required
                      value={form.guardianPhone}
                      onChange={(e) => set('guardianPhone', e.target.value)}
                    />
                  </Field>
                </div>
              </fieldset>
            )}
            <label className="check-field">
              <input
                type="checkbox"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />{' '}
              <L en="The patient (or guardian) has been shown the privacy notice and agrees to this registration." />
            </label>
            <Button type="submit" disabled={a.busy || !consent}>
              <L en="Register patient" />
            </Button>
          </form>
          {dupes && (
            <div className="stack" role="region" aria-label="Possible matches">
              <Notice tone="warning">
                {dupes.some((d) => d.blocking)
                  ? 'This may be a patient who is already registered. Choose the existing record, or register a different person with a reason.'
                  : 'Other patients use this phone number (family members often share one). Check before continuing.'}
              </Notice>
              <div className="ops-items">
                {dupes.map((d) => (
                  <div key={d.id} className="ops-item">
                    <strong>{d.name}</strong> <span className="muted">{d.mrn}</span>
                    <p>
                      {reasonText[d.reason] || human(d.reason)} {d.birthDate ? '· ' + d.birthDate : ''}
                    </p>
                    <Button variant="secondary" onClick={() => chooseExisting(d)}>
                      <L en="Use this patient" />
                    </Button>
                  </div>
                ))}
              </div>
              <Field label="This is a different person because… (recorded)">
                <input maxLength={300} value={distinct} onChange={(e) => setDistinct(e.target.value)} />
              </Field>
              <Button
                variant="danger"
                disabled={a.busy || distinct.trim().length < 3}
                onClick={() => void register(true)}
              >
                <L en="Register as a different person" />
              </Button>
            </div>
          )}
        </Panel>
      )}

      {picked && (
        <Panel title="Visit for the selected patient">
          <p>
            <strong>{picked.name}</strong> <span className="muted">{picked.mrn}</span> · {ageText(picked)}
          </p>
          {done ? (
            <Notice tone="success">
              {done.token ? `Token ${done.token} · ` : ''}
              {done.doctor} · reference {done.reference} · fee {done.fee ? rupees(done.fee) : 'none'}. Collect
              any payment from the queue screen.
            </Notice>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void walkin();
              }}
            >
              <Field label="Doctor">
                <select required value={doctor} onChange={(e) => setDoctor(e.target.value)}>
                  <option value="">
                    <L en={'Choose a doctor'} />
                  </option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} {d.availableNow ? '' : '(not available now)'}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="check-field">
                <input type="checkbox" checked={checkIn} onChange={(e) => setCheckIn(e.target.checked)} />{' '}
                <L en="Check in now and issue an OPD token" />
              </label>
              <Button type="submit" disabled={a.busy || !doctor}>
                <L en="Create walk-in visit" />
              </Button>
            </form>
          )}
          <details className="queue-more">
            <summary>
              <L en="Book a follow-up visit" />
            </summary>
            <p className="muted">
              <L
                en={
                  'A follow-up inside the follow-up window carries no consultation fee. Choose the day, then the same doctor&apos;s slot.'
                }
              />
            </p>
            <div className="queue-controls">
              <Field label="Previous visit (reference)">
                <select value={followFrom} onChange={(e) => setFollowFrom(e.target.value)}>
                  <option value="">
                    <L en={'Choose a visit'} />
                  </option>
                  {picked.activeVisits?.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.reference} · {v.doctor}
                    </option>
                  ))}
                  <option value="__other">
                    <L en={'Enter a reference below'} />
                  </option>
                </select>
              </Field>
              <Field label="Follow-up date">
                <input
                  type="date"
                  min={localDay()}
                  value={followDate}
                  onChange={(e) => setFollowDate(e.target.value)}
                />
              </Field>
              <Button variant="secondary" disabled={a.busy} onClick={() => void findSlots()}>
                <L en="Find slots" />
              </Button>
            </div>
            <div className="ops-items">
              {slots.map((s) => (
                <div key={s.id} className="ops-item">
                  {s.doctor} · {when(s.startsAt)}{' '}
                  <Button
                    variant="secondary"
                    disabled={a.busy || !followFrom || followFrom === '__other'}
                    onClick={() =>
                      void a.run(async () => {
                        await v2('followup/book', { fromId: followFrom, slotId: s.id });
                      }, 'Follow-up booked.')
                    }
                  >
                    <L en="Book" />
                  </Button>
                </div>
              ))}
            </div>
          </details>
        </Panel>
      )}
      {a.feedback}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ review desk */
type Review = {
  id: string;
  status: string;
  reason: string;
  decidedAt: string;
  mrn: string;
  name: string;
  candidates: { mrn: string; name: string }[] | null;
};
type Followup = {
  id: string;
  kind: string;
  createdAt: string;
  followupAt: string | null;
  followupNote: string | null;
  mrn: string;
  name: string;
  phone: string | null;
  prescriptionVersion: number;
};
export function ReviewDesk() {
  const [reviews, setReviews] = useState<Review[]>([]),
    [follow, setFollow] = useState<Followup[]>([]),
    [note, setNote] = useState<Record<string, string>>({});
  const a = useAction();
  const load = async () => {
    const [r, f] = await Promise.all([
      v2<Review[]>('patients/duplicates').catch(() => [] as Review[]),
      v2<Followup[]>('notices/followups').catch(() => [] as Followup[]),
    ]);
    setReviews(r);
    setFollow(f);
  };
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <div className="stack">
      <Panel title="Prescription corrections not yet acknowledged">
        <p>
          <L en="These patients have not opened a correction notice for 24 hours or more. Contact them and record what you did. External messages follow each patient's own preferences." />
        </p>
        {!follow.length && (
          <Notice>
            <L en={'No unacknowledged corrections.'} />
          </Notice>
        )}
        <div className="ops-items">
          {follow.map((f) => (
            <div key={f.id} className="ops-item">
              <strong>{f.name}</strong> <span className="muted">{f.mrn}</span>
              <p>
                {human(f.kind)} · prescription v{f.prescriptionVersion} · {when(f.createdAt)} ·{' '}
                {f.phone || 'No phone on file'}
              </p>
              {f.followupAt ? (
                <p>
                  <Badge tone="green">
                    <L en={'Followed up'} />
                  </Badge>{' '}
                  {f.followupNote} ({when(f.followupAt)})
                </p>
              ) : (
                <div className="queue-actions">
                  <Field label="What was done">
                    <input
                      maxLength={300}
                      value={note[f.id] || ''}
                      onChange={(e) => setNote({ ...note, [f.id]: e.target.value })}
                    />
                  </Field>
                  <Button
                    variant="secondary"
                    disabled={a.busy || (note[f.id] || '').trim().length < 3}
                    onClick={() =>
                      void a.run(async () => {
                        await v2('notices/followup', { id: f.id, note: note[f.id].trim() });
                        await load();
                      }, 'Follow-up recorded.')
                    }
                  >
                    <L en="Record follow-up" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Possible duplicate patients">
        <p>
          <L en="Registrations where staff decided the person is different from a similar record. Nothing is merged automatically." />
        </p>
        {!reviews.length && (
          <Notice>
            <L en={'No duplicate decisions to review.'} />
          </Notice>
        )}
        <div className="ops-items">
          {reviews.map((r) => (
            <div key={r.id} className="ops-item">
              <strong>{r.name}</strong> <span className="muted">{r.mrn}</span>
              <p>Similar to: {(r.candidates || []).map((c) => `${c.name} (${c.mrn})`).join(', ') || '—'}</p>
              <p className="muted">
                Reason given: {r.reason} · {when(r.decidedAt)}
              </p>
              {r.status === 'open' ? (
                <Button
                  variant="secondary"
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      await v2('patients/duplicates/close', { id: r.id });
                      await load();
                    }, 'Marked as reviewed.')
                  }
                >
                  <L en="Mark reviewed" />
                </Button>
              ) : (
                <Badge tone="green">
                  <L en={'Reviewed'} />
                </Badge>
              )}
            </div>
          ))}
        </div>
      </Panel>
      {a.feedback}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ scheduling admin */
export function ScheduleAdmin() {
  const [o, setO] = useState<Overview | null>(null),
    [s, setS] = useState<Overview['settings'] | null>(null),
    [brk, setBrk] = useState({ doctorId: '', weekday: 1, start: '13:00', end: '14:00', label: 'Lunch' }),
    [hol, setHol] = useState({ date: localDay(), label: '' }),
    [cap, setCap] = useState<Record<string, { daily: string; walkin: string }>>({}),
    [pol, setPol] = useState<{
      lateGraceMinutes: number;
      lateArrivalPolicy: string;
      followupScope: string;
      followupMaxFree: number;
    } | null>(null),
    [rooms, setRooms] = useState<{ doctorId: string; name: string; room: string | null }[]>([]),
    [roomEdit, setRoomEdit] = useState<Record<string, string>>({}),
    [conflicts, setConflicts] = useState<
      { id: string; reference: string; patient: string; startsAt: string; doctor: string }[]
    >([]);
  const a = useAction();
  const load = async () => {
    const r = await v2<Overview>('schedule/overview');
    setPol(await v2('schedule/policy'));
    setRooms(await v2('schedule/rooms'));
    setRoomEdit({});
    setO(r);
    setS(r.settings);
    setCap(
      Object.fromEntries(
        r.doctors.map((d) => [
          d.id,
          { daily: d.dailyLimit?.toString() || '', walkin: d.walkinLimit?.toString() || '' },
        ]),
      ),
    );
  };
  useEffect(() => {
    void a.run(load);
  }, []);
  // The database refuses a change that would hit booked visits and reports how many; show that to the administrator.
  const guarded = (task: () => Promise<unknown>, ok: string) =>
    a.run(async () => {
      setConflicts([]);
      const r = (await task()) as { ok?: boolean; conflicts?: typeof conflicts } | undefined;
      if (r && r.ok === false && r.conflicts?.length) {
        setConflicts(r.conflicts);
        throw new Error('Nothing was changed: booked visits would be affected. Move or cancel them first.');
      }
      await load();
    }, ok);
  if (!o || !s)
    return (
      <Panel title="Scheduling and capacity">
        {a.feedback || (
          <Notice>
            <L en={'Loading…'} />
          </Notice>
        )}
      </Panel>
    );
  const num = (k: keyof Overview['settings'], v: string) => setS({ ...s, [k]: Number(v) });
  return (
    <div className="stack">
      <Panel title="Booking and walk-in rules">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('schedule/settings', s);
              await load();
            }, 'Rules saved. Booked visits are not changed.');
          }}
        >
          <div className="form-row">
            <label className="check-field">
              <input
                type="checkbox"
                checked={s.walkinEnabled}
                onChange={(e) => setS({ ...s, walkinEnabled: e.target.checked })}
              />{' '}
              <L en="Allow walk-in visits" />
            </label>
            <label className="check-field">
              <input
                type="checkbox"
                checked={s.sameDayBooking}
                onChange={(e) => setS({ ...s, sameDayBooking: e.target.checked })}
              />{' '}
              <L en="Allow same-day online booking" />
            </label>
          </div>
          <div className="form-row">
            <Field label="Walk-ins per doctor per day">
              <input
                type="number"
                min={0}
                max={500}
                value={s.walkinDailyLimit}
                onChange={(e) => num('walkinDailyLimit', e.target.value)}
              />
            </Field>
            <Field label="Online booking cut-off (minutes before the slot)">
              <input
                type="number"
                min={0}
                max={1440}
                value={s.bookingCutoffMinutes}
                onChange={(e) => num('bookingCutoffMinutes', e.target.value)}
              />
            </Field>
            <Field label="Book up to (days ahead)">
              <input
                type="number"
                min={1}
                max={365}
                value={s.maxAdvanceDays}
                onChange={(e) => num('maxAdvanceDays', e.target.value)}
              />
            </Field>
            <Field label="Free follow-up window (days)">
              <input
                type="number"
                min={0}
                max={90}
                value={s.followupWindowDays}
                onChange={(e) => num('followupWindowDays', e.target.value)}
              />
            </Field>
          </div>
          <Field label="Queue ordering">
            <select value={s.queueOrdering} onChange={(e) => setS({ ...s, queueOrdering: e.target.value })}>
              <option value="earlier_of">
                <L en={'Earlier of appointment time and arrival'} />
              </option>
              <option value="appointment_time">
                <L en={'Appointment time'} />
              </option>
              <option value="check_in_time">
                <L en={'Arrival (check-in) time'} />
              </option>
            </select>
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Save rules" />
          </Button>
        </form>
      </Panel>
      <Panel title="Doctors: capacity and breaks">
        <div className="ops-items">
          {o.doctors.map((d) => (
            <div key={d.id} className="ops-item">
              <strong>{d.name}</strong>{' '}
              <Badge tone={d.availableNow ? 'green' : 'neutral'}>
                {d.availableNow ? 'Available now' : 'Not available now'}
              </Badge>
              <p className="muted">
                {d.schedules.length
                  ? d.schedules
                      .map(
                        (x) =>
                          `${weekdays[x.weekday].slice(0, 3)} ${x.start.slice(0, 5)}–${x.end.slice(0, 5)}`,
                      )
                      .join(' · ')
                  : 'No working hours set'}
              </p>
              <div className="queue-controls">
                <Field label="Daily limit (blank = none)">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={cap[d.id]?.daily || ''}
                    onChange={(e) => setCap({ ...cap, [d.id]: { ...cap[d.id], daily: e.target.value } })}
                  />
                </Field>
                <Field label="Walk-in limit (blank = branch rule)">
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={cap[d.id]?.walkin || ''}
                    onChange={(e) => setCap({ ...cap, [d.id]: { ...cap[d.id], walkin: e.target.value } })}
                  />
                </Field>
                <Button
                  variant="secondary"
                  disabled={a.busy}
                  onClick={() =>
                    void guarded(
                      () =>
                        v2('schedule/capacity', {
                          doctorId: d.id,
                          dailyLimit: cap[d.id]?.daily ? Number(cap[d.id].daily) : null,
                          walkinLimit: cap[d.id]?.walkin ? Number(cap[d.id].walkin) : null,
                        }),
                      'Capacity saved.',
                    )
                  }
                >
                  <L en="Save" />
                </Button>
              </div>
              {d.breaks.map((b) => (
                <p key={b.id}>
                  {b.label}: {weekdays[b.weekday]} {b.start.slice(0, 5)}–{b.end.slice(0, 5)}{' '}
                  <Button
                    variant="ghost"
                    disabled={a.busy}
                    onClick={() =>
                      void guarded(() => v2('schedule/break/remove', { id: b.id }), 'Break removed.')
                    }
                  >
                    <L en="Remove" />
                  </Button>
                </p>
              ))}
            </div>
          ))}
        </div>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void guarded(() => v2('schedule/break', brk), 'Break added.');
          }}
        >
          <h3>
            <L en="Add a recurring break" />
          </h3>
          <div className="form-row">
            <Field label="Doctor">
              <select
                required
                value={brk.doctorId}
                onChange={(e) => setBrk({ ...brk, doctorId: e.target.value })}
              >
                <option value="">
                  <L en={'Choose'} />
                </option>
                {o.doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Day">
              <select
                value={brk.weekday}
                onChange={(e) => setBrk({ ...brk, weekday: Number(e.target.value) })}
              >
                {weekdays.map((w, i) => (
                  <option key={w} value={i}>
                    {w}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="From">
              <input
                type="time"
                required
                value={brk.start}
                onChange={(e) => setBrk({ ...brk, start: e.target.value })}
              />
            </Field>
            <Field label="To">
              <input
                type="time"
                required
                value={brk.end}
                onChange={(e) => setBrk({ ...brk, end: e.target.value })}
              />
            </Field>
            <Field label="Label">
              <input
                required
                maxLength={80}
                value={brk.label}
                onChange={(e) => setBrk({ ...brk, label: e.target.value })}
              />
            </Field>
          </div>
          <Button type="submit" disabled={a.busy}>
            <L en="Add break" />
          </Button>
        </form>
      </Panel>
      {!!conflicts.length && (
        <Panel title="Booked visits in the way">
          <p>
            <L en="Resolve these visits (reschedule or cancel) with the patient, then try again." />
          </p>
          <div className="ops-items">
            {conflicts.map((c) => (
              <div key={c.id} className="ops-item">
                <strong>{c.patient}</strong> · {c.doctor} · {when(c.startsAt)} · {c.reference}
              </div>
            ))}
          </div>
        </Panel>
      )}
      <Panel title="Queue, late arrivals and follow-ups">
        <Notice>
          <L
            en={
              'Only patients who have checked in can be called. A patient who arrives long after their slot queues by arrival time, not by the old appointment time, unless you choose otherwise. A free follow-up needs a completed first visit, the same doctor (or department), the time window above, and is limited in number.'
            }
          />
        </Notice>
        {pol && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await v2('schedule/policy/set', {
                  lateGraceMinutes: pol.lateGraceMinutes,
                  lateArrivalPolicy: pol.lateArrivalPolicy,
                  followupScope: pol.followupScope,
                  followupMaxFree: pol.followupMaxFree,
                });
                await load();
              }, 'Policy saved.');
            }}
          >
            <div className="form-row">
              <Field label="Grace period for late arrivals (minutes)">
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={pol.lateGraceMinutes}
                  onChange={(e) => setPol({ ...pol, lateGraceMinutes: Number(e.target.value) })}
                />
              </Field>
              <Field label="After the grace period">
                <select
                  value={pol.lateArrivalPolicy}
                  onChange={(e) => setPol({ ...pol, lateArrivalPolicy: e.target.value })}
                >
                  <option value="by_arrival">
                    <L en={'Queue by arrival time'} />
                  </option>
                  <option value="keep_slot">
                    <L en={'Keep the appointment time'} />
                  </option>
                </select>
              </Field>
              <Field label="Free follow-up applies to">
                <select
                  value={pol.followupScope}
                  onChange={(e) => setPol({ ...pol, followupScope: e.target.value })}
                >
                  <option value="doctor">
                    <L en={'The same doctor'} />
                  </option>
                  <option value="department">
                    <L en={'Any doctor of the department'} />
                  </option>
                </select>
              </Field>
              <Field label="Free follow-ups per original visit">
                <input
                  type="number"
                  min={0}
                  max={5}
                  value={pol.followupMaxFree}
                  onChange={(e) => setPol({ ...pol, followupMaxFree: Number(e.target.value) })}
                />
              </Field>
            </div>
            <Button type="submit" disabled={a.busy}>
              <L en="Save policy" />
            </Button>
          </form>
        )}
      </Panel>
      <Panel title="Doctor rooms (waiting-room display)">
        <div className="ops-items">
          {rooms.map((r) => (
            <div key={r.doctorId} className="queue-controls">
              <strong>{r.name}</strong>
              <Field label="Room label">
                <input
                  maxLength={30}
                  value={roomEdit[r.doctorId] ?? r.room ?? ''}
                  onChange={(e) => setRoomEdit({ ...roomEdit, [r.doctorId]: e.target.value })}
                />
              </Field>
              <Button
                variant="secondary"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await v2('room/set', {
                      doctorId: r.doctorId,
                      label: roomEdit[r.doctorId] ?? r.room ?? '',
                    });
                    await load();
                  }, 'Room saved.')
                }
              >
                <L en="Save" />
              </Button>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Hospital holidays">
        <p>
          <L en="A holiday switches off unbooked slots. If visits are already booked that day, the change is refused and you must move or cancel them first." />
        </p>
        <div className="ops-items">
          {o.holidays.map((h) => (
            <div key={h.id} className="ops-item">
              {h.date} · {h.label}{' '}
              <Button
                variant="ghost"
                disabled={a.busy}
                onClick={() =>
                  void guarded(() => v2('schedule/holiday/remove', { id: h.id }), 'Holiday removed.')
                }
              >
                <L en="Remove" />
              </Button>
            </div>
          ))}
          {!o.holidays.length && (
            <Notice>
              <L en={'No upcoming holidays.'} />
            </Notice>
          )}
        </div>
        <form
          className="queue-controls"
          onSubmit={(e) => {
            e.preventDefault();
            void guarded(() => v2('schedule/holiday', hol), 'Holiday added.');
          }}
        >
          <Field label="Date">
            <input
              type="date"
              required
              min={localDay()}
              value={hol.date}
              onChange={(e) => setHol({ ...hol, date: e.target.value })}
            />
          </Field>
          <Field label="Name">
            <input
              required
              minLength={2}
              maxLength={80}
              value={hol.label}
              onChange={(e) => setHol({ ...hol, label: e.target.value })}
            />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Add holiday" />
          </Button>
        </form>
      </Panel>
      {a.feedback}
    </div>
  );
}
