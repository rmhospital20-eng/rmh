'use client';
import { useEffect, useState, useRef } from 'react';
import { brand, Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human, message } from './client';
import { v2 } from './v2-client';
import { ConsultationDesk, RxLifecycle, RxStatusBadge } from './consultation';
import { DocumentsDesk } from './documents-desk';
import { Item, Rx, Care, Apt, Doc, Invoice, blank, useAction, Panel } from './extended-shared';
import { Dialog, IconAction } from './row-actions';
import { ask } from '../../components/confirm';
export function PrintPrescription({ rx }: { rx: Rx }) {
  return (
    <div className="ops-print">
      <span className="eyebrow">Clinical record · clinician attestation</span>
      <h2>{brand.officialName}</h2>
      {rx.status === 'void' && (
        <Notice tone="warning">
          <L
            en="WITHDRAWN: this prescription is no longer valid. Do not dispense."
            hi="वापस लिया गया: यह पर्चा अब मान्य नहीं है। दवा न दें।"
          />
        </Notice>
      )}
      {rx.status === 'superseded' && (
        <Notice tone="warning">
          <L
            en="REPLACED: a newer prescription has been issued. This one is not current."
            hi="बदला गया: नया पर्चा जारी हो चुका है। यह वर्तमान नहीं है।"
          />
        </Notice>
      )}
      <p>
        Prescription · version {rx.version} · {rx.id}
      </p>
      <h3>{rx.doctor}</h3>
      <p>Medical registration: {rx.registration}</p>
      <p>
        {rx.patient} · {rx.mrn} · {rx.issuedAt ? when(rx.issuedAt) : 'Draft'}
      </p>
      <table>
        <thead>
          <tr>
            <th>
              <L en={'Medicine'} />
            </th>
            <th>
              <L en={'Dose'} />
            </th>
            <th>
              <L en={'Frequency'} />
            </th>
            <th>
              <L en={'Duration'} />
            </th>
          </tr>
        </thead>
        <tbody>
          {rx.items.map((r, i) => (
            <tr key={i}>
              <td>
                {r.medicine}
                <small style={{ display: 'block' }}>{r.instructions}</small>
              </td>
              <td>{r.dose}</td>
              <td>{r.frequency}</td>
              <td>{r.duration}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Follow-up: {rx.followUp || 'Not scheduled'}</p>
      <p className="ops-muted">
        <L
          en={
            "Authenticated clinician attestation; not a certified digital signature. Follow the hospital's approved signing and issuance procedure."
          }
        />
      </p>
      {(rx.status === 'signed' || rx.status === undefined) && (
        <Button variant="secondary" onClick={() => window.print()}>
          <L en={'Print / save as PDF'} />
        </Button>
      )}
    </div>
  );
}
export function InvoiceButton({ id, compact = false }: { id: string; compact?: boolean }) {
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const a = useAction();
  const toggle = () =>
    invoice ? setInvoice(null) : void a.run(async () => setInvoice(await v2<Invoice>('invoice?id=' + id)));
  const sheet = (invoice: Invoice) => (
    <div className="ops-print">
      <h2>{brand.officialName}</h2>
      <p>Invoice · {invoice.number}</p>
      <p>
        {invoice.reference} · {human(invoice.status)} · {when(invoice.issuedAt)}
      </p>
      <table>
        <thead>
          <tr>
            <th>
              <L en={'Item'} />
            </th>
            <th>
              <L en={'Qty'} />
            </th>
            <th>
              <L en={'Amount'} />
            </th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((r, i) => (
            <tr key={i}>
              <td>{r.description}</td>
              <td>{r.quantity}</td>
              <td>{rupees(r.totalPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Total: {rupees(invoice.totalPaise)}</h3>
      <Button variant="secondary" onClick={() => window.print()}>
        <L en={'Print / save as PDF'} />
      </Button>
    </div>
  );
  if (compact)
    return (
      <>
        <IconAction icon="file" label="View invoice" disabled={a.busy} onClick={toggle} />
        {a.feedback}
        {invoice && (
          <Dialog title="Invoice" onClose={() => setInvoice(null)}>
            {sheet(invoice)}
          </Dialog>
        )}
      </>
    );
  return (
    <div className="stack">
      <Button
        variant="secondary"
        disabled={a.busy}
        onClick={() =>
          invoice
            ? setInvoice(null)
            : void a.run(async () => setInvoice(await v2<Invoice>('invoice?id=' + id)))
        }
      >
        {invoice ? 'Close invoice' : 'View invoice'}
      </Button>
      {a.feedback}
      {invoice && sheet(invoice)}
    </div>
  );
}
export function MoveAppointment({
  id,
  onDone,
  compact = false,
}: {
  id: string;
  onDone: () => Promise<void>;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [date, setDate] = useState(localDay),
    [slots, setSlots] = useState<{ id: string; startsAt: string }[]>([]),
    [slot, setSlot] = useState('');
  const a = useAction();
  const form = (
    <div className="ops-item stack">
      <Field label="New date">
        <input
          type="date"
          min={localDay()}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setSlots([]);
            setSlot('');
          }}
        />
      </Field>
      <Button
        variant="secondary"
        disabled={a.busy}
        onClick={() =>
          void a.run(async () => {
            setSlot('');
            setSlots(await v2(`move-slots?id=${id}&date=${date}`));
          }, 'Available times loaded.')
        }
      >
        <L en={'Find times'} />
      </Button>
      <Field label="Same doctor, new time">
        <select value={slot} onChange={(e) => setSlot(e.target.value)}>
          <option value="">
            <L en={'Select time'} />
          </option>
          {slots.map((s) => (
            <option key={s.id} value={s.id}>
              {when(s.startsAt)}
            </option>
          ))}
        </select>
      </Field>
      <Button
        disabled={a.busy || !slot}
        onClick={() =>
          void a.run(async () => {
            await v2('reschedule', { id, slotId: slot });
            await onDone();
            setSlot('');
            setSlots([]);
          }, 'Appointment moved. Existing invoice retained.')
        }
      >
        <L en={'Confirm new time'} />
      </Button>
      {a.feedback}
    </div>
  );
  if (compact)
    return (
      <>
        <IconAction icon="calendar" label="Reschedule" pressed={open} onClick={() => setOpen((v) => !v)} />
        {open && (
          <Dialog title="Reschedule visit" onClose={() => setOpen(false)}>
            {form}
          </Dialog>
        )}
      </>
    );
  return (
    <div className="stack">
      <Button variant="secondary" onClick={() => setOpen((v) => !v)}>
        {open ? 'Close rescheduling' : 'Reschedule'}
      </Button>
      {open && form}
    </div>
  );
}
export function Documents({ appointment, patient = false }: { appointment?: string; patient?: boolean }) {
  const [docs, setDocs] = useState<Doc[]>([]),
    [file, setFile] = useState<File | null>(null),
    [type, setType] = useState('report'),
    [release, setRelease] = useState(false),
    [err, setErr] = useState('');
  const a = useAction();
  const load = async () =>
    setDocs(await v2('documents' + (appointment ? '?appointment=' + appointment : '')));
  useEffect(() => {
    setDocs([]);
    if (appointment || patient) void load().catch((e) => setErr(message(e)));
  }, [appointment, patient]);
  return (
    <Panel title="Medical documents">
      <p>
        <L
          en={
            'Private, access-controlled patient documents. PDF, PNG or JPG, up to 4 MB; malware screening required.'
          }
        />
      </p>
      {err && <Notice tone="warning">{err}</Notice>}
      {docs.map((d) => (
        <div className="ops-item" key={d.id}>
          <strong>{d.original_name}</strong>
          <p>
            {human(d.document_type)} · {Math.ceil(d.byte_size / 1024)} KB
          </p>
          <Button
            variant="secondary"
            onClick={() =>
              void a.run(async () => {
                const result = await v2<{ url: string }>('documents/download?id=' + d.id);
                window.location.assign(result.url);
              })
            }
          >
            <L en={'Download securely'} />
          </Button>
        </div>
      ))}
      {!patient && appointment && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              if (!file) throw new Error('Choose a file');
              const data = new FormData();
              data.set('appointment', appointment);
              data.set('file', file);
              data.set('type', type);
              data.set('release', String(release));
              await v2('documents/upload', data);
              await load();
              setFile(null);
            }, 'Scanned document saved.');
          }}
        >
          <Field label="Document category">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {['report', 'image', 'referral', 'other'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Select report">
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Field>
          <label className="check-field">
            <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} /> Release
            document to patient
          </label>
          <Button type="submit" disabled={!file || a.busy}>
            <L en={'Scan and upload'} />
          </Button>
        </form>
      )}
      {a.feedback}
    </Panel>
  );
}
export function CarePanel() {
  const [apts, setApts] = useState<Apt[]>([]),
    [id, setId] = useState(''),
    [care, setCare] = useState<Care | null>(null),
    [kind, setKind] = useState('diagnosis'),
    [detail, setDetail] = useState(''),
    [vitals, setVitals] = useState<Record<string, string>>({}),
    [items, setItems] = useState<Item[]>([blank()]),
    [follow, setFollow] = useState(''),
    [release, setRelease] = useState(false),
    [attest, setAttest] = useState(false),
    [printed, setPrinted] = useState<Rx | null>(null),
    [draftReady, setDraftReady] = useState(false),
    [draftNote, setDraftNote] = useState(''),
    [draftConflict, setDraftConflict] = useState(false),
    [hasDraft, setHasDraft] = useState(false),
    [err, setErr] = useState('');
  const a = useAction();
  // Draft prescriptions live on the server (never shown to the patient, never printable as valid): they survive a refresh or
  // sign-out, and a second window cannot silently overwrite them because every save names the version it started from.
  const draftVersion = useRef(0),
    drafting = useRef(false);
  type DraftState = {
    exists: boolean;
    version: number;
    items: Item[];
    followUp: string | null;
    release: boolean;
  };
  const applyDraft = (d: DraftState) => {
    draftVersion.current = d.version;
    setHasDraft(d.exists);
    if (d.exists) {
      setItems(d.items.length ? d.items : [blank()]);
      setFollow(d.followUp || '');
      setRelease(d.release);
    }
  };
  const load = async () => {
    if (id) setCare(await v2('care?id=' + id));
  };
  useEffect(() => {
    api<Apt[]>('staff/appointments')
      .then((r) => setApts(r.filter((x) => ['in_consultation', 'completed'].includes(x.status))))
      .catch((e) => setErr(message(e)));
  }, []);
  useEffect(() => {
    setPrinted(null);
    setItems([blank()]);
    setAttest(false);
    setDraftReady(false);
    setDraftNote('');
    setDraftConflict(false);
    draftVersion.current = 0;
    setHasDraft(false);
    setCare(null);
    void load().catch((e) => setErr(message(e)));
    if (id)
      v2<DraftState>('rxdraft?id=' + id)
        .then((d) => {
          applyDraft(d);
          if (d.exists) setDraftNote('Saved draft restored.');
        })
        .catch(() => undefined)
        .finally(() => setDraftReady(true));
  }, [id]);
  const editable = care?.status === 'in_consultation';
  useEffect(() => {
    if (!id || !draftReady || !editable || draftConflict) return;
    if (!items.some((x) => x.medicine.trim()) && draftVersion.current === 0) return;
    const t = setTimeout(() => {
      if (drafting.current) return;
      drafting.current = true;
      v2<{ ok: boolean; version?: number; conflict?: boolean }>('rxdraft/save', {
        id,
        items,
        followUp: follow || null,
        release,
        baseVersion: draftVersion.current,
      })
        .then((r) => {
          if (r.ok) {
            draftVersion.current = r.version || draftVersion.current;
            setHasDraft(true);
            setDraftNote('Draft saved at ' + new Date().toLocaleTimeString());
          } else if (r.conflict) setDraftConflict(true);
        })
        .catch((e) => setDraftNote('Draft not saved: ' + message(e)))
        .finally(() => {
          drafting.current = false;
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [items, follow, release, id, draftReady, editable, draftConflict]);
  return (
    <>
      <Panel title="Patient care workspace">
        <p>
          <L
            en={
              'Open an assigned active or completed consultation. Only the treating clinician can issue prescriptions.'
            }
          />
        </p>
        <Field label="Consultation">
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">
              <L en={'Choose visit'} />
            </option>
            {apts.map((x) => (
              <option key={x.id} value={x.id}>
                {x.patient} · {x.reference}
              </option>
            ))}
          </select>
        </Field>
        {err && <Notice tone="warning">{err}</Notice>}
        {care && (
          <div className="ops-item">
            <h3>{care.patient}</h3>
            <p>
              {care.mrn} · {human(care.status)}
            </p>
          </div>
        )}
      </Panel>
      {care && (
        <>
          <ConsultationDesk key={id} id={id} onChanged={load} />
          <div className="ops-grid">
            <Panel title="History & allergies">
              {care.history.map((h, i) => (
                <div className="ops-item" key={i}>
                  <Badge>{human(h.kind)}</Badge>
                  <p>{h.detail}</p>
                </div>
              ))}
              {editable && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void a.run(async () => {
                      await v2('care/record', { id, kind, data: { detail } });
                      await load();
                      setDetail('');
                    }, 'Record saved.');
                  }}
                >
                  <Field label="Record type">
                    <select value={kind} onChange={(e) => setKind(e.target.value)}>
                      {['diagnosis', 'allergy', 'condition', 'history'].map((k) => (
                        <option key={k} value={k}>
                          {human(k)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Clinical observation">
                    <textarea
                      required
                      maxLength={1000}
                      rows={3}
                      value={detail}
                      onChange={(e) => setDetail(e.target.value)}
                    />
                  </Field>
                  <Button type="submit" disabled={a.busy || !detail.trim()}>
                    <L en={'Add record'} />
                  </Button>
                </form>
              )}
            </Panel>
            <Panel title="Vitals">
              <div className="form-grid">
                {[
                  ['pulse', 'Pulse (bpm)'],
                  ['systolic', 'Systolic BP'],
                  ['diastolic', 'Diastolic BP'],
                  ['temperatureC', 'Temperature °C'],
                  ['spo2', 'SpO₂ (%)'],
                  ['weightKg', 'Weight (kg)'],
                  ['heightCm', 'Height (cm)'],
                ].map(([k, label]) => (
                  <Field key={k} label={label}>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      max={k === 'spo2' ? 100 : k === 'temperatureC' ? 50 : 500}
                      value={vitals[k] || ''}
                      disabled={!editable}
                      onChange={(e) => setVitals((v) => ({ ...v, [k]: e.target.value }))}
                    />
                  </Field>
                ))}
              </div>
              <Button
                disabled={a.busy || !editable || !Object.values(vitals).some(Boolean)}
                onClick={() =>
                  void a.run(async () => {
                    const data = Object.fromEntries(
                      Object.entries(vitals)
                        .filter(([, v]) => v !== '')
                        .map(([k, v]) => [k, Number(v)]),
                    );
                    await v2('care/record', { id, kind: 'vitals', data });
                    await load();
                    setVitals({});
                  }, 'Vitals recorded.')
                }
              >
                <L en={'Save vitals'} />
              </Button>
            </Panel>
          </div>
          <Panel title="Visit timeline">
            {care.visits.map((v, i) => (
              <div className="ops-item" key={i}>
                <strong>
                  {v.reference} · {human(v.status)}
                </strong>
                <p>{when(v.created_at)}</p>
                <p>{v.note || 'No note'}</p>
                {v.diagnoses.map((d, j) => (
                  <Badge key={j}>{d}</Badge>
                ))}
                {v.vitals.map((r, j) => (
                  <p key={j}>
                    {Object.entries(r)
                      .map(([k, val]) => `${human(k)}: ${val}`)
                      .join(' · ')}
                  </p>
                ))}
              </div>
            ))}
          </Panel>
          <Panel title="Electronic prescription">
            {editable && (
              <>
                <Notice>
                  <L
                    en={
                      'Review each medication. This workflow records clinician attestation, not a certified digital signature.'
                    }
                  />
                </Notice>
                {items.map((r, i) => (
                  <div className="ops-item stack" key={i}>
                    <div className="ops-prescription-row">
                      {(['medicine', 'dose', 'frequency', 'duration', 'instructions'] as const).map((k) => (
                        <Field key={k} label={human(k)}>
                          <input
                            value={r[k]}
                            onChange={(e) =>
                              setItems((v) => v.map((x, j) => (i === j ? { ...x, [k]: e.target.value } : x)))
                            }
                          />
                        </Field>
                      ))}
                    </div>
                    {items.length > 1 && (
                      <Button
                        variant="secondary"
                        onClick={() => setItems((v) => v.filter((_, j) => i !== j))}
                      >
                        <L en={'Remove item'} />
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  variant="secondary"
                  disabled={items.length >= 25}
                  onClick={() => setItems((v) => [...v, blank()])}
                >
                  <L en={'Add medicine'} />
                </Button>
                <Field label="Follow-up date">
                  <input
                    type="date"
                    min={localDay()}
                    value={follow}
                    onChange={(e) => setFollow(e.target.value)}
                  />
                </Field>
                <label className="check-field">
                  <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} />{' '}
                  Release to verified patient portal
                </label>
                <div aria-live="polite">
                  {draftConflict ? (
                    <Notice tone="warning">
                      This draft was changed in another window or session. Load the saved version before you
                      continue; your unsaved edits here will be replaced.{' '}
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void a.run(async () => {
                            applyDraft(await v2<DraftState>('rxdraft?id=' + id));
                            setDraftConflict(false);
                            setDraftNote('Saved version loaded.');
                          })
                        }
                      >
                        <L en={'Load saved version'} />
                      </Button>
                    </Notice>
                  ) : (
                    draftNote && (
                      <p className="muted">
                        {draftNote} Drafts are private to you and are not valid prescriptions.
                      </p>
                    )
                  )}
                  {hasDraft && !draftConflict && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void a.run(async () => {
                          if (
                            !(await ask({
                              title: 'Discard draft',
                              message: 'Discard this saved draft?',
                              confirmLabel: 'Discard',
                              tone: 'danger',
                            }))
                          )
                            return;
                          await v2('rxdraft/discard', { id });
                          draftVersion.current = 0;
                          setHasDraft(false);
                          setItems([blank()]);
                          setFollow('');
                          setRelease(false);
                          setDraftNote('Draft discarded.');
                        })
                      }
                    >
                      <L en={'Discard draft'} />
                    </Button>
                  )}
                </div>

                <label className="check-field">
                  <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} /> I
                  have reviewed the complete prescription and authorize issuance.
                </label>
                <Button
                  disabled={
                    a.busy ||
                    !attest ||
                    items.some(
                      (x) =>
                        !x.medicine.trim() || !x.dose.trim() || !x.frequency.trim() || !x.duration.trim(),
                    )
                  }
                  onClick={() =>
                    void a.run(async () => {
                      if (
                        !(await ask({
                          title: 'Issue prescription',
                          message: 'Issue this prescription? It cannot be overwritten.',
                          confirmLabel: 'Issue',
                        }))
                      )
                        return;
                      const rx = await v2<Rx>('care/prescription', {
                        id,
                        items,
                        followUp: follow || null,
                        release,
                        attest,
                      });
                      setPrinted(rx);
                      await load();
                      setItems([blank()]);
                      setAttest(false);
                      draftVersion.current = 0;
                      setHasDraft(false);
                      setDraftNote('');
                    }, 'Prescription recorded.')
                  }
                >
                  <L en={'Attest & issue'} />
                </Button>
              </>
            )}
            {care.prescriptions.map((rx) => (
              <div className="ops-item stack" key={rx.id}>
                <div className="live-card-head">
                  <span>
                    <L en="Version" hi="संस्करण" /> {rx.version} ·{' '}
                    <RxStatusBadge rx={rx} all={care.prescriptions} />
                  </span>
                  <Button variant="secondary" onClick={() => setPrinted(rx)}>
                    <L en={'View printable copy'} />
                  </Button>
                </div>
                {rx.statusReason && (
                  <p className="ops-muted">
                    <L en="Reason" hi="कारण" />: {rx.statusReason}
                  </p>
                )}
                <RxLifecycle rx={rx} onChanged={load} />
              </div>
            ))}
            {printed && <PrintPrescription rx={printed} />}
          </Panel>
          <DocumentsDesk appointmentId={id} editable={editable} />
        </>
      )}
      {a.feedback}
    </>
  );
}
