'use client';
import { WebsiteManagement } from '../website';
import { useEffect, useRef, useState } from 'react';
import { Button, Field, Notice, Badge, Icon, Empty, L } from '@hms/ui';
import { api, localDay, when, rupees, human, message } from './client';
import { v2 } from './v2-client';
import type { StaffContext } from '../../lib/server/supabase';
import { MoveAppointment, InvoiceButton } from './care-panel';
import { navFor } from '../../lib/workspace-nav';
import { WorkspaceShell } from './shell';
import { Pager, usePaged } from './pager';
import { CollectMenu, IconAction, METHODS } from './row-actions';
import { ask, type AskOptions } from '../../components/confirm';
import { LiveAdminSettings, LiveRefunds } from './admin';
import type { Role } from '@hms/types';
type Appointment = {
  id: string;
  reference: string;
  patient: string | null;
  patientId: string | null;
  doctor: string;
  startsAt: string;
  status: string;
  feePaise: number | null;
  paymentStatus: string | null;
  paymentChoice: string | null;
  invoiceNumber: string | null;
};
const statusTone = (s: string) =>
  s === 'confirmed' || s === 'completed'
    ? 'green'
    : ['checked_in', 'in_consultation'].includes(s)
      ? 'amber'
      : ['cancelled', 'no_show'].includes(s)
        ? 'red'
        : 'neutral';
const payTone = (s: string) =>
  ['paid', 'captured', 'received'].includes(s) ? 'green' : s === 'needs_review' ? 'red' : 'amber';
