'use client';
import { useEffect, useState } from 'react';
import { Avatar, Badge, Button, Empty, Field, Icon, Notice, L } from '@hms/ui';
import { api, human, message } from './client';
import { v2 } from './v2-client';
import { useAction } from './extended-shared';
import { Pager, usePaged } from './pager';
import { ask, askReason } from '../../components/confirm';

type Member = { id: string; name: string; active: boolean; self: boolean; roles: string[] };
type OnboardingState = 'invited' | 'identity_verified' | 'confirmed' | 'active' | 'suspended';
type OnboardingRow = {
  id: string;
  membershipId: string;
  name: string;
  state: OnboardingState;
  source: string;
  plannedRole: string | null;
  invitedBy: string | null;
  inviteExpiresAt: string | null;
  verifiedBy: string | null;
};
type Tab = 'members' | 'onboarding' | 'invite';

// 'nurse' is intentionally not offered: the nurse workflow is deferred and the database refuses new nurse assignments.
const roles = ['doctor', 'receptionist', 'billing', 'content_manager', 'super_admin'];
const inviteRoles = roles.filter((r) => !['doctor', 'super_admin'].includes(r));
const stage: Record<
  OnboardingState,
  { label: string; tone: 'amber' | 'blue' | 'green' | 'red'; step: number }
