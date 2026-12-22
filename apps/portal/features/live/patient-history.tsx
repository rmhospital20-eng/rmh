'use client';
import { useState, useEffect, useRef } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { v3, type CancellationPolicy } from './v3-client';
import { message, when, human } from './client';
import { PolicyExplanation } from './manage-booking';
import { ask } from '../../components/confirm';
import { ScanCapture, releaseScans, type ScanPage } from './scan-capture';
import { ScanViewer } from './scan-viewer';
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
export function PatientTimeline() {
  const [mrn, setMrn] = useState(''),
    [data, setData] = useState<Timeline | null>(null),
    [searched, setSearched] = useState(false),
    [offset, setOffset] = useState(0),
    [viewing, setViewing] = useState('');
  const w = useWork();
  async function search(next = 0) {
    await w.run(async () => {
      const result = await v3<Timeline | null>('timeline', { mrn, offset: next });
      setData(result);
      setOffset(next);
      setSearched(true);
    });
  }
  function verify(p: Paper) {
    void w.run(async () => {
      await v3('prescription/verify', { id: p.id });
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
                      icon="eye"
                      disabled={w.busy}
                      onClick={() => setViewing(viewing === p.id ? '' : p.id)}
                    >
                      <L
                        en={viewing === p.id ? 'Hide private copy' : 'View private copy'}
                        hi={viewing === p.id ? 'निजी प्रति छिपाएँ' : 'निजी प्रति देखें'}
                      />
                    </Button>
                    {p.canVerify && !p.verifiedAt && (
                      <Button
                        disabled={w.busy}
                        onClick={async () => {
                          if (
                            await ask({
                              title: 'Verify copy',
                              message: 'Confirm only after checking the original prescription.',
                              confirmLabel: 'Verify',
                            })
                          )
                            verify(p);
                        }}
                      >
                        <L en="Verify copy" />
                      </Button>
                    )}
                  </div>
                  {viewing === p.id && <ScanViewer id={p.id} onClose={() => setViewing('')} />}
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
export function PrescriptionRegister() {
  const [mrn, setMrn] = useState(''),
    [data, setData] = useState<Register | null>(null),
    [searched, setSearched] = useState(false),
    [visit, setVisit] = useState(''),
    [scans, setScans] = useState<ScanPage[]>([]),
    [pdf, setPdf] = useState<File | null>(null);
  const w = useWork();
  async function load() {
    const result = await v3<Register | null>('prescription-register', { mrn });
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
        <L
          en="Doctor-issued prescriptions are saved automatically. Reception can record handover or archive a scanned copy of a paper prescription."
          hi="डॉक्टर द्वारा जारी पर्चे अपने-आप सहेजे जाते हैं। रिसेप्शन पर्चा सौंपने का रिकॉर्ड रख सकता है या कागज़ी पर्चे की स्कैन प्रति संग्रहित कर सकता है।"
        />
      </p>
      <Notice>
        <L
          en="Reception cannot read or modify medication instructions. A paper copy is not a new prescription and requires clinician verification."
          hi="रिसेप्शन दवा के निर्देश न पढ़ सकता है, न बदल सकता है। कागज़ी प्रति नया पर्चा नहीं है और इसे चिकित्सक द्वारा सत्यापित किया जाना ज़रूरी है।"
        />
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
            <L en="Issued prescriptions" hi="जारी किए गए पर्चे" />
          </h3>
          {!data.prescriptions.length && (
            <Notice>
              <L en="No signed prescriptions yet." hi="अभी तक कोई हस्ताक्षरित पर्चा नहीं है।" />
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
                      await v3('prescription/handover', { id: r.id, method: 'printed' });
                      await load();
                    }, 'Handover recorded.')
                  }
                >
                  <L en="Record printed handover" />
                </Button>
              )}
            </div>
          ))}
          <h3>
            <L en="Archive a paper prescription" hi="कागज़ी पर्चा संग्रहित करें" />
          </h3>
          <form
            className="history-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void w.run(async () => {
                if (!visit || (!scans.length && !pdf)) return;
                const form = new FormData();
                form.set('appointment', visit);
                if (scans.length) scans.forEach((s, i) => form.append('pages', s.blob, `page-${i + 1}.jpg`));
                else if (pdf) form.set('file', pdf);
                await v3('prescription/paper', form);
                await load();
                releaseScans(scans);
                setScans([]);
                setPdf(null);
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
            <div className="field" role="group" aria-labelledby="scan-capture-label">
              <span id="scan-capture-label">
                <L en="Scan the prescription (up to 5 pages)" hi="प्रिस्क्रिप्शन स्कैन करें (अधिकतम 5 पृष्ठ)" />
              </span>
              <ScanCapture
                pages={scans}
                disabled={w.busy}
                onChange={(next) => {
                  setScans(next);
                  if (next.length) setPdf(null);
                }}
              />
              <small>
                <L
                  en="Use the camera for each page. Photos are straightened and compressed on this device, then combined into one PDF. Secure malware scanning is mandatory."
                  hi="हर पृष्ठ के लिए कैमरा उपयोग करें। फ़ोटो इसी डिवाइस पर सीधी और संपीड़ित होती हैं, फिर एक PDF में जोड़ी जाती हैं। सुरक्षित वायरस जाँच अनिवार्य है।"
                />
              </small>
            </div>
            {!scans.length && (
              <label className="field">
                <span>
                  <L en="Or upload an existing PDF" hi="या पहले से बनी PDF अपलोड करें" />
                </span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setPdf(e.target.files?.[0] || null)}
                />
                <small>
                  <L en="Max 4 MB." hi="अधिकतम 4 MB।" />
                </small>
              </label>
            )}
            <Button
              type="submit"
              disabled={
                !visit ||
                (!scans.length && !pdf) ||
                (!!pdf && pdf.size > 4 * 1024 * 1024) ||
                scans.reduce((sum, s) => sum + s.blob.size, 0) > 4 * 1024 * 1024 ||
                w.busy
              }
              icon="file"
            >
              <L en="Archive private copy" hi="निजी प्रति संग्रहित करें" />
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
export function CancellationPolicySettings() {
  const [policy, setPolicy] = useState<CancellationPolicy | null>(null),
    [fee, setFee] = useState(''),
    [hours, setHours] = useState('24'),
    [accept, setAccept] = useState(false);
  const w = useWork();
  useEffect(() => {
    void w.run(async () => {
      const p = await v3<CancellationPolicy>('policy');
      setPolicy(p);
      setFee((p.feePaise / 100).toFixed(2));
      setHours(String(p.freeHours));
    });
  }, []);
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
                const result = await v3<CancellationPolicy>('policy', next);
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
