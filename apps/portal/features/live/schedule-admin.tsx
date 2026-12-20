'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { localDay, when } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { Overview, weekdays } from './opd-shared';
import { Pager, usePaged } from './pager';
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
  const pagedDoctors = usePaged(o?.doctors ?? []),
    pagedRooms = usePaged(rooms),
    pagedHolidays = usePaged(o?.holidays ?? []),
    pagedConflicts = usePaged(conflicts);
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
          {pagedDoctors.rows.map((d) => (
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
        <Pager {...pagedDoctors.pager} />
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
            {pagedConflicts.rows.map((c) => (
              <div key={c.id} className="ops-item">
                <strong>{c.patient}</strong> · {c.doctor} · {when(c.startsAt)} · {c.reference}
              </div>
            ))}
          </div>
          <Pager {...pagedConflicts.pager} />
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
          {pagedRooms.rows.map((r) => (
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
        <Pager {...pagedRooms.pager} />
      </Panel>
      <Panel title="Hospital holidays">
        <p>
          <L en="A holiday switches off unbooked slots. If visits are already booked that day, the change is refused and you must move or cancel them first." />
        </p>
        <div className="ops-items">
          {pagedHolidays.rows.map((h) => (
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
        <Pager {...pagedHolidays.pager} />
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
