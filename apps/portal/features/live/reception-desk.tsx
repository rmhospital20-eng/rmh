'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { DoctorRow, Overview, PatientHit, Candidate, ageText, reasonText } from './opd-shared';
/* ------------------------------------------------------------------------------------------------ reception */
export const blank = {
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
