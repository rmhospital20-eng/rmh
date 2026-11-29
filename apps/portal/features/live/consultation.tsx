'use client';
import { ClinicalLetters } from './clinical-documents';
// Phase 1C doctor workflow: allergy banner, version-safe notes, finalisation, amendments, prescription lifecycle.
// Everything here talks to the database functions through /api/v2; authorisation is decided in SQL, never in this file.
// Clinical text is shown exactly as written: it is never translated.
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Field, Notice, L } from '@hms/ui';
import { when, human, message } from './client';
import { v2 } from './v2-client';

type Version = {
  version: number;
  body: string;
  author: string | null;
  createdAt: string;
  signedAt: string | null;
  amendmentReason: string | null;
  amendsVersion: number | null;
};
type Context = {
  appointmentStatus: string;
  encounter: {
    status: string;
    signedAt: string | null;
    signedBy: string | null;
    finalisedVersion: number | null;
  } | null;
  note: { version: number; body: string; signed: boolean };
  versions: Version[];
  allergies: {
    status: 'known' | 'none_known' | 'not_recorded';
    items: { detail: string; recordedAt: string }[];
    noneKnownAt: string | null;
  };
};
type Conflict = { version: number; note: string };
export type RxItem = {
  medicine: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
};
export type RxLife = {
  id: string;
  version: number;
  status: string;
  current?: boolean;
  statusReason?: string | null;
  statusChangedAt?: string | null;
  supersededBy?: string | null;
  replacesId?: string | null;
  items: RxItem[];
  followUp: string | null;
  released: boolean;
};
const blank = (): RxItem => ({ medicine: '', dose: '', frequency: '', duration: '', instructions: '' });

function Box({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="surface ops-panel stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Alert({ children }: { children: React.ReactNode }) {
  return (
    <div className="form-error" role="alert">
      {children}
    </div>
  );
}

/** Prescription state in words and colour; only an issued prescription is ever called current. */
export function RxStatusBadge({ rx, all }: { rx: RxLife; all?: RxLife[] }) {
  if (rx.status === 'void')
    return (
      <Badge tone="red">
        <L en="Withdrawn" hi="वापस लिया गया" />
      </Badge>
    );
  if (rx.status === 'superseded') {
    const next = all?.find((x) => x.id === rx.supersededBy);
    return (
      <Badge tone="amber">
        <L en="Replaced" hi="बदला गया" />
        {next ? ` · v${next.version}` : ''}
      </Badge>
    );
  }
  return (
    <Badge tone="green">
      <L en="Current" hi="वर्तमान" />
    </Badge>
  );
}

/** Doctor-side withdraw / replace controls for ONE issued prescription. */
export function RxLifecycle({ rx, onChanged }: { rx: RxLife; onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<'' | 'void' | 'replace'>(''),
    [reason, setReason] = useState(''),
    [items, setItems] = useState<RxItem[]>(
      rx.items.map((i) => ({ ...i, instructions: i.instructions ?? '' })),
    ),
    [release, setRelease] = useState(rx.released),
    [attest, setAttest] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  if (rx.status !== 'signed') return null;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      setMode('');
      setReason('');
      setAttest(false);
      await onChanged();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  if (!mode)
    return (
      <div className="live-card-head">
        <Button variant="secondary" onClick={() => setMode('void')}>
          <L en="Withdraw" hi="वापस लें" />
        </Button>
        <Button variant="secondary" onClick={() => setMode('replace')}>
          <L en="Replace" hi="बदलें" />
        </Button>
      </div>
    );
  const reasonOk = reason.trim().length >= 3;
  return (
    <div
      className="ops-item stack"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'void' ? 'Withdraw prescription' : 'Replace prescription'}
    >
      <h3>
        {mode === 'void' ? (
          <L en="Withdraw this prescription" hi="यह पर्चा वापस लें" />
        ) : (
          <L en="Replace this prescription" hi="यह पर्चा बदलें" />
        )}
      </h3>
      <Notice tone="warning">
        {mode === 'void' ? (
          <L
            en="The prescription stays on record as withdrawn and cannot be used. No replacement is issued."
            hi="पर्चा रिकॉर्ड में 'वापस लिया गया' रहेगा और उपयोग नहीं हो सकेगा। कोई नया पर्चा जारी नहीं होगा।"
          />
        ) : (
          <L
            en="A new prescription is issued and this one is marked replaced in one step. The original stays on record unchanged."
            hi="नया पर्चा जारी होगा और यह एक ही चरण में 'बदला गया' चिह्नित होगा। मूल पर्चा अपरिवर्तित रहेगा।"
          />
        )}
      </Notice>
      <Field label="Reason (required, recorded)">
        <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      {mode === 'replace' && (
        <>
          {items.map((r, i) => (
            <div className="ops-prescription-row" key={i}>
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
              {items.length > 1 && (
                <Button variant="secondary" onClick={() => setItems((v) => v.filter((_, j) => i !== j))}>
                  <L en="Remove item" hi="हटाएं" />
                </Button>
              )}
            </div>
          ))}
          <Button
            variant="secondary"
            disabled={items.length >= 25}
            onClick={() => setItems((v) => [...v, blank()])}
          >
            <L en="Add medicine" hi="दवा जोड़ें" />
          </Button>
          <label className="check-field">
            <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} />{' '}
            <L en="Release to verified patient portal" hi="सत्यापित रोगी पोर्टल पर जारी करें" />
          </label>
          <label className="check-field">
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />{' '}
            <L
              en="I have reviewed the replacement and authorize it."
              hi="मैंने नया पर्चा देख लिया है और इसे अधिकृत करता/करती हूँ।"
            />
          </label>
        </>
      )}
      {err && <Alert>{err}</Alert>}
      <div className="live-card-head">
        <Button
          disabled={
            busy ||
            !reasonOk ||
            (mode === 'replace' &&
              (!attest ||
                items.some(
                  (x) => !x.medicine.trim() || !x.dose.trim() || !x.frequency.trim() || !x.duration.trim(),
                )))
          }
          onClick={() =>
            void run(() =>
              mode === 'void'
                ? v2('care/prescription/void', { rx: rx.id, reason })
                : v2('care/prescription/supersede', {
                    rx: rx.id,
                    reason,
                    items,
                    followUp: null,
                    release,
                    attest,
                  }),
            )
          }
        >
          {busy ? (
            <L en="Please wait…" hi="कृपया प्रतीक्षा करें…" />
          ) : mode === 'void' ? (
            <L en="Withdraw prescription" hi="पर्चा वापस लें" />
          ) : (
            <L en="Issue replacement" hi="नया पर्चा जारी करें" />
          )}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => setMode('')}>
          <L en="Cancel" hi="रद्द करें" />
        </Button>
      </div>
    </div>
  );
}

