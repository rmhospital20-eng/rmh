'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Badge, Notice, L } from '@hms/ui';
import { policyDrafts, type PolicyDocument, type PolicyKind } from '@hms/types';
import { v2 } from './v2-client';
import { api, when, human } from './client';
import { Panel, useAction } from './shared';
import { Pager, usePaged } from './pager';
import { websiteUrl } from '../../lib/config';

type PolicyRow = {
  id: string;
  kind: PolicyKind;
  version: string;
  document: PolicyDocument;
  status: string;
  effective_from: string | null;
  approval_reference: string | null;
  updated_at: string;
};
export function PolicyManagement({ permissions = [] }: { permissions?: string[] }) {
  const [rows, setRows] = useState<PolicyRow[]>([]),
    [kind, setKind] = useState<PolicyKind>('privacy'),
    [doc, setDoc] = useState<PolicyDocument>(policyDrafts.privacy),
    [selected, setSelected] = useState<string | null>(null),
    [reference, setReference] = useState(''),
    [effective, setEffective] = useState(''),
    [attest, setAttest] = useState(false),
    [preview, setPreview] = useState(false);
  const a = useAction(),
    has = (p: string) => permissions.includes(p),
    refresh = async () => setRows(await v2<PolicyRow[]>('product/policies'));
  useEffect(() => {
    void a.run(refresh);
  }, []);
  function load(row: PolicyRow) {
    setSelected(row.id);
    setKind(row.kind);
    setDoc(row.document);
    setReference(row.approval_reference || '');
    setEffective(row.effective_from?.slice(0, 10) || '');
    setPreview(true);
    setAttest(false);
  }
  const current = rows.find((r) => r.id === selected),
    editable = has('cms.manage') && (!current || current.status === 'draft');
  const transition = (action: string) =>
    void a.run(async () => {
      await v2('product/policy/transition', {
        id: selected,
        expected: current?.updated_at,
        action,
        ...(action === 'approve'
          ? { reference, effective: new Date(effective + 'T00:00:00+05:30').toISOString() }
          : {}),
      });
      await refresh();
    }, 'Policy workflow updated.');
  return (
    <div className="stack">
      {a.feedback}
      <Notice>
        <L
          en={
            'Complete English and Hindi drafts are provided for review. Approval requires an actual hospital/legal review reference. An independent reviewer and publisher are required. Published versions are immutable.'
          }
        />
      </Notice>
      <Panel title="Policy versions">
        <div className="form-row">
          <Field label="Policy">
            <select
              value={kind}
              onChange={(e) => {
                const k = e.target.value as PolicyKind;
                setKind(k);
                setDoc(policyDrafts[k]);
                setSelected(null);
              }}
            >
              {(['privacy', 'terms', 'refund'] as const).map((k) => (
                <option key={k} value={k}>
                  {policyDrafts[k].title}
                </option>
              ))}
            </select>
          </Field>
          {has('cms.manage') && (
            <Button
              variant="secondary"
              onClick={() => {
                setDoc({ ...policyDrafts[kind], version: '3B-1' });
                setSelected(null);
                setPreview(false);
              }}
            >
              <L en={'New draft from complete RM policy'} />
            </Button>
          )}
        </div>
        <div className="ops-items">
          {rows
            .filter((r) => r.kind === kind)
            .map((r) => (
              <div className="ops-item" key={r.id}>
                <strong>
                  {r.document.title} · {r.version}
                </strong>{' '}
                <Badge>{human(r.status)}</Badge>
                <p>{r.effective_from ? when(r.effective_from) : 'Effective date awaits approval'}</p>
                <Button variant="secondary" onClick={() => load(r)}>
                  <L en={'Open version'} />
                </Button>
                {r.status === 'published' && (
                  <Button
                    variant="secondary"
                    href={`${websiteUrl}/policies/${r.kind}?version=${encodeURIComponent(r.version)}`}
                  >
                    <L en={'Published policy'} />
                  </Button>
                )}
              </div>
            ))}
        </div>
      </Panel>
      <Panel
        title={current?.status === 'published' ? 'Published policy history' : 'Policy editor and preview'}
      >
        <div className="form-row">
          <Field label="Version">
            <input
              disabled={!editable}
              value={doc.version}
              maxLength={50}
              onChange={(e) => setDoc({ ...doc, version: e.target.value })}
            />
          </Field>
          <Field label="English title">
            <input
              disabled={!editable}
              value={doc.title}
              onChange={(e) => setDoc({ ...doc, title: e.target.value })}
            />
          </Field>
          <Field label="Hindi title">
            <input
              lang="hi"
              disabled={!editable}
              value={doc.titleHi}
              onChange={(e) => setDoc({ ...doc, titleHi: e.target.value })}
            />
          </Field>
        </div>
        <Button variant="secondary" onClick={() => setPreview(!preview)}>
          {preview ? 'Edit text' : 'Read preview'}
        </Button>
        {doc.sections.map((s, i) => (
          <details key={s.id} open={preview}>
            <summary>
              {i + 1}. {s.title} / {s.titleHi}
            </summary>
            {preview ? (
              <div className="policy-bilingual-preview">
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </div>
                <div lang="hi">
                  <h3>{s.titleHi}</h3>
                  <p>{s.textHi}</p>
                </div>
              </div>
            ) : (
              <div className="form-row">
                {(['title', 'titleHi', 'text', 'textHi'] as const).map((key) => (
                  <Field
                    key={key}
                    label={
                      key === 'title'
                        ? 'English heading'
                        : key === 'titleHi'
                          ? 'Hindi heading'
                          : key === 'text'
                            ? 'English content'
                            : 'Hindi content'
                    }
                  >
                    <textarea
                      disabled={!editable}
                      rows={key.startsWith('text') ? 6 : 2}
                      value={s[key]}
                      onChange={(e) =>
                        setDoc({
                          ...doc,
                          sections: doc.sections.map((x, n) =>
                            n === i ? { ...x, [key]: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
            )}
          </details>
        ))}
        <div className="live-actions">
          {editable && (
            <Button
              disabled={a.busy}
              onClick={() =>
                void a.run(async () => {
                  const id = await v2<string>('product/policy/save', {
                    id: selected,
                    expected: current?.updated_at,
                    document: doc,
                  });
                  setSelected(id);
                  await refresh();
                }, 'Draft saved; publication still requires approval.')
              }
            >
              <L en={'Save draft'} />
            </Button>
          )}
          {current?.status === 'draft' && has('cms.manage') && (
            <Button disabled={a.busy} onClick={() => transition('submit')}>
              <L en={'Submit for review'} />
            </Button>
          )}
          {current?.status === 'review' && has('cms.review') && (
            <Button disabled={a.busy} variant="secondary" onClick={() => transition('return')}>
              <L en={'Return to author'} />
            </Button>
          )}
          {current?.status === 'approved' && has('cms.publish') && (
            <Button disabled={a.busy} onClick={() => transition('publish')}>
              <L en={'Publish approved version'} />
            </Button>
          )}
          {current && has('cms.manage') && (
            <Button
              variant="secondary"
              onClick={() => {
                setDoc({ ...doc, version: doc.version + '-next', status: 'draft' });
                setSelected(null);
                setPreview(false);
              }}
            >
              <L en={'Copy to new version'} />
            </Button>
          )}
        </div>
        {current?.status === 'review' && has('cms.review') && (
          <div className="stack">
            <Field label="Legal and hospital approval reference">
              <input value={reference} maxLength={300} onChange={(e) => setReference(e.target.value)} />
            </Field>
            <Field label="Effective date (hospital time)">
              <input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} />
            </Field>
            <label className="check-field">
              <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />I am
              recording a completed authorised legal and hospital review of both languages.
            </label>
            <Button
              disabled={a.busy || !attest || reference.trim().length < 5 || !effective}
              onClick={() => transition('approve')}
            >
              <L en={'Record approval'} />
            </Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
type Settings = {
  draft?: Record<string, string>;
  published?: Record<string, string>;
  status?: string;
  updated_at?: string;
};
const settingLabels: Record<string, string> = {
  shortName: 'Short hospital name',
  hindiName: 'Hindi hospital name',
  appointmentPhone: 'Appointment phone (optional)',
  landmark: 'Landmark',
  city: 'City',
  district: 'District',
  state: 'State',
  pinCode: 'PIN code',
  country: 'Country',
  mapQuery: 'Approved Maps address query (no arbitrary URL or guessed coordinates)',
  facebookUrl: 'Official Facebook URL (optional)',
  youtubeUrl: 'Official YouTube URL (optional)',
  instagramUrl: 'Official Instagram URL (optional)',
  name: 'Hospital display name',
  legalOperator: 'Verified legal operator',
  address: 'Hospital postal address',
  phone: 'Reception phone',
  email: 'Reception email',
  hours: 'Opening hours',
  whatsapp: 'WhatsApp number (optional)',
  description: 'Public introduction',
  privacyEmail: 'Privacy contact email',
  grievanceContact: 'Grievance contact and process',
  processorSummary: 'Approved providers, storage and processing arrangements',
  retentionSummary: 'Approved retention information',
  arrivalInstructions: 'Arrival instructions',
  searchVerification: 'Search Console verification token (optional)',
};
export function HospitalPublicSettings({ permissions = [] }: { permissions?: string[] }) {
  const [s, setS] = useState<Settings>({}),
    [draft, setDraft] = useState<Record<string, string>>({});
  const a = useAction(),
    has = (p: string) => permissions.includes(p);
  const refresh = async () => {
    const x = await v2<Settings>('product/settings');
    setS(x);
    setDraft(x.draft || {});
  };
  useEffect(() => {
    void a.run(refresh);
  }, []);
  const action = (action: string) =>
    void a.run(async () => {
      await v2('product/settings', {
        action,
        expected: s.updated_at,
        ...(action === 'save' ? { data: draft } : {}),
      });
      await refresh();
    }, 'Public settings workflow updated.');
  return (
    <Panel title="Hospital information and launch requirements">
      {a.feedback}
      <Notice>
        <L
          en={
            'Only the approved published copy appears on the website. Changes need an independent reviewer and publisher. Complete all required identity, contact, processing and retention information before policy publication.'
          }
        />
      </Notice>
      <Badge>{human(s.status || 'draft')}</Badge>
      <div className="form-grid">
        {Object.entries(settingLabels).map(([key, label]) => (
          <Field key={key} label={label}>
            <textarea
              rows={key === 'processorSummary' || key === 'retentionSummary' ? 4 : 2}
              disabled={!has('settings.manage')}
              maxLength={1500}
              value={draft[key] || ''}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <div className="live-actions">
        {has('settings.manage') && (
          <Button disabled={a.busy} onClick={() => action('save')}>
            <L en={'Save draft'} />
          </Button>
        )}
        {s.status === 'draft' && has('settings.manage') && (
          <Button disabled={a.busy} onClick={() => action('submit')}>
            <L en={'Submit for review'} />
          </Button>
        )}
        {s.status === 'review' && has('cms.review') && (
          <Button disabled={a.busy} onClick={() => action('approve')}>
            <L en={'Approve verified information'} />
          </Button>
        )}
        {s.status === 'approved' && has('cms.publish') && (
          <Button disabled={a.busy} onClick={() => action('publish')}>
            <L en={'Publish hospital information'} />
          </Button>
        )}
      </div>
    </Panel>
  );
}
type DoctorRow = {
  id: string;
  membership_id: string;
  department_id: string | null;
  display_name: string;
  public_slug: string;
  specialty: string;
  fee_paise: number;
  bio: string | null;
  registration_number: string | null;
  qualifications: string | null;
  languages: string | null;
  clinical_interests: string | null;
  experience: string | null;
  published: boolean;
  active: boolean;
  profile_verified: boolean;
};
type Directory = {
  doctors: DoctorRow[];
  departments: { id: string; name: string }[];
  memberships: { id: string; name: string }[];
};
const blankDoctor = {
  membershipId: '',
  departmentId: '',
  name: '',
  slug: '',
  specialty: '',
  feePaise: 0,
  bio: '',
  registration: '',
  qualifications: '',
  languages: '',
  interests: '',
  experience: '',
  verified: false,
  published: false,
  active: true,
};
export function DoctorManagement() {
  const [data, setData] = useState<Directory>({ doctors: [], departments: [], memberships: [] }),
    [draft, setDraft] = useState(blankDoctor),
    [id, setId] = useState<string | null>(null),
    [preview, setPreview] = useState(false),
    [q, setQ] = useState('');
  const a = useAction(),
    refresh = async () => setData(await v2<Directory>('product/doctors'));
  const matches = data.doctors.filter((d) =>
    (d.display_name + ' ' + d.specialty).toLowerCase().includes(q.toLowerCase()),
  );
  const pagedDoctors = usePaged(matches, q);
  useEffect(() => {
    void a.run(refresh);
  }, []);
  return (
    <div className="stack">
      {a.feedback}
      <Panel title="Doctor directory management">
        <Notice>
          <L
            en={
              'Profiles link to an existing doctor identity. Creating or editing a profile does not activate staff access. Publishing requires independent onboarding and verified professional information. Deactivation keeps clinical history.'
            }
          />
        </Notice>
        <Field label="Find a doctor">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <div className="ops-items">
          {pagedDoctors.rows.map((d) => (
            <div className="ops-item" key={d.id}>
              <strong>{d.display_name}</strong> · {d.specialty}{' '}
              <Badge>{d.active ? (d.published ? 'Published' : 'Unpublished') : 'Inactive'}</Badge>
              <div className="live-actions">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setId(d.id);
                    setDraft({
                      membershipId: d.membership_id,
                      departmentId: d.department_id || '',
                      name: d.display_name,
                      slug: d.public_slug,
                      specialty: d.specialty,
                      feePaise: Number(d.fee_paise),
                      bio: d.bio || '',
                      registration: d.registration_number || '',
                      qualifications: d.qualifications || '',
                      languages: d.languages || '',
                      interests: d.clinical_interests || '',
                      experience: d.experience || '',
                      verified: d.profile_verified,
                      published: d.published,
                      active: d.active,
                    });
                    setPreview(false);
                  }}
                >
                  <L en={'Edit profile'} />
                </Button>
                {d.published && (
                  <Button href={`${websiteUrl}/doctors/${d.public_slug}`} variant="secondary">
                    <L en={'Public profile'} />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
        <Pager {...pagedDoctors.pager} />
        <Button
          variant="secondary"
          onClick={() => {
            setId(null);
            setDraft(blankDoctor);
          }}
        >
          <L en={'Add doctor profile'} />
        </Button>
      </Panel>
      <Panel title={id ? 'Edit doctor profile' : 'New doctor profile'}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('product/doctor/save', { id, data: draft });
              await refresh();
            }, 'Doctor profile saved.');
          }}
        >
          <div className="form-grid">
            <Field label="Existing doctor identity">
              <select
                required
                disabled={!!id}
                value={draft.membershipId}
                onChange={(e) => setDraft({ ...draft, membershipId: e.target.value })}
              >
                <option value="">
                  <L en={'Select independently provisioned doctor'} />
                </option>
                {data.memberships.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Department">
              <select
                value={draft.departmentId}
                onChange={(e) => setDraft({ ...draft, departmentId: e.target.value })}
              >
                <option value="">
                  <L en={'Not assigned'} />
                </option>
                {data.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
            {(
              [
                'name',
                'slug',
                'specialty',
                'registration',
                'qualifications',
                'languages',
                'experience',
              ] as const
            ).map((key) => (
              <Field key={key} label={human(key)}>
                <input
                  required={['name', 'slug', 'specialty'].includes(key)}
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
              </Field>
            ))}
            <Field label="Consultation fee (INR)">
              <input
                type="number"
                min="0"
                max="100000"
                step="0.01"
                value={draft.feePaise / 100}
                onChange={(e) => setDraft({ ...draft, feePaise: Math.round(Number(e.target.value) * 100) })}
              />
            </Field>
            {(['bio', 'interests'] as const).map((key) => (
              <Field key={key} label={human(key)}>
                <textarea
                  rows={4}
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
          {(['verified', 'published', 'active'] as const).map((key) => (
            <label className="check-field" key={key}>
              <input
                type="checkbox"
                checked={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
              />
              {key === 'verified' ? 'Professional information verified by the hospital' : human(key)}
            </label>
          ))}
          <div className="live-actions">
            <Button disabled={a.busy} type="submit">
              <L en={'Save profile'} />
            </Button>
            <Button variant="secondary" onClick={() => setPreview(!preview)}>
              <L en={'Preview changes'} />
            </Button>
            <Button href="/admin/schedule" variant="secondary">
              <L en={'Working hours and capacity'} />
            </Button>
            <Button href="/admin/leave" variant="secondary">
              <L en={'Leave and holidays'} />
            </Button>
          </div>
        </form>
        {preview && (
          <article className="surface ops-panel">
            <p className="eyebrow">
              <L en={'Unpublished preview'} />
            </p>
            <h2>{draft.name}</h2>
            <p>
              {draft.specialty} · {draft.qualifications}
            </p>
            <p>{draft.bio}</p>
            <p>{draft.interests}</p>
            <p>{draft.languages}</p>
          </article>
        )}
      </Panel>
    </div>
  );
}
export function DisplayCredentials() {
  const [rows, setRows] = useState<
      { id: string; label: string; expiresAt: string; revokedAt: string | null }[]
    >([]),
    [label, setLabel] = useState('Waiting room'),
    [secret, setSecret] = useState('');
  const a = useAction(),
    refresh = async () => setRows(await v2<typeof rows>('product/displays'));
  const paged = usePaged(rows);
  useEffect(() => {
    void a.run(refresh);
  }, []);
  return (
    <Panel title="Waiting-room display access">
      {a.feedback}
      <p>
        <L
          en="Issue a separate display credential. It shows token numbers, doctor or room and queue state only. It expires after 30 days and can be revoked immediately."
          hi="अलग डिस्प्ले अनुमति बनाएँ। इसमें केवल टोकन, चिकित्सक या कमरा और कतार की स्थिति दिखती है। यह 30 दिन बाद समाप्त होती है और तुरंत वापस ली जा सकती है।"
        />
      </p>
      <Field label="Display label">
        <input maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Button
        disabled={a.busy || label.length < 2}
        onClick={() =>
          void a.run(async () => {
            const x = await v2<{ secret: string }>('product/display/create', { label });
            setSecret(x.secret);
            await refresh();
          })
        }
      >
        <L en={'Issue display credential'} />
      </Button>
      {secret && (
        <div className="surface ops-panel">
          <p>
            <L en={'Shown once. Enter this credential on the display device. It is not a staff password.'} />
          </p>
          <code className="break-ref">{secret}</code>
          <Button variant="secondary" onClick={() => setSecret('')}>
            <L en={'Hide credential'} />
          </Button>
        </div>
      )}
      <Button href="/display" variant="secondary">
        <L en={'Open display pairing'} />
      </Button>
      {paged.rows.map((r) => (
        <div className="ops-item" key={r.id}>
          <strong>{r.label}</strong> · {r.revokedAt ? 'Revoked' : `Expires ${when(r.expiresAt)}`}
          {!r.revokedAt && (
            <Button
              disabled={a.busy}
              variant="danger"
              onClick={() =>
                void a.run(async () => {
                  await v2('product/display/revoke', { id: r.id });
                  await refresh();
                })
              }
            >
              <L en={'Revoke access'} />
            </Button>
          )}
        </div>
      ))}
      <Pager {...paged.pager} />
    </Panel>
  );
}
export function IntegrationStatus() {
  const [data, setData] = useState<Record<string, string>>({});
  const a = useAction();
  useEffect(() => {
    void a.run(async () => setData(await v2('product/integrations')));
  }, []);
  return (
    <Panel title="Integration readiness">
      {a.feedback}
      <Notice>
        <L
          en={
            'External delivery, payments and hosted infrastructure require a separate approved setup. No secrets are shown here.'
          }
        />
      </Notice>
      <dl className="live-dl">
        {Object.entries(data).map(([k, v]) => (
          <div key={k}>
            <dt>{human(k)}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
export function RecordsCustodian() {
  const [rows, setRows] = useState<
      { id: string; mrn: string | null; doctor: string; state: string; accessExpiresAt: string | null }[]
    >([]),
    [id, setId] = useState(''),
    [reason, setReason] = useState(''),
    [scope, setScope] = useState('continuing_care'),
    [days, setDays] = useState(7),
    [hours, setHours] = useState(24),
    [confirm, setConfirm] = useState(false);
  const a = useAction(),
    refresh = async () => setRows(await v2<typeof rows>('product/custodian'));
  useEffect(() => {
    void a.run(refresh);
  }, []);
  const action = (action: string) =>
    void a.run(async () => {
      await v2('product/custodian', { id, reason, action, scope, days, hours });
      setConfirm(false);
      await refresh();
    }, 'Scoped care authorisation updated.');
  return (
    <Panel title="Records custodian authorisations">
      {a.feedback}
      <Notice>
        <L
          en={
            "This workspace manages scoped care grants only. It does not open a patient's clinical chart. No role is assigned automatically."
          }
        />
      </Notice>
      <div className="live-actions">
        <Button href="/doctor/privacy" variant="secondary">
          <L en={'Privacy requests'} />
        </Button>
      </div>
      <Field label="Care relationship">
        <select
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setConfirm(false);
          }}
        >
          <option value="">
            <L en={'Select authorised relationship'} />
          </option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.mrn || r.id} · {r.doctor} · {r.state}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Reason for authorisation or revocation">
        <textarea minLength={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="form-row">
        <Field label="Renewal scope">
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="continuing_care">
              <L en={'Continuing care'} />
            </option>
            <option value="correction">
              <L en={'Correction authorisation'} />
            </option>
          </select>
        </Field>
        <Field label="Renewal days (subject to hospital policy)">
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        </Field>
        <Field label="Pre-visit hours">
          <input
            type="number"
            min={1}
            max={72}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          />
        </Field>
      </div>
      <label className="check-field">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I have
        verified the need, scope and duration of this authorisation.
      </label>
      <div className="live-actions">
        <Button
          disabled={a.busy || !id || !confirm || reason.trim().length < 3}
          onClick={() => action('previsit')}
        >
          <L en={'Approve pre-visit access'} />
        </Button>
        <Button
          disabled={a.busy || !id || !confirm || reason.trim().length < 3}
          onClick={() => action('renew')}
        >
          <L en={'Approve scoped renewal'} />
        </Button>
        <Button
          disabled={a.busy || !id || !confirm || reason.trim().length < 3}
          variant="danger"
          onClick={() => action('revoke')}
        >
          <L en={'Revoke relationship'} />
        </Button>
      </div>
    </Panel>
  );
}
export function ContentMetadata() {
  const [rows, setRows] = useState<
      ({ id: string; title: string; status: string } & Record<string, unknown>)[]
    >([]),
    [id, setId] = useState(''),
    [meta, setMeta] = useState({
      titleHi: '',
      summaryHi: '',
      bodyHi: '',
      category: '',
      author: '',
      reviewer: '',
      lastReviewed: '',
      mediaSlot: '',
      mediaPath: '',
      mediaAlt: '',
      mediaSource: '',
      mediaLicence: '',
    });
  const a = useAction();
  useEffect(() => {
    void a.run(async () => setRows(await api<typeof rows>('staff/content')));
  }, []);
  return (
    <Panel title="Bilingual content and clinical review details">
      {a.feedback}
      <p>
        <L
          en={
            'Choose a draft, enter its Hindi content and editorial details, then use the existing independent review and publication workflow above. Articles remain hidden publicly until author, reviewer and review date are present.'
          }
        />
      </p>
      <Field label="Draft content">
        <select
          value={id}
          onChange={(e) => {
            const key = e.target.value;
            setId(key);
            const row = rows.find((r) => r.id === key);
            setMeta(
              Object.fromEntries(Object.keys(meta).map((k) => [k, String(row?.[k] || '')])) as typeof meta,
            );
          }}
        >
          <option value="">
            <L en={'Select draft'} />
          </option>
          {rows
            .filter((r) => r.status === 'draft')
            .map((r) => (
              <option value={r.id} key={r.id}>
                {r.title}
              </option>
            ))}
        </select>
      </Field>
      <div className="form-grid">
        {Object.keys(meta).map((k) => (
          <Field
            key={k}
            label={
              (
                {
                  titleHi: 'Hindi title',
                  summaryHi: 'Hindi summary',
                  bodyHi: 'Hindi content',
                  category: 'Category or department reference',
                  author: 'Article author',
                  reviewer: 'Clinical reviewer',
                  lastReviewed: 'Last reviewed date',
                  mediaSlot: 'Approved image placement',
                  mediaPath: 'Approved image path',
                  mediaAlt: 'Image description',
                  mediaSource: 'Asset source',
                  mediaLicence: 'Licence or permission reference',
                } as Record<string, string>
              )[k]
            }
          >
            {k === 'lastReviewed' ? (
              <input
                type="date"
                value={meta.lastReviewed}
                onChange={(e) => setMeta({ ...meta, lastReviewed: e.target.value })}
              />
            ) : (
              <textarea
                rows={k === 'bodyHi' ? 8 : 2}
                value={meta[k as keyof typeof meta]}
                onChange={(e) => setMeta({ ...meta, [k]: e.target.value })}
              />
            )}
          </Field>
        ))}
      </div>
      <Button
        disabled={a.busy || !id}
        onClick={() =>
          void a.run(async () => {
            await v2('product/content/meta', { id, data: meta });
          }, 'Draft metadata saved.')
        }
      >
        <L en={'Save draft metadata'} />
      </Button>
    </Panel>
  );
}
