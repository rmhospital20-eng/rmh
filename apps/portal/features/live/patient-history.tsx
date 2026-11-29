'use client';
import { useState, useEffect, useRef } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { v3, type CancellationPolicy } from './v3-client';
import { v2 } from './v2-client';
import { message, when, human } from './client';
import { PolicyExplanation } from './manage-booking';
const sampleMrn = 'PT-000127';
type RxItem = {
  medicine: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string | null;
};
type Rx = {
  id: string;
  version: number;
  doctor: string;
  registration: string;
  issuedAt: string;
  followUp: string | null;
  items: RxItem[];
};
type Paper = { id: string; name: string; verifiedAt: string | null; uploadedAt: string; canVerify: boolean };
type Visit = {
  id: string;
  reference: string;
  status: string;
  starts_at: string;
  doctor: string;
  encounter_status: string | null;
  note: string;
  vitals: Record<string, number>[];
  diagnoses: string[];
  prescriptions: Rx[];
  paper: Paper[];
};
type Timeline = {
  name: string;
  mrn: string;
  offset: number;
  history: { kind: string; detail: string; recorded_at: string }[];
  visits: Visit[];
};
type Register = {
  patient: string;
  mrn: string;
  visits: { id: string; reference: string; status: string; doctor: string; starts_at: string }[];
  prescriptions: {
    id: string;
    reference: string;
    appointment_id: string;
    signed_at: string;
    doctor: string;
    version: number;
    handed_over_at: string | null;
    method: string | null;
  }[];
  paper: { document_id: string; reference: string; uploaded_at: string; verified_at: string | null }[];
};
const demoDate = '2026-11-24T05:30:00Z';
const sample: Timeline = {
  name: 'Sample Patient',
  mrn: sampleMrn,
  offset: 0,
  history: [
    { kind: 'allergy', detail: 'Fictional allergy record — not for clinical use', recorded_at: demoDate },
  ],
  visits: [
    {
      id: 'visit-2',
      reference: 'BK-00012A7',
      status: 'completed',
      starts_at: demoDate,
      doctor: 'Dr. Ananya Sharma',
      encounter_status: 'signed',
      note: 'Fictional follow-up note for UI review.',
      vitals: [{ pulse: 76, systolic: 120, diastolic: 80 }],
      diagnoses: ['Demo observation'],
      prescriptions: [
        {
          id: 'DEMO-RX-002',
          version: 1,
          doctor: 'Dr. Ananya Sharma',
          registration: 'DEMO',
          issuedAt: demoDate,
          followUp: '2026-12-01',
          items: [
            {
              medicine: 'Example medicine — demo only',
              dose: 'Sample',
              frequency: 'Sample',
              duration: 'Sample',
              instructions: 'Not medical advice',
            },
          ],
        },
      ],
      paper: [
        {
          id: 'paper-1',
          name: 'Sample paper prescription.pdf',
          verifiedAt: null,
          uploadedAt: demoDate,
          canVerify: true,
        },
      ],
    },
    {
      id: 'visit-1',
      reference: 'BK-00000K2',
      status: 'completed',
      starts_at: '2026-10-15T06:00:00Z',
      doctor: 'Dr. Ananya Sharma',
      encounter_status: 'signed',
      note: 'Earlier fictional visit.',
      vitals: [],
      diagnoses: [],
      prescriptions: [],
      paper: [],
    },
  ],
};
const sampleRegister: Register = {
  patient: sample.name,
  mrn: sample.mrn,
  visits: sample.visits.map((v) => ({
    id: v.id,
    reference: v.reference,
    status: v.status,
    doctor: v.doctor,
    starts_at: v.starts_at,
  })),
  prescriptions: [
    {
      id: 'DEMO-RX-002',
      reference: 'BK-00012A7',
      appointment_id: 'visit-2',
      signed_at: demoDate,
      doctor: 'Dr. Ananya Sharma',
      version: 1,
      handed_over_at: null,
      method: null,
    },
  ],
  paper: [{ document_id: 'paper-1', reference: 'BK-00012A7', uploaded_at: demoDate, verified_at: null }],
};
function useWork() {
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [ok, setOk] = useState('');
  const lock = useRef(false);
  async function run(task: () => Promise<void>, success = '') {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setErr('');
    setOk('');
    try {
      await task();
      setOk(success);
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return {
    busy,
    run,
    feedback: (
      <>
        {err && (
          <p role="alert" className="form-error">
            {err}
          </p>
        )}
        {ok && <Notice tone="success">{ok}</Notice>}
      </>
    ),
  };
}
function SearchBox({
  value,
  onChange,
  onSearch,
  busy,
}: {
  value: string;
  onChange: (s: string) => void;
  onSearch: () => void;
  busy: boolean;
}) {
  return (
    <form
      className="mrn-search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch();
      }}
    >
      <Field label="Patient number" hint="Example: PT-000127 (existing MRN numbers also work)">
        <input
          value={value}
          required
          maxLength={40}
          placeholder="PT-000127"
          autoComplete="off"
          disabled={busy}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <Button type="submit" icon="search" disabled={busy || value.trim().length < 3}>
        <L en={'Search'} />
      </Button>
    </form>
  );
}
export function PatientTimeline({ demo = false }: { demo?: boolean }) {
  const [mrn, setMrn] = useState(demo ? sampleMrn : ''),
    [data, setData] = useState<Timeline | null>(null),
    [searched, setSearched] = useState(false),
    [offset, setOffset] = useState(0);
  const w = useWork();
  async function search(next = 0) {
    await w.run(async () => {
      const result = demo
        ? mrn.trim().toUpperCase() === sampleMrn && next === 0
          ? sample
          : null
        : await v3<Timeline | null>('timeline', { mrn, offset: next });
      setData(result);
      setOffset(next);
      setSearched(true);
    });
  }
  function verify(p: Paper) {
    void w.run(async () => {
      if (!demo) await v3('prescription/verify', { id: p.id });
      setData((old) =>
        old
          ? {
              ...old,
              visits: old.visits.map((v) => ({
                ...v,
                paper: v.paper.map((x) =>
                  x.id === p.id ? { ...x, verifiedAt: new Date().toISOString() } : x,
                ),
              })),
            }
          : old,
      );
    }, 'Paper copy marked verified.');
  }
  return (
    <section className="surface ops-panel stack">
      <div>
        <span className="eyebrow">
          <L en="Clinical records" />
        </span>
        <h2>
          <L en="Patient history search" />
        </h2>
        <p>
          <L en="Find a patient's longitudinal record by permanent patient number. Access is limited to assigned care within this branch." />
        </p>
      </div>
      <Notice>
        <L en="Clinical text, medication names and instructions remain in the original recorded language." />
      </Notice>
      <SearchBox
        value={mrn}
        onChange={(s) => {
          setMrn(s);
          setData(null);
          setSearched(false);
        }}
        busy={w.busy}
        onSearch={() => void search()}
      />
      {w.feedback}
      {searched && !data && (
        <Notice tone="warning">
          <L en="No authorized patient record found." />
        </Notice>
      )}
      {data && (
        <>
          <div className="history-card live-card-head">
            <div>
              <h2>{data.name}</h2>
              <p>
                <L en="Patient number" /> · {data.mrn}
              </p>
            </div>
            <Badge tone="teal">
              <L en="Care access verified" />
            </Badge>
          </div>
          <div className="history-card stack">
            <h3>
              <L en="Allergies & medical history" />
            </h3>
            {!data.history.length && (
              <p>
                <L en="No entries recorded" />
              </p>
            )}
            {data.history.map((h, i) => (
              <div className="ops-item" key={i}>
                <Badge>{human(h.kind)}</Badge>
                <p>{h.detail}</p>
                <small>{when(h.recorded_at)}</small>
              </div>
            ))}
          </div>
          <h3>
            <L en="Visit timeline" />
          </h3>
          {!data.visits.length && (
            <Notice>
              <L en="No visits in this page" />
            </Notice>
          )}
          {data.visits.map((v) => (
            <article className="history-card stack" key={v.id}>
              <div className="live-card-head">
                <div>
                  <h3>{v.reference}</h3>
                  <p>
                    {when(v.starts_at)} · {v.doctor}
                  </p>
                </div>
                <Badge tone={v.status === 'completed' ? 'green' : 'neutral'}>{human(v.status)}</Badge>
              </div>
              {v.note && (
                <details>
                  <summary>
                    <L en="Consultation notes" />
                  </summary>
                  <p className="note">{v.note}</p>
                </details>
              )}
              {v.diagnoses.length > 0 && (
                <details>
                  <summary>
                    <L en="Recorded diagnoses" />
                  </summary>
                  {v.diagnoses.map((d, i) => (
                    <p key={i}>{d}</p>
                  ))}
                </details>
              )}
              {v.vitals.length > 0 && (
                <details>
                  <summary>
                    <L en="Vitals" />
                  </summary>
                  {v.vitals.map((x, i) => (
                    <dl className="live-dl" key={i}>
                      {Object.entries(x).map(([k, val]) => (
                        <div className="history-row" key={k}>
                          <dt>{k}</dt>
                          <dd>{val}</dd>
                        </div>
                      ))}
                    </dl>
                  ))}
                </details>
              )}
              {v.prescriptions.map((r) => (
                <details key={r.id} open={v.id === data.visits[0]?.id}>
                  <summary>
                    <L en="Doctor-issued prescription" /> · {r.version}
                  </summary>
                  <p className="text-sm">
                    {r.doctor} · {r.registration} · {when(r.issuedAt)}
                  </p>
                  <div className="rx-table">
                    {r.items.map((x, i) => (
                      <div className="rx-item" key={i}>
                        <strong>{x.medicine}</strong>
                        <p>
                          {x.dose} · {x.frequency} · {x.duration}
                        </p>
                        {x.instructions && <p>{x.instructions}</p>}
                      </div>
                    ))}
                  </div>
                  {r.followUp && (
                    <p>
                      <L en="Follow-up" />: {r.followUp}
                    </p>
                  )}
                </details>
              ))}
              {v.paper.map((p) => (
                <div className="ops-item stack" key={p.id}>
                  <div className="live-card-head">
                    <div>
                      <strong>
                        <L en="Paper prescription" />
                      </strong>
                      <p>{p.name}</p>
                    </div>
                    <Badge tone={p.verifiedAt ? 'green' : 'amber'}>
                      <L
                        en={p.verifiedAt ? 'Verified' : 'Awaiting clinician review'}
                        hi={p.verifiedAt ? 'सत्यापित' : 'डॉक्टर की समीक्षा बाकी'}
                      />
                    </Badge>
                  </div>
                  <div className="live-actions">
                    <Button
                      variant="secondary"
                      disabled={w.busy}
                      onClick={() =>
                        void w.run(async () => {
                          if (demo) throw new Error('Preview only — no real file.');
                          const r = await v2<{ url: string }>(
                            'documents/download?id=' + encodeURIComponent(p.id),
                          );
                          window.location.assign(r.url);
                        })
                      }
                    >
                      <L en="View private copy" />
                    </Button>
                    {p.canVerify && !p.verifiedAt && (
                      <Button
                        disabled={w.busy}
                        onClick={() => {
                          if (confirm('Confirm only after checking the original prescription.')) verify(p);
                        }}
                      >
                        <L en="Verify copy" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </article>
          ))}
          <div className="live-actions">
            <Button
              variant="secondary"
              disabled={w.busy || offset === 0}
              onClick={() => void search(Math.max(0, offset - 25))}
            >
              <L en="Previous visits" />
            </Button>
            <Button
              variant="secondary"
              disabled={w.busy || data.visits.length < 25}
              onClick={() => void search(offset + 25)}
            >
              <L en="Older visits" />
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
export function PrescriptionRegister({ demo = false }: { demo?: boolean }) {
  const [mrn, setMrn] = useState(demo ? sampleMrn : ''),
    [data, setData] = useState<Register | null>(null),
    [searched, setSearched] = useState(false),
    [visit, setVisit] = useState(''),
    [file, setFile] = useState<File | null>(null);
  const w = useWork();
  async function load() {
    const result = demo
      ? mrn.trim().toUpperCase() === sampleMrn
        ? sampleRegister
        : null
      : await v3<Register | null>('prescription-register', { mrn });
    setData(result);
    setSearched(true);
    setVisit('');
  }
  return (
    <section className="surface ops-panel stack">
      <h2>
        <L en="Prescription register" />
      </h2>
      <p>
        <L en="Doctor-issued prescriptions are saved automatically. Reception can record handover or archive a scanned copy of a paper prescription." />
      </p>
      <Notice>
        <L en="Reception cannot read or modify medication instructions. A paper copy is not a new prescription and requires clinician verification." />
      </Notice>
      <SearchBox
        value={mrn}
        onChange={(s) => {
          setMrn(s);
          setData(null);
          setSearched(false);
        }}
        busy={w.busy}
        onSearch={() => void w.run(load)}
      />
      {w.feedback}
      {searched && !data && (
        <Notice tone="warning">
          <L en="No patient found in this branch." />
        </Notice>
      )}
      {data && (
        <>
          <div className="history-card">
            <h2>{data.patient}</h2>
            <p>{data.mrn}</p>
          </div>
          <h3>
            <L en="Issued prescriptions" />
          </h3>
          {!data.prescriptions.length && (
            <Notice>
              <L en="No signed prescriptions yet." />
            </Notice>
          )}
          {data.prescriptions.map((r) => (
            <div className="history-card stack" key={r.id}>
              <div className="live-card-head">
                <div>
                  <strong>{r.reference}</strong>
                  <p>
                    {r.doctor} · {when(r.signed_at)}
                  </p>
                </div>
                <Badge tone={r.handed_over_at ? 'green' : 'amber'}>
                  <L
                    en={r.handed_over_at ? 'Handed over' : 'Not handed over'}
                    hi={r.handed_over_at ? 'पर्चा दिया गया' : 'पर्चा देना बाकी'}
                  />
                </Badge>
              </div>
              {r.handed_over_at ? (
                <p>
                  {when(r.handed_over_at)} · {human(r.method || 'printed')}
                </p>
              ) : (
                <Button
                  disabled={w.busy}
                  variant="secondary"
                  onClick={() =>
                    void w.run(async () => {
                      if (demo)
                        setData((old) =>
                          old
                            ? {
                                ...old,
                                prescriptions: old.prescriptions.map((x) =>
                                  x.id === r.id
                                    ? { ...x, handed_over_at: new Date().toISOString(), method: 'printed' }
                                    : x,
                                ),
                              }
                            : old,
                        );
                      else {
                        await v3('prescription/handover', { id: r.id, method: 'printed' });
                        await load();
                      }
                    }, 'Handover recorded.')
                  }
                >
                  <L en="Record printed handover" />
                </Button>
              )}
            </div>
          ))}
          <h3>
            <L en="Archive a paper prescription" />
          </h3>
          <form
            className="history-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void w.run(async () => {
                if (!visit || !file) return;
                if (demo) {
                  setData((old) =>
                    old
                      ? {
                          ...old,
                          paper: [
                            {
                              document_id: 'demo-' + Date.now(),
                              reference: old.visits.find((v) => v.id === visit)?.reference || '',
                              uploaded_at: new Date().toISOString(),
                              verified_at: null,
                            },
                            ...old.paper,
                          ],
                        }
                      : old,
                  );
                } else {
                  const form = new FormData();
                  form.set('appointment', visit);
                  form.set('file', file);
                  await v3('prescription/paper', form);
                  await load();
                }
                setFile(null);
              }, 'Copy archived; clinician review pending.');
            }}
          >
            <Field label="Visit">
              <select value={visit} required onChange={(e) => setVisit(e.target.value)}>
                <option value="">{'Select an appointment'}</option>
                {data.visits.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.reference} · {when(v.starts_at)} · {v.doctor}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Prescription copy (PDF, PNG or JPEG)"
              hint="Max 4 MB. Secure malware scanning is mandatory."
            >
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </Field>
            <Button
              type="submit"
              disabled={!visit || !file || file.size > 4 * 1024 * 1024 || w.busy}
              icon="file"
            >
              <L en="Archive private copy" />
            </Button>
          </form>
          {data.paper.map((p) => (
            <div className="history-card live-card-head" key={p.document_id}>
              <div>
                <strong>{p.reference}</strong>
                <p>{when(p.uploaded_at)}</p>
              </div>
              <Badge tone={p.verified_at ? 'green' : 'amber'}>
                <L
                  en={p.verified_at ? 'Verified' : 'Awaiting clinician review'}
                  hi={p.verified_at ? 'सत्यापित' : 'डॉक्टर की समीक्षा बाकी'}
                />
              </Badge>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export function CancellationPolicySettings({ demo = false }: { demo?: boolean }) {
  const [policy, setPolicy] = useState<CancellationPolicy | null>(null),
    [fee, setFee] = useState(''),
    [hours, setHours] = useState('24'),
    [accept, setAccept] = useState(false);
  const w = useWork();
  useEffect(() => {
    void w.run(async () => {
      const p = demo ? { feePaise: 5000, freeHours: 24, version: 1 } : await v3<CancellationPolicy>('policy');
      setPolicy(p);
      setFee((p.feePaise / 100).toFixed(2));
      setHours(String(p.freeHours));
    });
  }, [demo]);
  return (
    <section className="surface ops-panel stack">
      <h2>
        <L en="Cancellation policy" />
      </h2>
      <Notice tone="warning">
        <L en="Live default is zero deduction. Set a fee only after approval of the hospital's published cancellation terms. Changes apply to new bookings only." />
      </Notice>
      {policy && (
        <>
          <PolicyExplanation policy={policy} />
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void w.run(async () => {
                const next = {
                  feePaise: Math.round(Number(fee) * 100),
                  freeHours: Number(hours),
                  version: policy.version,
                };
                const result = demo
                  ? { ...next, version: policy.version + 1 }
                  : await v3<CancellationPolicy>('policy', next);
                setPolicy(result);
                setAccept(false);
              }, 'Policy saved for future bookings.');
            }}
          >
            <Field label="Late cancellation fee (₹)">
              <input
                type="number"
                min="0"
                max="100000"
                step="0.01"
                required
                value={fee}
                onChange={(e) => {
                  setFee(e.target.value);
                  setAccept(false);
                }}
              />
            </Field>
            <Field label="Free cancellation cutoff (hours before appointment)">
              <input
                type="number"
                min="0"
                max="720"
                step="1"
                required
                value={hours}
                onChange={(e) => {
                  setHours(e.target.value);
                  setAccept(false);
                }}
              />
            </Field>
            <label className="check-field">
              <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
              <L en="I confirm this policy has been approved and will be disclosed before payment." />
            </label>
            <Button
              type="submit"
              disabled={!accept || w.busy || !fee || !hours || Number(fee) < 0 || Number(hours) < 0}
            >
              <L en="Save policy" />
            </Button>
          </form>
        </>
      )}
      {w.feedback}
    </section>
  );
}