/** Allergy status, notes with version protection, finalisation and amendment, for one consultation. */
export function ConsultationDesk({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const [ctx, setCtx] = useState<Context | null>(null),
    [text, setText] = useState(''),
    [dirty, setDirty] = useState(false),
    [conflict, setConflict] = useState<Conflict | null>(null),
    [confirm, setConfirm] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [amend, setAmend] = useState(false),
    [reason, setReason] = useState(''),
    [allergy, setAllergy] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(''),
    [err, setErr] = useState('');
  const load = useCallback(
    async (keepText = false) => {
      const c = await v2<Context>('consult?id=' + id);
      setCtx(c);
      if (!keepText) {
        setText(c.note.body);
        setDirty(false);
      }
      return c;
    },
    [id],
  );
  useEffect(() => {
    let live = true;
    v2<Context>('consult?id=' + id)
      .then((c) => {
        if (!live) return;
        setCtx(c);
        setText(c.note.body);
      })
      .catch((e) => live && setErr(message(e)));
    return () => {
      live = false;
    };
  }, [id]);
  const act = async (fn: () => Promise<void>, ok = '') => {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await fn();
      if (ok) setMsg(ok);
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  if (!ctx)
    return err ? (
      <Alert>{err}</Alert>
    ) : (
      <Notice>
        <L en="Loading consultation…" hi="परामर्श लोड हो रहा है…" />
      </Notice>
    );
  const signed = ctx.encounter?.status === 'signed' || ctx.encounter?.status === 'amended';
  const editing = ctx.appointmentStatus === 'in_consultation' && !signed;
  const a = ctx.allergies;
  // Saves; on a version conflict the doctor's text is kept and the newer version is shown beside it.
  const save = (base: number) =>
    act(async () => {
      const r = await v2<{
        ok: boolean;
        conflict?: boolean;
        version?: number;
        currentVersion?: number;
        currentNote?: string;
      }>('consult/draft', { id, note: text, baseVersion: base });
      if (r.conflict) {
        setConflict({ version: r.currentVersion ?? 0, note: r.currentNote ?? '' });
        return;
      }
      setConflict(null);
      setDirty(false);
      await load(true);
    }, 'Draft saved.');
  return (
    <>
      <section className={`surface ops-panel stack allergy-${a.status}`} aria-live="polite">
        <h2>
          <L en="Allergies" hi="एलर्जी" />
        </h2>
        {a.status === 'known' && (
          <Notice tone="warning">
            <strong>
              <L en="Known allergies" hi="ज्ञात एलर्जी" />
            </strong>
            {a.items.map((x, i) => (
              <p key={i}>{x.detail}</p>
            ))}
          </Notice>
        )}
        {a.status === 'none_known' && (
          <Notice tone="success">
            <L en="No known allergies (recorded)" hi="कोई ज्ञात एलर्जी नहीं (दर्ज)" />
          </Notice>
        )}
        {a.status === 'not_recorded' && (
          <Notice tone="warning">
            <L
              en="Allergy information has not been recorded. Ask the patient before prescribing."
              hi="एलर्जी की जानकारी दर्ज नहीं है। पर्चा लिखने से पहले मरीज़ से पूछें।"
            />
          </Notice>
        )}
        {ctx.appointmentStatus === 'in_consultation' && !signed && (
          <div className="stack">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await v2('consult/allergy', { id, status: 'none_known' });
                  await load(true);
                }, 'Recorded.')
              }
            >
              <L en="Record: no known allergies" hi="दर्ज करें: कोई ज्ञात एलर्जी नहीं" />
            </Button>
            <Field label="Add a known allergy">
              <input maxLength={1000} value={allergy} onChange={(e) => setAllergy(e.target.value)} />
            </Field>
            <Button
              disabled={busy || !allergy.trim()}
              onClick={() =>
                void act(async () => {
                  await v2('consult/allergy', { id, status: 'known', detail: allergy });
                  setAllergy('');
                  await load(true);
                }, 'Allergy recorded.')
              }
            >
              <L en="Add allergy" hi="एलर्जी जोड़ें" />
            </Button>
          </div>
        )}
      </section>

      <Box title={<L en="Consultation note" hi="परामर्श नोट" />}>
        {signed && ctx.encounter && (
          <Notice tone="success">
            <L en="Finalised" hi="अंतिम रूप दिया गया" /> · {ctx.encounter.signedBy ?? ''} ·{' '}
            {ctx.encounter.signedAt ? when(ctx.encounter.signedAt) : ''}
            {ctx.encounter.status === 'amended' ? ' · ' : ''}
            {ctx.encounter.status === 'amended' && <L en="Amended" hi="संशोधित" />}
          </Notice>
        )}
        <Field label={`Note (version ${ctx.note.version})`}>
          <textarea
            rows={8}
            maxLength={12000}
            value={text}
            disabled={!editing}
            onChange={(e) => {
              setText(e.target.value);
              setDirty(true);
            }}
          />
        </Field>
        {conflict && (
          <div className="ops-item stack" role="alert">
            <strong>
              <L en="This note was changed in another session." hi="यह नोट किसी अन्य सत्र में बदला गया है।" />
            </strong>
            <p>
              <L
                en="Your unsaved text is kept above. The newer saved version is shown below."
                hi="आपका बिना सहेजा पाठ ऊपर सुरक्षित है। नया सहेजा गया संस्करण नीचे है।"
              />
            </p>
            <pre className="ops-muted" style={{ whiteSpace: 'pre-wrap' }}>
              {conflict.note}
            </pre>
            <div className="live-card-head">
              <Button disabled={busy} onClick={() => void save(conflict.version)}>
                <L en="Save mine as the next version" hi="मेरा संस्करण अगला संस्करण बनाएं" />
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setText(conflict.note);
                  setDirty(false);
                  setConflict(null);
                  void load();
                }}
              >
                <L en="Discard mine, load the newer version" hi="मेरा छोड़ें, नया संस्करण लें" />
              </Button>
            </div>
          </div>
        )}
        {editing && !conflict && (
          <div className="live-card-head">
            <Button disabled={busy || !dirty || !text.trim()} onClick={() => void save(ctx.note.version)}>
              {busy ? <L en="Please wait…" hi="कृपया प्रतीक्षा करें…" /> : <L en="Save draft" hi="ड्राफ़्ट सहेजें" />}
            </Button>
            <Button
              variant="secondary"
              disabled={busy || dirty || ctx.note.version === 0}
              onClick={() => {
                setConfirm(true);
                setConfirmed(false);
              }}
            >
              <L en="Finalise consultation…" hi="परामर्श अंतिम करें…" />
            </Button>
          </div>
        )}
        {editing && dirty && ctx.note.version > 0 && (
          <p className="ops-muted">
            <L en="Save the draft before finalising." hi="अंतिम करने से पहले ड्राफ़्ट सहेजें।" />
          </p>
        )}
        {!signed && ctx.appointmentStatus === 'completed' && ctx.note.version > 0 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setConfirm(true);
              setConfirmed(false);
            }}
          >
            <L en="Finalise consultation…" hi="परामर्श अंतिम करें…" />
          </Button>
        )}
        {confirm && (
          <div className="ops-item stack" role="dialog" aria-modal="true" aria-label="Finalise consultation">
            <h3>
              <L en="Finalise this consultation?" hi="क्या यह परामर्श अंतिम करें?" />
            </h3>
            <p>
              <L
                en="This signs the note under your name, completes the visit and starts the continuing-care access window. Further changes are made only as recorded amendments."
                hi="इससे नोट आपके नाम से हस्ताक्षरित होगा, मुलाकात पूर्ण होगी और निरंतर-देखभाल पहुँच अवधि शुरू होगी। आगे के बदलाव केवल दर्ज संशोधन के रूप में होंगे।"
              />
            </p>
            <pre className="ops-muted" style={{ whiteSpace: 'pre-wrap' }}>
              {ctx.note.body}
            </pre>
            <label className="check-field">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{' '}
              <L
                en="I have reviewed the note and prescription and confirm this consultation."
                hi="मैंने नोट और पर्चा देख लिया है और इस परामर्श की पुष्टि करता/करती हूँ।"
              />
            </label>
            <div className="live-card-head">
              <Button
                disabled={busy || !confirmed}
                onClick={() =>
                  void act(async () => {
                    const r = await v2<{
                      ok: boolean;
                      conflict?: boolean;
                      currentVersion?: number;
                      currentNote?: string;
                    }>('consult/finalise', { id, baseVersion: ctx.note.version, attest: true });
                    if (r.conflict) {
                      setConfirm(false);
                      setConflict({ version: r.currentVersion ?? 0, note: r.currentNote ?? '' });
                      return;
                    }
                    setConfirm(false);
                    await load();
                    await onChanged();
                  }, 'Consultation finalised.')
                }
              >
                <L en="Finalise" hi="अंतिम करें" />
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
                <L en="Cancel" hi="रद्द करें" />
              </Button>
            </div>
          </div>
        )}
        {signed && !amend && (
          <Button
            variant="secondary"
            onClick={() => {
              setAmend(true);
              setText(ctx.note.body);
              setReason('');
            }}
          >
            <L en="Amend this record…" hi="इस रिकॉर्ड में संशोधन करें…" />
          </Button>
        )}
        {signed && amend && (
          <div className="ops-item stack" role="dialog" aria-modal="true" aria-label="Amend record">
            <h3>
              <L en="Amend the finalised record" hi="अंतिम रिकॉर्ड में संशोधन करें" />
            </h3>
            <Notice tone="warning">
              <L
                en="The original signed text is kept. Your amendment is saved as a new signed version with your reason. It does not extend access to this chart."
                hi="मूल हस्ताक्षरित पाठ सुरक्षित रहेगा। आपका संशोधन कारण सहित नए हस्ताक्षरित संस्करण के रूप में सहेजा जाएगा। इससे चार्ट की पहुँच नहीं बढ़ती।"
              />
            </Notice>
            <Field label="Reason for amendment (required)">
              <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Amended note">
              <textarea rows={8} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="live-card-head">
              <Button
                disabled={busy || reason.trim().length < 3 || !text.trim() || text === ctx.note.body}
                onClick={() =>
                  void act(async () => {
                    const r = await v2<{
                      ok: boolean;
                      conflict?: boolean;
                      currentVersion?: number;
                      currentNote?: string;
                    }>('consult/amend', { id, reason, note: text, baseVersion: ctx.note.version });
                    if (r.conflict) {
                      setConflict({ version: r.currentVersion ?? 0, note: r.currentNote ?? '' });
                      return;
                    }
                    setAmend(false);
                    await load();
                  }, 'Amendment recorded.')
                }
              >
                <L en="Save amendment" hi="संशोधन सहेजें" />
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setAmend(false);
                  setText(ctx.note.body);
                }}
              >
                <L en="Cancel" hi="रद्द करें" />
              </Button>
            </div>
          </div>
        )}
        {err && <Alert>{err}</Alert>}
        {msg && <Notice tone="success">{msg}</Notice>}
      </Box>

      {ctx.versions.length > 1 && (
        <Box title={<L en="Version history" hi="संस्करण इतिहास" />}>
          {ctx.versions.map((v) => (
            <div className="ops-item" key={v.version}>
              <strong>
                v{v.version} · {v.author ?? ''} · {when(v.createdAt)}
              </strong>{' '}
              {v.amendsVersion ? (
                <Badge tone="amber">
                  <L en="Amendment of" hi="संशोधन:" /> v{v.amendsVersion}
                </Badge>
              ) : v.signedAt ? (
                <Badge tone="green">
                  <L en="Signed" hi="हस्ताक्षरित" />
                </Badge>
              ) : (
                <Badge>
                  <L en="Draft" hi="ड्राफ़्ट" />
                </Badge>
              )}
              {v.amendmentReason && (
                <p>
                  <L en="Reason" hi="कारण" />: {v.amendmentReason}
                </p>
              )}
              <pre className="ops-muted" style={{ whiteSpace: 'pre-wrap' }}>
                {v.body}
              </pre>
            </div>
          ))}
        </Box>
      )}
      <ClinicalLetters appointment={id} />
    </>
  );
}