> = {
  invited: { label: 'Invited', tone: 'amber', step: 1 },
  identity_verified: { label: 'Code issued', tone: 'blue', step: 2 },
  confirmed: { label: 'Awaiting approval', tone: 'amber', step: 3 },
  active: { label: 'Active', tone: 'green', step: 4 },
  suspended: { label: 'Suspended', tone: 'red', step: 4 },
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';
const codeOf = (e: unknown) => (e as { code?: string }).code;

function Person({ name, sub, you }: { name: string; sub?: string; you?: boolean }) {
  return (
    <div className="ws-person">
      <Avatar initials={initials(name)} />
      <div>
        <strong>
          {name}
          {you && <span className="ws-you">You</span>}
        </strong>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

// Administrator side of the approved onboarding workflow. Every step is authorised and state-checked in the database;
// this screen only presents the queue and the roles. The confirmation code is shown once, to the verifier.
export function Team({ mfaRequired = true }: { mfaRequired?: boolean }) {
  const [members, setMembers] = useState<Member[]>([]),
    [queue, setQueue] = useState<OnboardingRow[]>([]),
    [tab, setTab] = useState<Tab>('members'),
    [query, setQuery] = useState(''),
    [editing, setEditing] = useState<string | null>(null),
    [draft, setDraft] = useState<string[]>([]),
    [issued, setIssued] = useState<{ name: string; code: string } | null>(null),
    [copied, setCopied] = useState(false),
    [method, setMethod] = useState<'in_person' | 'second_channel'>('in_person'),
    [note, setNote] = useState(''),
    [loadError, setLoadError] = useState(''),
    // A sensitive action that failed for a stale authenticator check: kept so it can be retried after an inline re-check.
    [pending, setPending] = useState<null | (() => Promise<void>)>(null),
    [totp, setTotp] = useState(''),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [role, setRole] = useState('receptionist');
  const a = useAction();
  const loadMembers = async () => setMembers(await v2<Member[]>('team'));
  const loadQueue = async () => setQueue(await v2<OnboardingRow[]>('team/onboarding'));
  const reload = async () => {
    await loadMembers();
    await loadQueue();
  };
  useEffect(() => {
    let live = true;
    void a.run(loadMembers);
    v2<OnboardingRow[]>('team/onboarding')
      .then((r) => live && setQueue(r))
      .catch((e) => {
        if (!live) return;
        // A stale authenticator check on first load asks for a code here too (the retry then reloads the list).
        if (codeOf(e) === 'STEP_UP_REQUIRED') {
          setPending(() => async () => {});
          setLoadError('Enter your current authenticator code below to load this list.');
        } else setLoadError(message(e));
      });
    return () => {
      live = false;
    };
  }, []);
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
        (await ask({
          title: 'Emergency suspension',
          message:
            'This would leave fewer than two administrators. Is this a suspected compromise that needs an emergency suspension?',
          confirmLabel: 'Suspend now',
          tone: 'danger',
        }))
      ) {
        await call(true);
      } else throw e;
    }
  };

  const activeMembers = members.filter((m) => m.active);
  const open = queue.filter((r) => !['active', 'suspended'].includes(r.state));
  const q = query.trim().toLowerCase();
  const shown = members.filter(
    (m) => !q || m.name.toLowerCase().includes(q) || m.roles.some((r) => human(r).toLowerCase().includes(q)),
  );
  const pagedMembers = usePaged(shown, q);
  const visible = pagedMembers.rows;
  // What needs an administrator first: approvals, then codes to issue, then everything else.
  const rank: Record<OnboardingState, number> = {
    confirmed: 0,
    identity_verified: 1,
    invited: 2,
    active: 3,
    suspended: 4,
  };
  const orderedQueue = [...queue].sort((x, y) => rank[x.state] - rank[y.state]);
  const pagedQueue = usePaged(orderedQueue);
  const visibleQueue = pagedQueue.rows;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'members', label: 'Members' },
    { id: 'onboarding', label: 'Onboarding', count: open.length },
    { id: 'invite', label: 'Invite staff' },
  ];

  return (
    <>
      <div className="ws-stats">
        {[
          { label: 'Active members', value: activeMembers.length, icon: 'users', tone: '' },
          {
            label: 'Administrators',
            value: activeMembers.filter((m) => m.roles.includes('super_admin')).length,
            icon: 'shield',
            tone: 'is-blue',
          },
          { label: 'Onboarding in progress', value: open.length, icon: 'clock', tone: 'is-amber' },
        ].map((k) => (
          <div className="ws-kpi" key={k.label}>
            <p>{k.label}</p>
            <span className={`ws-kpi-icon ${k.tone}`} aria-hidden="true">
              <Icon name={k.icon} size={20} />
            </span>
            <strong>{k.value}</strong>
          </div>
        ))}
      </div>

      <div className="ws-tabs" role="tablist" aria-label="Team sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`team-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`team-panel-${t.id}`}
            onClick={() => setTab(t.id)}
          >
            <L en={t.label} />
            {!!t.count && <span className="ws-count">{t.count}</span>}
          </button>
        ))}
      </div>

      {a.feedback}

      {tab === 'members' && (
        <section
          className="ws-panel"
          role="tabpanel"
          id="team-panel-members"
          aria-labelledby="team-tab-members"
        >
          <div className="ws-card-head">
            <div>
              <h2>
                <L en={'Team members'} />
              </h2>
              <p>
                {members.length} {members.length === 1 ? 'person' : 'people'} in this branch
              </p>
            </div>
            <label className="ws-input is-search">
              <span className="sr-only">Search team</span>
              <Icon name="search" size={16} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or role"
              />
            </label>
          </div>
          {shown.length === 0 ? (
            <Empty
              title={members.length ? 'No matching members' : 'No team members yet'}
              description={
                members.length ? 'Try a different name or role.' : 'Invite staff from the Invite tab.'
              }
              icon="users"
            />
          ) : (
            <div className="ws-scroll">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>
                      <L en={'Member'} />
                    </th>
                    <th>
                      <L en={'Roles'} />
                    </th>
                    <th>
                      <L en={'Status'} />
                    </th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.flatMap((m) => {
                    const isEditing = editing === m.id;
                    const row = (
                      <tr key={m.id}>
                        <td>
                          <Person name={m.name} you={m.self} />
                        </td>
                        <td>
                          <div className="ws-chips">
                            {m.roles.length ? (
                              m.roles.map((r) => (
                                <span className="ws-chip" key={r}>
                                  {human(r)}
                                </span>
                              ))
                            ) : (
                              <span className="ws-chip is-muted">No roles</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <Badge tone={m.active ? 'green' : 'neutral'}>
                            {m.active ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="ws-actions">
                          {!m.self && m.active && (
                            <Button
                              variant="secondary"
                              icon="edit"
                              disabled={a.busy}
                              onClick={() => {
                                setEditing(isEditing ? null : m.id);
                                setDraft(m.roles);
                              }}
                            >
                              <L en={isEditing ? 'Close' : 'Edit roles'} />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                    if (!isEditing) return [row];
                    return [
                      row,
                      <tr className="ws-roleedit" key={`${m.id}-edit`}>
                        <td colSpan={4}>
                          <div className="ws-roleedit-box">
                            <div className="ws-chips" role="group" aria-label={`Roles for ${m.name}`}>
                              {roles.map((r) => (
                                <label className="ws-chiptoggle" key={r}>
                                  <input
                                    type="checkbox"
                                    disabled={a.busy}
                                    checked={draft.includes(r)}
                                    onChange={(e) =>
                                      setDraft((d) =>
                                        e.target.checked ? [...d, r] : d.filter((x) => x !== r),
                                      )
                                    }
                                  />
                                  <span>{human(r)}</span>
                                </label>
                              ))}
                            </div>
                            <div className="ws-row-actions" style={{ justifyContent: 'flex-start' }}>
                              <Button
                                disabled={a.busy}
                                onClick={() =>
                                  void a.run(async () => {
                                    if (
                                      !(await ask({
                                        title: 'Save roles',
                                        message: 'Replace this member’s branch roles?',
                                        confirmLabel: 'Replace roles',
                                      }))
                                    )
                                      return;
                                    await v2('team/roles', { member: m.id, roles: draft });
                                    await loadMembers();
                                    setEditing(null);
                                  }, 'Roles saved.')
                                }
                              >
                                <L en={'Save roles'} />
                              </Button>
                              <Button variant="ghost" disabled={a.busy} onClick={() => setEditing(null)}>
                                <L en={'Cancel'} />
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>,
                    ];
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pager {...pagedMembers.pager} />
        </section>
      )}

      {tab === 'onboarding' && (
        <section
          className="ws-panel"
          role="tabpanel"
          id="team-panel-onboarding"
          aria-labelledby="team-tab-onboarding"
        >
          <div className="ws-card-head">
            <div>
              <h2>
                <L en={'Staff onboarding and access'} />
              </h2>
              <p>Invite, verify, confirm and approve. Every step is checked by the database.</p>
            </div>
          </div>
          <div className="ws-panel-body">
            <Notice>
              <L
                en={
                  mfaRequired
                    ? 'New staff get no access until a second administrator verifies their identity, the person enters the one-time code you give them in person, and an administrator (not the one who invited them) approves. Sensitive actions need an authenticator check within the last 10 minutes; sign in again if you are asked.'
                    : 'New staff get no access until a second administrator verifies their identity, the person enters the one-time code you give them in person, and an administrator (not the one who invited them) approves.'
                }
              />
            </Notice>
            {loadError && (
              <div className="form-error" role="alert">
                {loadError}
              </div>
            )}
            {pending && (
              <div className="ws-invite">
                <Field label="Authenticator code (6 digits) to confirm it is you">
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totp}
                    onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                  />
                </Field>
                <div>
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
                        await reload();
                      }, 'Verified. The action was completed.')
                    }
                  >
                    <L en={'Verify and continue'} />
                  </Button>
                </div>
              </div>
            )}
            {issued && (
              <div className="ws-code" role="status">
                <div>
                  <small className="ws-hint">Confirmation code for {issued.name}</small>
                  <div>
                    <code>{issued.code}</code>
                  </div>
                </div>
                <p>
                  Give it to them in person or over a separate verified channel now. It is shown only once and
                  expires in 15 minutes.
                </p>
                <Button
                  variant="secondary"
                  icon="file"
                  onClick={() => {
                    void navigator.clipboard?.writeText(issued.code).then(() => setCopied(true));
                  }}
                >
                  <L en={copied ? 'Copied' : 'Copy code'} />
                </Button>
              </div>
            )}
            <div className="ws-invite">
              <Field
                label="How you verified the person"
                hint="Used when you press “Verify identity” on a row below."
              >
                <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  <option value="in_person">In person, against hospital ID</option>
                  <option value="second_channel">Second verified channel</option>
                </select>
              </Field>
              <Field
                label="Verification note (no ID numbers)"
                hint="At least 3 characters. Recorded in the audit log."
              >
                <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </div>
          </div>
          {queue.length === 0 ? (
            <Empty
              title="No onboarding records"
              description="Invited staff appear here until they are approved."
              icon="users"
            />
          ) : (
            <div className="ws-scroll">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>
                      <L en={'Person'} />
                    </th>
                    <th>
                      <L en={'Stage'} />
                    </th>
                    <th>
                      <L en={'Invited by'} />
                    </th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleQueue.map((r) => {
                    const st = stage[r.state];
                    return (
                      <tr key={r.id}>
                        <td>
                          <Person
                            name={r.name}
                            sub={r.plannedRole ? `Planned role: ${human(r.plannedRole)}` : undefined}
                          />
                        </td>
                        <td>
                          <Badge tone={st.tone}>{st.label}</Badge>
                          <div className="ws-steps" aria-hidden="true">
                            {[1, 2, 3, 4].map((n) => (
                              <i
                                key={n}
                                className={n <= st.step && r.state !== 'suspended' ? 'is-done' : ''}
                              />
                            ))}
                          </div>
                        </td>
                        <td>{r.invitedBy || '—'}</td>
                        <td className="ws-actions">
                          <div className="ws-row-actions">
                            {r.state === 'invited' && (
                              <Button
                                disabled={a.busy || note.trim().length < 3}
                                onClick={() =>
                                  void guarded(async () => {
                                    const res = await v2<{ ok: boolean; code: string }>(
                                      'team/onboarding/verify',
                                      { id: r.id, method, note },
                                    );
                                    setIssued({ name: r.name, code: res.code });
                                    setCopied(false);
                                    setNote('');
                                    await loadQueue();
                                  })
                                }
                              >
                                <L en={'Verify identity'} />
                              </Button>
                            )}
                            {r.state === 'identity_verified' && (
                              <span className="ws-hint">Waiting for them to enter the code.</span>
                            )}
                            {r.state === 'confirmed' && (
                              <Button
                                disabled={a.busy}
                                onClick={() =>
                                  void guarded(async () => {
                                    await v2('team/onboarding/approve', { id: r.id });
                                    await reload();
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
                                    const reason = await askReason({
                                      title: 'Deactivate this person',
                                      message:
                                        'Their access stops on the next request. The reason is recorded.',
                                      label: 'Reason for deactivating (recorded)',
                                      confirmLabel: 'Deactivate',
                                      tone: 'danger',
                                    });
                                    if (!reason) return;
                                    await withEmergency((emergency) =>
                                      v2('team/deactivate', { member: r.membershipId, reason, emergency }),
                                    );
                                    await reload();
                                  }, 'Deactivated. Their access stops on the next request.')
                                }
                              >
                                <L en={'Deactivate'} />
                              </Button>
                            )}
                            {mfaRequired && r.state !== 'invited' && r.state !== 'identity_verified' && (
                              <Button
                                variant="secondary"
                                disabled={a.busy}
                                onClick={() =>
                                  void guarded(async () => {
                                    const reason = await askReason({
                                      title: 'Reset authenticator',
                                      message: 'Give the reason for the reset. It is recorded.',
                                      label: 'Reason (lost device, suspected misuse)',
                                      confirmLabel: 'Continue',
                                    });
                                    if (!reason) return;
                                    if (
                                      !(await ask({
                                        title: 'Reset authenticator',
                                        message:
                                          'This removes their authenticator and sessions and restarts verification. Continue?',
                                        confirmLabel: 'Reset',
                                        tone: 'danger',
                                      }))
                                    )
                                      return;
                                    await withEmergency((emergency) =>
                                      v2('team/reonboard', { member: r.membershipId, reason, emergency }),
                                    );
                                    await reload();
                                  }, 'Authenticator reset. Verification must be completed again.')
                                }
                              >
                                <L en={'Reset authenticator'} />
                              </Button>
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
          <Pager {...pagedQueue.pager} />
        </section>
      )}

      {tab === 'invite' && (
        <section
          className="ws-panel"
          role="tabpanel"
          id="team-panel-invite"
          aria-labelledby="team-tab-invite"
        >
          <div className="ws-card-head">
            <div>
              <h2>
                <L en={'Invite a staff member'} />
              </h2>
              <p>They receive an email to set a password. Access starts only after approval.</p>
            </div>
          </div>
          <form
            className="ws-panel-body"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run(async () => {
                await v2('team/invite', { name, email, role });
                await reload(); // the onboarding queue must show the new invitation
                setName('');
                setEmail('');
                setTab('onboarding');
              }, 'Invitation requested.');
            }}
          >
            <Notice>
              <L
                en={
                  'Invitations are for non-clinical staff. Doctor registration and profile verification remain administrator-provisioned.'
                }
              />
            </Notice>
            <div className="ws-invite">
              <Field label="Full name">
                <input required value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Work email">
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Initial role">
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  {inviteRoles.map((r) => (
                    <option key={r} value={r}>
                      {human(r)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div>
              <Button type="submit" icon="mail" disabled={a.busy}>
                <L en="Send invitation" />
              </Button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
