'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human, message } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './extended-shared';
export function Leaves() {
  const [data, setData] = useState<{
      doctors: { id: string; name: string }[];
      leaves: { id: string; doctor: string; starts_at: string; ends_at: string }[];
    }>({ doctors: [], leaves: [] }),
    [doctor, setDoctor] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState('');
  const a = useAction();
  const load = async () => setData(await v2('leaves'));
  useEffect(() => {
    void a.run(load);
  }, []);
  const asIST = (s: string) => new Date(s + ':00+05:30').toISOString();
  return (
    <Panel title="Doctor leave calendar">
      <Notice>
        <L
          en={
            'Times are in IST. Existing confirmed or held appointments must be moved or cancelled before leave is added.'
          }
        />
      </Notice>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await v2('leaves', { doctorId: doctor, start: asIST(start), end: asIST(end) });
            await load();
            setStart('');
            setEnd('');
          }, 'Leave saved.');
        }}
      >
        <Field label="Doctor">
          <select required value={doctor} onChange={(e) => setDoctor(e.target.value)}>
            <option value="">
              <L en={'Choose doctor'} />
            </option>
            {data.doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="From (IST)">
            <input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Until (IST)">
            <input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Button type="submit" disabled={a.busy || !doctor || !start || !end || start >= end}>
          <L en={'Block availability'} />
        </Button>
      </form>
      {data.leaves.map((l) => (
        <div className="ops-item" key={l.id}>
          <strong>{l.doctor}</strong>
          <p>
            {when(l.starts_at)} – {when(l.ends_at)}
          </p>
        </div>
      ))}
      {a.feedback}
    </Panel>
  );
}
export function Reports() {
  const [from, setFrom] = useState(localDay().slice(0, 8) + '01'),
    [to, setTo] = useState(localDay),
    [data, setData] = useState<{
      visits: {
        day: string;
        visits: number;
        completed: number;
        cancelled: number;
        no_show: number;
        online: number;
      }[];
      collections: { method: string; total: number; transactions: number }[];
      refundPaise: number;
    } | null>(null);
  const a = useAction();
  const load = async () => setData(await v2(`reports?from=${from}&to=${to}`));
  useEffect(() => {
    void a.run(load);
  }, []);
  const total = data?.collections.reduce((s, c) => s + Number(c.total), 0) || 0;
  const exportCSV = () => {
    if (!data) return;
    const csv = [
      'day,visits,completed,cancelled,no_show,online',
      ...data.visits.map((v) => [v.day, v.visits, v.completed, v.cancelled, v.no_show, v.online].join(',')),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'appointment-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Panel title="Operational report">
        <div className="form-grid">
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <Button disabled={a.busy || from > to} onClick={() => void a.run(load)}>
          <L en={'Apply date range'} />
        </Button>
        {a.feedback}
      </Panel>
      {data && (
        <>
          <div className="live-kpis">
            {[
              ['Appointments', data.visits.reduce((n, v) => n + Number(v.visits), 0)],
              ['Completed', data.visits.reduce((n, v) => n + Number(v.completed), 0)],
              ['Gross captured', rupees(total)],
              ['Refunds (request date)', rupees(data.refundPaise)],
            ].map(([t, v]) => (
              <div className="surface live-kpi" key={t}>
                <p>{t}</p>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <Panel title="Appointment trends">
            {data.visits.map((v) => (
              <div className="ops-item" key={v.day}>
                <strong>{v.day}</strong>
                <p>
                  {v.visits} appointments · {v.completed} completed · {v.online} online
                </p>
                <progress
                  value={v.completed}
                  max={Math.max(1, v.visits)}
                  style={{ width: '100%', accentColor: '#017478' }}
                />
              </div>
            ))}
            <Button variant="secondary" onClick={exportCSV}>
              <L en={'Export visits CSV'} />
            </Button>
          </Panel>
          <Panel title="Collections by method">
            {data.collections.map((c) => (
              <div className="ops-item live-card-head" key={c.method}>
                <span>
                  {human(c.method)} · {c.transactions} transactions
                </span>
                <strong>{rupees(c.total)}</strong>
              </div>
            ))}
            <Notice>
              <L
                en={
                  'Gross captured amounts are not bank settlements or accounting revenue. Refunds grouped by request date; reconcile with gateway statements.'
                }
              />
            </Notice>
          </Panel>
        </>
      )}
    </>
  );
}
type OnboardingRow = {
  id: string;
  membershipId: string;
  name: string;
  state: 'invited' | 'identity_verified' | 'confirmed' | 'active' | 'suspended';
  source: string;
  plannedRole: string | null;
  invitedBy: string | null;
  inviteExpiresAt: string | null;
  verifiedBy: string | null;
};
// Administrator side of the approved onboarding workflow. Every step is authorised and state-checked in the database;
// this panel only presents the queue. The confirmation code is shown once, to the verifier, and is never stored in the page state beyond that.
export function Onboarding() {
  const [rows, setRows] = useState<OnboardingRow[]>([]),
    [issued, setIssued] = useState<{ name: string; code: string } | null>(null),
    [method, setMethod] = useState<'in_person' | 'second_channel'>('in_person'),
    [note, setNote] = useState(''),
    [loadError, setLoadError] = useState(''),
    // A sensitive action that failed for a stale authenticator check: kept so it can be retried after an inline re-check.
    [pending, setPending] = useState<null | (() => Promise<void>)>(null),
    [totp, setTotp] = useState('');
  const a = useAction();
  const load = async () => setRows(await v2<OnboardingRow[]>('team/onboarding'));
  useEffect(() => {
    let live = true;
    v2<OnboardingRow[]>('team/onboarding')
      .then((r) => live && setRows(r))
      .catch((e) => {
        if (!live) return;
        // A stale authenticator check on first load asks for a code here too (the retry then reloads the list).
        if ((e as { code?: string }).code === 'STEP_UP_REQUIRED') {
          setPending(() => async () => {});
          setLoadError('Enter your current authenticator code below to load this list.');
        } else setLoadError(message(e));
      });
    return () => {
      live = false;
    };
  }, []);
  const codeOf = (e: unknown) => (e as { code?: string }).code;
  // Runs a sensitive action; on STEP_UP_REQUIRED it asks for a fresh authenticator code here instead of failing.
  const guarded = (task: () => Promise<void>, success = '') =>
    a.run(async () => {
      try {
        await task();
      } catch (e) {
        if (codeOf(e) === 'STEP_UP_REQUIRED') {
          setPending(() => task);
          throw new Error('Enter your current authenticator code below to continue.');
        }
        throw e;
      }
    }, success);
  // A routine removal that would leave too few administrators can be repeated as an emergency suspension, after a confirmation.
  const withEmergency = async (call: (emergency: boolean) => Promise<unknown>) => {
    try {
      await call(false);
    } catch (e) {
      if (
        codeOf(e) === 'LAST_ADMIN_PROTECTED' &&
        window.confirm(
          'This would leave fewer than two administrators. Is this a suspected compromise that needs an emergency suspension?',
        )
      ) {
        await call(true);
      } else throw e;
    }
  };
  return (
    <Panel title="Staff onboarding and access">
      <Notice>
        <L
          en={
            'New staff get no access until a second administrator verifies their identity, the person enters the one-time code you give them in person, and an administrator (not the one who invited them) approves. Sensitive actions need an authenticator check within the last 10 minutes; sign in again if you are asked.'
          }
        />
      </Notice>
      {loadError && (
        <div className="form-error" role="alert">
          {loadError}
        </div>
      )}
      {pending && (
        <div className="ops-item stack">
          <Field label="Authenticator code (6 digits) to confirm it is you">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/D/g, ''))}
            />
          </Field>
          <Button
            disabled={a.busy || totp.length !== 6}
            onClick={() =>
              void a.run(async () => {
                const f = await api<{ factorId: string }>('auth/mfa', {});
                await api('auth/mfa-verify', { factorId: f.factorId, code: totp });
                setTotp('');
                const retry = pending;
                setPending(null);
                setLoadError('');
                await retry();
                await load();
              }, 'Verified. The action was completed.')
            }
          >
            <L en={'Verify and continue'} />
          </Button>
        </div>
      )}
      {issued && (
        <Notice>
          Confirmation code for {issued.name}: <code className="setup-secret">{issued.code}</code>. Give it to
          them in person or over a separate verified channel now; it is shown only once and expires in 15
          minutes.
        </Notice>
      )}
      <Field label="How you verified the person">
        <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
          <option value="in_person">
            <L en={'In person, against hospital ID'} />
          </option>
          <option value="second_channel">
            <L en={'Second verified channel'} />
          </option>
        </select>
      </Field>
      <Field label="Verification note (no ID numbers)">
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {rows.map((r) => (
        <div className="ops-item stack" key={r.id}>
          <strong>{r.name}</strong>
          <span>
            {human(r.state)}
            {r.plannedRole ? ` · planned role: ${human(r.plannedRole)}` : ''}
            {r.invitedBy ? ` · invited by ${r.invitedBy}` : ''}
          </span>
          {r.state === 'invited' && (
            <Button
              disabled={a.busy || note.trim().length < 3}
              onClick={() =>
                void guarded(async () => {
                  const res = await v2<{ ok: boolean; code: string }>('team/onboarding/verify', {
                    id: r.id,
                    method,
                    note,
                  });
                  setIssued({ name: r.name, code: res.code });
                  setNote('');
                  await load();
                })
              }
            >
              <L en={'Verify identity and issue code'} />
            </Button>
          )}
          {r.state === 'identity_verified' && (
            <span>
              <L en={'Waiting for them to enter the code.'} />
            </span>
          )}
          {r.state === 'confirmed' && (
            <Button
              disabled={a.busy}
              onClick={() =>
                void guarded(async () => {
                  await v2('team/onboarding/approve', { id: r.id });
                  await load();
                }, 'Access approved.')
              }
            >
              <L en={'Approve access'} />
            </Button>
          )}
          {(r.state === 'active' || r.state === 'confirmed') && (
            <Button
              variant="secondary"
              disabled={a.busy}
              onClick={() =>
                void guarded(async () => {
                  const reason = window.prompt('Reason for deactivating this person (recorded):');
                  if (!reason || reason.trim().length < 3) return;
                  await withEmergency((emergency) =>
                    v2('team/deactivate', { member: r.membershipId, reason, emergency }),
                  );
                  await load();
                }, 'Deactivated. Their access stops on the next request.')
              }
            >
              <L en={'Deactivate'} />
            </Button>
          )}
          {r.state !== 'invited' && r.state !== 'identity_verified' && (
            <Button
              variant="secondary"
              disabled={a.busy}
              onClick={() =>
                void guarded(async () => {
                  const reason = window.prompt(
                    'Reason for resetting this person’s authenticator (lost device, suspected misuse):',
                  );
                  if (!reason || reason.trim().length < 3) return;
                  if (
                    !window.confirm(
                      'This removes their authenticator and sessions and restarts verification. Continue?',
                    )
                  )
                    return;
                  await withEmergency((emergency) =>
                    v2('team/reonboard', { member: r.membershipId, reason, emergency }),
                  );
                  await load();
                }, 'Authenticator reset. Verification must be completed again.')
              }
            >
              <L en={'Reset authenticator'} />
            </Button>
          )}
        </div>
      ))}
      {a.feedback}
    </Panel>
  );
}
// 'nurse' is intentionally not offered: the nurse workflow is deferred and the database refuses new nurse assignments.
const roles = ['doctor', 'receptionist', 'billing', 'content_manager', 'super_admin'];
export function Team() {
  const [rows, setRows] = useState<
      { id: string; name: string; active: boolean; self: boolean; roles: string[] }[]
    >([]),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [role, setRole] = useState('receptionist');
  const [onboardingVersion, setOnboardingVersion] = useState(0);
  const a = useAction();
  const load = async () => setRows(await v2('team'));
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <>
      <Onboarding key={onboardingVersion} />
      <Panel title="Invite a staff member">
        <Notice>
          <L
            en={
              'Invitations are for non-clinical staff. Doctor registration and profile verification remain administrator-provisioned.'
            }
          />
        </Notice>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('team/invite', { name, email, role });
              await load();
              setOnboardingVersion((v) => v + 1); // the onboarding queue must show the new invitation
              setName('');
              setEmail('');
            }, 'Invitation requested.');
          }}
        >
          <Field label="Name">
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Work email">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Initial role">
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              {roles
                .filter((r) => !['doctor', 'super_admin'].includes(r))
                .map((r) => (
                  <option key={r} value={r}>
                    {human(r)}
                  </option>
                ))}
            </select>
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Invite staff" />
          </Button>
        </form>
      </Panel>
      <Panel title="Branch role assignments">
        {rows.map((r) => (
          <div className="ops-item stack" key={r.id}>
            <strong>
              {r.name} {r.self ? '(you)' : ''}
            </strong>
            {roles.map((role) => (
              <label className="check-field" key={role}>
                <input
                  type="checkbox"
                  disabled={r.self || !r.active || a.busy}
                  checked={r.roles.includes(role)}
                  onChange={(e) =>
                    setRows((old) =>
                      old.map((x) =>
                        x.id !== r.id
                          ? x
                          : {
                              ...x,
                              roles: e.target.checked
                                ? [...x.roles, role]
                                : x.roles.filter((y) => y !== role),
                            },
                      ),
                    )
                  }
                />
                {human(role)}
              </label>
            ))}
            {!r.self && (
              <Button
                variant="secondary"
                disabled={a.busy || !r.active}
                onClick={() =>
                  void a.run(async () => {
                    if (!confirm('Replace this member’s branch roles?')) return;
                    await v2('team/roles', { member: r.id, roles: r.roles });
                    await load();
                  }, 'Roles saved.')
                }
              >
                <L en="Save roles" />
              </Button>
            )}
          </div>
        ))}
        {a.feedback}
      </Panel>
    </>
  );
}
export function Notifications() {
  const [rows, setRows] = useState<
    {
      channel: string;
      template_key: string;
      state: string;
      attempts: number;
      last_error_code: string | null;
      created_at: string;
    }[]
  >([]);
  const a = useAction();
  const load = async () => setRows(await v2('notifications'));
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <Panel title="Notification delivery queue">
      <Notice>
        <L
          en={
            'Provider acceptance is not confirmed delivery. Failed or ambiguous deliveries need review. No sensitive diagnosis or treatment is included in messages.'
          }
        />
      </Notice>
      <Button variant="secondary" onClick={() => void a.run(load)}>
        <L en="Refresh jobs" />
      </Button>
      {rows.map((r, i) => (
        <div className="ops-item live-card-head" key={i}>
          <div>
            <strong>{human(r.template_key)}</strong>
            <p>
              {human(r.channel)} · {r.attempts} attempt(s) · {r.last_error_code || 'No error'}
            </p>
          </div>
          <Badge tone={r.state === 'sent' ? 'green' : r.state === 'dead_letter' ? 'amber' : 'neutral'}>
            {human(r.state)}
          </Badge>
        </div>
      ))}
      {a.feedback}
    </Panel>
  );
}
export function Inquiries() {
  const [rows, setRows] = useState<
    { id: string; full_name: string; phone: string; category: string; state: string; created_at: string }[]
  >([]);
  const a = useAction();
  const load = async () => setRows(await v2('inquiries'));
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <Panel title="Website callback requests">
      <Notice>
        <L
          en={
            'Only use contact details to respond to the requested inquiry. Do not solicit unrelated marketing.'
          }
        />
      </Notice>
      {rows.map((r) => (
        <div className="ops-item stack" key={r.id}>
          <div className="live-card-head">
            <strong>{r.full_name}</strong>
            <Badge>{human(r.state)}</Badge>
          </div>
          <p>
            {r.phone} · {human(r.category)}
          </p>
          {r.state !== 'closed' && (
            <div className="live-actions">
              {['contacted', 'closed'].map((s) => (
                <Button
                  key={s}
                  variant="secondary"
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      setRows(await v2('inquiries', { id: r.id, state: s }));
                    }, 'Inquiry updated.')
                  }
                >
                  {human(s)}
                </Button>
              ))}
            </div>
          )}
        </div>
      ))}
      {!rows.length && (
        <Notice>
          <L en={'No inquiries.'} />
        </Notice>
      )}
      {a.feedback}
    </Panel>
  );
}
export function PatientEdit() {
  const [q, setQ] = useState(''),
    [rows, setRows] = useState<{ id: string; name: string; mrn: string; birthDate: string | null }[]>([]),
    [id, setId] = useState(''),
    [name, setName] = useState(''),
    [birth, setBirth] = useState(''),
    [gender, setGender] = useState('');
  const a = useAction();
  return (
    <Panel title="Patient demographic corrections">
      <Notice>
        <L
          en={
            'Check the MRN and identity before changing demographics. Contact verification and record merges are intentionally separate.'
          }
        />
      </Notice>
      <Field label="Search by patient name / MRN">
        <input value={q} onChange={(e) => setQ(e.target.value)} />
      </Field>
      <Button
        variant="secondary"
        onClick={() =>
          void a.run(async () => setRows(await api('staff/patients?q=' + encodeURIComponent(q))))
        }
      >
        <L en="Search" />
      </Button>
      <Field label="Patient">
        <select
          value={id}
          onChange={(e) => {
            const row = rows.find((r) => r.id === e.target.value);
            setId(e.target.value);
            setName(row?.name || '');
            setBirth(row?.birthDate || '');
            setGender('');
          }}
        >
          <option value="">
            <L en={'Choose record'} />
          </option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.mrn}
            </option>
          ))}
        </select>
      </Field>
      {id && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('patient/edit', { id, name, birth: birth || null, gender: gender || null });
            }, 'Demographics saved.');
          }}
        >
          <Field label="Corrected name">
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Birth date">
            <input type="date" max={localDay()} value={birth} onChange={(e) => setBirth(e.target.value)} />
          </Field>
          <Field label="Gender (optional)">
            <select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">
                <L en={'Not recorded'} />
              </option>
              {['female', 'male', 'other', 'not_disclosed'].map((g) => (
                <option key={g} value={g}>
                  {human(g)}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Save corrections" />
          </Button>
        </form>
      )}
      {a.feedback}
    </Panel>
  );
}