type Patient = { id: string; name: string; mrn: string; birthDate: string | null };
type Slot = { id: string; doctor: string; startsAt: string };
type Team = { display_name: string; active: boolean; roles: string[] };
type Audit = {
  action: string;
  resource_type: string;
  result: string;
  occurred_at: string;
  resource_id: string;
};
export function LiveWorkspace({
  context,
  role,
  section,
  websiteUrl,
}: {
  context: StaffContext;
  role: Role;
  section: string;
  websiteUrl: string;
}) {
  const has = (p: string) => context.permissions.includes(p);
  const nav = navFor(role, has);
  const mapped: Record<string, string> = {
    queue: 'appointments',
    finance: 'billing',
    payments: 'billing',
    roles: 'staff',
    reports: 'overview',
    schedule: 'settings',
  };
  const current = mapped[section] || section;
  const allowed = nav.some((n) => n.id === current);
  const [date, setDate] = useState(localDay),
    [allDays, setAllDays] = useState(false),
    [rows, setRows] = useState<Appointment[]>([]),
    [patients, setPatients] = useState<Patient[]>([]),
    [slots, setSlots] = useState<Slot[]>([]),
    [team, setTeam] = useState<Team[]>([]),
    [audit, setAudit] = useState<Audit[]>([]),
    [search, setSearch] = useState(''),
    [patientQuery, setPatientQuery] = useState(''),
    [selected, setSelected] = useState(''),
    [newName, setNewName] = useState(''),
    [newPhone, setNewPhone] = useState(''),
    [birth, setBirth] = useState(''),
    [consent, setConsent] = useState(false),
    [bookingPatient, setBookingPatient] = useState(''),
    [bookingSlot, setBookingSlot] = useState(''),
    [bookConsent, setBookConsent] = useState(false),
    [note, setNote] = useState(''),
    [version, setVersion] = useState(0),
    [loadedNote, setLoadedNote] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [loading, setLoading] = useState(true);
  const lock = useRef(false),
    request = useRef(''),
    fetchedQuery = useRef('');
  const canReadAppointments = ['appointments.read', 'appointments.assigned.read', 'billing.read'].some(has),
    canReadPatients = ['patients.demographics.read', 'patients.assigned.read'].some(has);
  async function load() {
    if (!allowed) return;
    const tasks: Promise<unknown>[] = [];
    if (canReadAppointments && ['overview', 'appointments', 'consultations', 'billing'].includes(current))
      tasks.push(api<Appointment[]>(`staff/appointments${allDays ? '' : `?date=${date}`}`).then(setRows));
    if (canReadPatients && ['patients', 'appointments'].includes(current)) {
      fetchedQuery.current = current === 'patients' ? patientQuery : '';
      tasks.push(
        api<Patient[]>(
          `staff/patients?q=${encodeURIComponent(current === 'patients' ? patientQuery : '')}`,
        ).then(setPatients),
      );
    }
    if (has('appointments.create') && current === 'appointments')
      tasks.push(api<Slot[]>(`staff/slots?date=${date}`).then(setSlots));
    if (current === 'staff') tasks.push(api<Team[]>('staff/team').then(setTeam));
    if (current === 'audit') tasks.push(api<Audit[]>('staff/audit').then(setAudit));
    await Promise.all(tasks);
  }
  useEffect(() => {
    setLoading(true);
    setError('');
    setRows([]);
    setSlots([]);
    setPatients([]);
    setBookingSlot('');
    void load()
      .catch((e) => setError(message(e)))
      .finally(() => setLoading(false));
  }, [current, date, allDays]);
  // The search box filters the loaded visits instantly in the browser. Only the patient directory asks the
  // server, and only once typing pauses; the list on screen stays put until the new results arrive.
  useEffect(() => {
    const t = setTimeout(() => setPatientQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (current !== 'patients' || !canReadPatients || fetchedQuery.current === patientQuery) return;
    fetchedQuery.current = patientQuery;
    let live = true;
    api<Patient[]>(`staff/patients?q=${encodeURIComponent(patientQuery)}`)
      .then((r) => live && setPatients(r))
      .catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [patientQuery, current, canReadPatients]);
  async function run(task: () => Promise<void>, msg: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await task();
      setSuccess(msg);
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const change = (a: Appointment, status: string) =>
    void run(async () => {
      await api('staff/status', { id: a.id, status });
    }, 'Appointment updated.');
  const visible = rows.filter(
    (r) =>
      !search ||
      [r.patient, r.reference, r.doctor, r.status, r.invoiceNumber]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const filtered =
    current === 'consultations'
      ? visible.filter((r) => ['in_consultation', 'completed'].includes(r.status))
      : visible;
  const pagedAppointments = usePaged(filtered, `${current}|${search}|${date}|${allDays}`),
    pagedPatients = usePaged(patients, search),
    pagedTeam = usePaged(team),
    pagedAudit = usePaged(audit);
  const noteAppt = rows.find((r) => r.id === selected);
  const table = (
    <div className="surface live-table">
      <div className="live-table-head">
        <h3>{current === 'billing' ? 'Invoices & collections' : 'Appointment list'}</h3>
        <p>
          Showing {filtered.length} {filtered.length === 1 ? 'record' : 'records'}, up to 200 from the
          selected view.
        </p>
      </div>
      {filtered.length === 0 ? (
        <Empty title="No records" description="Try another date or search." />
      ) : (
        <div className="live-table-scroll">
          <table className="ws-appts">
            <thead>
              <tr>
                <th>
                  <L en="Patient" />
                </th>
                <th>
                  <L en="Visit" />
                </th>
                <th>
                  <L en="Status" />
                </th>
                {has('billing.read') && (
                  <th>
                    <L en="Payment" />
                  </th>
                )}
                <th className="ws-actions-head">
                  <L en="Actions" />
                </th>
              </tr>
            </thead>
            <tbody>
              {pagedAppointments.rows.map((a) => {
                const canCollect =
                  has('payments.collect') &&
                  a.paymentChoice === 'hospital' &&
                  a.paymentStatus === 'unpaid' &&
                  !!a.feePaise &&
                  ['confirmed', 'checked_in', 'in_consultation', 'completed'].includes(a.status);
                const askThen = (options: AskOptions, task: () => void) =>
                  void ask(options).then((ok) => ok && task());
                const notBilling = current !== 'billing';
                return (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.patient || 'Restricted'}</strong>
                      <small>{a.doctor}</small>
                    </td>
                    <td>
                      <span className="ws-when">{when(a.startsAt)}</span>
                      <small className="break-ref">{a.reference}</small>
                    </td>
                    <td>
                      <Badge tone={statusTone(a.status)}>{human(a.status)}</Badge>
                    </td>
                    {has('billing.read') && (
                      <td>
                        <span className="ws-money">{a.feePaise !== null ? rupees(a.feePaise) : '—'}</span>{' '}
                        {a.paymentStatus && (
                          <Badge tone={payTone(a.paymentStatus)}>{human(a.paymentStatus)}</Badge>
                        )}
                        {a.invoiceNumber && <small className="break-ref">{a.invoiceNumber}</small>}
                      </td>
                    )}
                    <td className="ws-actions">
                      <div className="ws-rowtools">
                        {notBilling && has('appointments.checkin') && a.status === 'confirmed' && (
                          <Button disabled={busy} onClick={() => change(a, 'checked_in')}>
                            <L en="Check in" />
                          </Button>
                        )}
                        {notBilling && has('clinical.assigned.write') && a.status === 'checked_in' && (
                          <Button disabled={busy} onClick={() => change(a, 'in_consultation')}>
                            <L en="Start visit" />
                          </Button>
                        )}
                        {canCollect && (
                          <CollectMenu
                            amount={rupees(a.feePaise ?? 0)}
                            reference={a.reference}
                            disabled={busy}
                            onPick={(method) =>
                              askThen(
                                {
                                  title: 'Record payment',
                                  message: `Confirm that ${rupees(a.feePaise ?? 0)} has actually been received in full?`,
                                  details: [
                                    `Recorded as: ${METHODS.find(([v]) => v === method)?.[1] ?? method}.`,
                                    'Payment status changes from Unpaid to Paid.',
                                    `The invoice${a.invoiceNumber ? ` ${a.invoiceNumber}` : ''} is settled and a receipt is issued.`,
                                    `The visit stays ${human(a.status)}. Payment does not change the visit status; it moves on at check-in and consultation.`,
                                  ],
                                  confirmLabel: 'Payment received',
                                },
                                () =>
                                  void run(async () => {
                                    await api('staff/collect', { id: a.id, method });
                                  }, 'Payment recorded.'),
                              )
                            }
                          />
                        )}
                        {notBilling &&
                          has('clinical.assigned.write') &&
                          ['in_consultation', 'completed'].includes(a.status) && (
                            <IconAction
                              icon="edit"
                              label="Open notes"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const d = await api<{ note: string; version: number }>(
                                    `staff/clinical?id=${a.id}`,
                                  );
                                  setSelected(a.id);
                                  setNote(d.note);
                                  setVersion(d.version);
                                  setLoadedNote(a.id);
                                }, 'Clinical draft loaded.')
                              }
                            />
                          )}
                        {notBilling && has('clinical.assigned.write') && a.status === 'in_consultation' && (
                          <IconAction
                            icon="stethoscope"
                            label="Finalise in consultation workspace"
                            disabled={busy}
                            onClick={() => {
                              window.location.href = '/doctor/care'; // completion is part of finalising the consultation (signed, atomic)
                            }}
                          />
                        )}
                        {has('billing.read') && <InvoiceButton id={a.id} compact />}
                        {has('appointments.create') && a.status === 'confirmed' && (
                          <MoveAppointment id={a.id} onDone={load} compact />
                        )}
                        {notBilling && has('appointments.checkin') && a.status === 'confirmed' && (
                          <IconAction
                            icon="userx"
                            label="Mark as no-show"
                            disabled={busy}
                            onClick={() =>
                              askThen(
                                {
                                  title: 'Mark as no-show',
                                  message: 'Mark this visit as no-show?',
                                  confirmLabel: 'Mark no-show',
                                  tone: 'danger',
                                },
                                () => change(a, 'no_show'),
                              )
                            }
                          />
                        )}
                        {notBilling &&
                          (has('appointments.create') || has('refunds.approve')) &&
                          ['confirmed', 'held'].includes(a.status) && (
                            <IconAction
                              icon="ban"
                              tone="danger"
                              label="Cancel visit"
                              disabled={busy}
                              onClick={() =>
                                askThen(
                                  {
                                    title: 'Cancel visit',
                                    message:
                                      'Cancel this future visit? Any received payment must be reconciled separately.',
                                    confirmLabel: 'Cancel visit',
                                    cancelLabel: 'Keep visit',
                                    tone: 'danger',
                                  },
                                  () =>
                                    void run(
                                      () => api('staff/cancel', { id: a.id }).then(() => {}),
                                      'Appointment cancelled. Check finance for any refund.',
                                    ),
                                )
                              }
                            />
                          )}
                        {a.paymentStatus === 'needs_review' && (
                          <span className="ws-flag">
                            <L en="Manual payment review required" />
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager {...pagedAppointments.pager} />
    </div>
  );
  const showTools = ['overview', 'appointments', 'consultations', 'billing'].includes(current);
  return (
    <WorkspaceShell
      role={role}
      current={current}
      nav={nav}
      context={context}
      websiteUrl={websiteUrl}
      title={allowed ? undefined : 'Module not available'}
    >
      {error && (
        <div role="alert" className="form-error">
          {error}
        </div>
      )}
      {success && <Notice tone="success">{success}</Notice>}
      {!allowed ? (
        <Notice tone="warning">
          <L
            en={
              'This module is not yet integrated or your role does not permit access. Use the available navigation.'
            }
          />
        </Notice>
      ) : (
        <>
          {showTools && canReadAppointments && (
            <div className="ws-toolbar" role="search">
              <div className="ws-segment" role="group" aria-label="Date range">
                <button type="button" aria-pressed={!allDays} onClick={() => setAllDays(false)}>
                  <L en={'Selected day'} />
                </button>
                <button type="button" aria-pressed={allDays} onClick={() => setAllDays(true)}>
                  <L en={'All recent'} />
                </button>
              </div>
              <label className="ws-input">
                <span className="sr-only">Visit date</span>
                <Icon name="calendar" size={16} />
                <input
                  type="date"
                  value={date}
                  disabled={allDays}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label className="ws-input is-search">
                <span className="sr-only">Filter records</span>
                <Icon name="search" size={16} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by reference, doctor or patient"
                />
              </label>
              <Button
                variant="secondary"
                icon="refresh"
                disabled={busy}
                onClick={() => void run(async () => {}, 'Records refreshed.')}
              >
                <L en={'Refresh'} />
              </Button>
            </div>
          )}
          {loading && (
            <p role="status">
              <L en={'Loading records…'} />
            </p>
          )}
          {current === 'overview' && (
            <>
              {canReadAppointments && (
                <div className="ws-kpis">
                  {[
                    {
                      label: 'Visits shown',
                      hint: 'Appointments in this view',
                      value: rows.length,
                      icon: 'calendar',
                      tone: '',
                    },
                    {
                      label: 'Confirmed',
                      hint: 'Booked, not yet arrived',
                      value: rows.filter((a) => a.status === 'confirmed').length,
                      icon: 'check',
                      tone: 'is-blue',
                    },
                    {
                      label: 'In clinic now',
                      hint: 'Checked in or in consultation',
                      value: rows.filter((a) => ['checked_in', 'in_consultation'].includes(a.status)).length,
                      icon: 'stethoscope',
                      tone: 'is-amber',
                    },
                    {
                      label: 'Completed',
                      hint: 'Visit finished',
                      value: rows.filter((a) => a.status === 'completed').length,
                      icon: 'shield',
                      tone: 'is-green',
                    },
                  ].map((k) => (
                    <div className="ws-kpi" key={k.label}>
                      <p>{k.label}</p>
                      <span className={`ws-kpi-icon ${k.tone}`} aria-hidden="true">
                        <Icon name={k.icon} size={20} />
                      </span>
                      <strong>{k.value}</strong>
                      <small>{k.hint}</small>
                    </div>
                  ))}
                </div>
              )}
              {!canReadAppointments && (
                <Notice>
                  <L en={'No appointment reporting permissions are assigned to this role.'} />
                </Notice>
              )}
            </>
          )}
          {['overview', 'appointments', 'consultations', 'billing'].includes(current) &&
            canReadAppointments &&
            table}
          {current === 'appointments' && has('appointments.create') && (
            <section className="surface live-panel stack">
              <h2>
                <L en={'Book at reception'} />
              </h2>
              <p>
                Use an existing registered patient, and choose an available time on {date}. Online and
                reception bookings share the same slot inventory.
              </p>
              <div className="form-grid">
                <Field label="Registered patient">
                  <select
                    value={bookingPatient}
                    onChange={(e) => {
                      setBookingPatient(e.target.value);
                      request.current = '';
                    }}
                  >
                    <option value="">
                      <L en={'Choose patient'} />
                    </option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.mrn}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Available slot">
                  <select
                    value={bookingSlot}
                    onChange={(e) => {
                      setBookingSlot(e.target.value);
                      request.current = '';
                    }}
                  >
                    <option value="">
                      <L en={'Choose slot'} />
                    </option>
                    {slots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.doctor} · {when(s.startsAt)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={bookConsent}
                  onChange={(e) => setBookConsent(e.target.checked)}
                />{' '}
                Patient has acknowledged the approved booking notice.
              </label>
              <Button
                disabled={busy || !bookingPatient || !bookingSlot || !bookConsent || allDays}
                onClick={() =>
                  void run(async () => {
                    if (!request.current) request.current = crypto.randomUUID();
                    await api('staff/book', {
                      slotId: bookingSlot,
                      patientId: bookingPatient,
                      requestId: request.current,
                      consent: true,
                    });
                    request.current = '';
                    setBookingSlot('');
                    setBookConsent(false);
                  }, 'Appointment confirmed; payment due at hospital.')
                }
              >
                <L en={'Confirm reception booking'} />
              </Button>
            </section>
          )}
          {current === 'patients' && (
            <>
              <section className="surface live-panel stack">
                <h2>
                  <L en={'Patient directory'} />
                </h2>
                <Field label="Search by name or MRN">
                  <input value={search} onChange={(e) => setSearch(e.target.value)} />
                </Field>
                {patients.length === 0 ? (
                  <Empty
                    title="No patients found"
                    description="Search or register a patient if authorized."
                  />
                ) : (
                  <div className="live-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>
                            <L en="Patient" />
                          </th>
                          <th>
                            <L en={'MRN'} />
                          </th>
                          <th>
                            <L en={'Date of birth'} />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedPatients.rows.map((p) => (
                          <tr key={p.id}>
                            <td>{p.name}</td>
                            <td className="break-ref">{p.mrn}</td>
                            <td>{p.birthDate || 'Not recorded'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <Pager {...pagedPatients.pager} />
              </section>
              {has('patients.register') && (
                <form
                  className="surface live-panel stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await api('staff/register', {
                        name: newName,
                        phone: newPhone || undefined,
                        birthDate: birth || undefined,
                        consent,
                      });
                      setNewName('');
                      setNewPhone('');
                      setBirth('');
                      setConsent(false);
                    }, 'Patient registered.');
                  }}
                >
                  <h2>
                    <L en={'Register patient'} />
                  </h2>
                  <Notice>
                    <L
                      en={
                        'Search for an existing record before creating a new MRN. Registration does not verify the supplied phone number.'
                      }
                    />
                  </Notice>
                  <div className="form-grid">
                    <Field label="Full name">
                      <input
                        required
                        maxLength={100}
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                      />
                    </Field>
                    <Field label="Phone (optional, +91…)">
                      <input type="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                    </Field>
                    <Field label="Date of birth (optional)">
                      <input
                        type="date"
                        max={localDay()}
                        value={birth}
                        onChange={(e) => setBirth(e.target.value)}
                      />
                    </Field>
                  </div>
                  <label className="check-field">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{' '}
                    Patient or authorized guardian has acknowledged the registration notice.
                  </label>
                  <Button type="submit" disabled={busy || !consent || newName.trim().length < 2}>
                    <L en={'Register patient'} />
                  </Button>
                </form>
              )}
            </>
          )}
          {selected && loadedNote === selected && noteAppt && has('clinical.assigned.write') && (
            <section className="surface live-panel stack">
              <h2>
                <L en={'Consultation draft'} />
              </h2>
              <p>
                {noteAppt.patient} · {noteAppt.reference} · version {version}
              </p>
              <Notice>
                <L
                  en={
                    'Draft notes are versioned. This is not a signed prescription or a finalized medical record.'
                  }
                />
              </Notice>
              <Field label="Clinical note">
                <textarea
                  rows={7}
                  maxLength={12000}
                  value={note}
                  disabled={noteAppt.status !== 'in_consultation'}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
              <Button
                disabled={busy || noteAppt.status !== 'in_consultation' || !note.trim()}
                onClick={() =>
                  void run(async () => {
                    const d = await v2<{ ok: boolean; conflict?: boolean; version?: number }>(
                      'consult/draft',
                      {
                        id: selected,
                        note,
                        baseVersion: version,
                      },
                    );
                    if (d.conflict)
                      throw new Error(
                        'This note was changed in another session. Your text is kept here; open the consultation workspace to compare and save.',
                      );
                    setVersion(d.version ?? version);
                  }, 'Draft saved as a new version.')
                }
              >
                <L en={'Save draft'} />
              </Button>
            </section>
          )}
          {current === 'staff' && (
            <section className="surface live-panel stack">
              <h2>
                <L en={'Branch team'} />
              </h2>
              <Notice>
                <L
                  en={
                    'Membership changes and invitations are currently provisioned by the administrator in Supabase. This screen reads the actual assignments.'
                  }
                />
              </Notice>
              {pagedTeam.rows.map((t, i) => (
                <div className="live-card-head" key={`${t.display_name}-${i}`}>
                  <div>
                    <strong>{t.display_name}</strong>
                    <p>{t.roles.map(human).join(', ')}</p>
                  </div>
                  <Badge tone={t.active ? 'green' : 'neutral'}>{t.active ? 'Active' : 'Inactive'}</Badge>
                </div>
              ))}
              <Pager {...pagedTeam.pager} />
            </section>
          )}
          {current === 'audit' && (
            <section className="surface live-panel">
              <h2>
                <L en={'Recent audit events'} />
              </h2>
              <div className="live-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>
                        <L en={'Action'} />
                      </th>
                      <th>
                        <L en={'Resource'} />
                      </th>
                      <th>
                        <L en={'Result'} />
                      </th>
                      <th>
                        <L en={'Timestamp'} />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAudit.rows.map((a, i) => (
                      <tr key={`${a.resource_id}-${i}`}>
                        <td>{a.action}</td>
                        <td>{a.resource_type}</td>
                        <td>{a.result}</td>
                        <td>{when(a.occurred_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager {...pagedAudit.pager} />
            </section>
          )}
          {current === 'billing' && has('refunds.approve') && <LiveRefunds />}
          {current === 'content' && <WebsiteManagement permissions={context.permissions} role={role} />}{' '}
          {current === 'settings' && has('settings.manage') && <LiveAdminSettings />}
          {current === 'settings' && (
            <section className="surface live-panel stack">
              <h2>
                <L en={'My access'} />
              </h2>
              <p>{context.roles.map(human).join(', ')}</p>
              <div className="live-actions">
                {context.permissions.map((p) => (
                  <Badge key={p}>{p}</Badge>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </WorkspaceShell>
  );
}
