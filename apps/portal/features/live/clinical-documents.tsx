'use client';
import { useEffect, useState } from 'react';
import { Brand, Button, Field, Notice, L } from '@hms/ui';
import { v2 } from './v2-client';
import { Panel, useAction } from './shared';
import { when } from './client';
type Letter = {
  id: string;
  kind: string;
  title: string;
  recipient: string | null;
  body: string;
  doctor: string;
  registration: string | null;
  issuedAt: string;
  released: boolean;
  patient: string;
  mrn: string;
  reference: string;
  hospital: string;
  address: string | null;
  phone: string | null;
};
export function ClinicalLetters({
  appointment,
  patient = false,
}: {
  appointment?: string;
  patient?: boolean;
}) {
  const [rows, setRows] = useState<Letter[]>([]),
    [kind, setKind] = useState('referral'),
    [title, setTitle] = useState('Referral letter'),
    [recipient, setRecipient] = useState(''),
    [body, setBody] = useState(''),
    [release, setRelease] = useState(false),
    [selected, setSelected] = useState<Letter | null>(null),
    [confirm, setConfirm] = useState(false);
  const a = useAction();
  const refresh = async () =>
    setRows(await v2<Letter[]>(patient ? 'patient/letters' : `clinical/letters?appointment=${appointment}`));
  useEffect(() => {
    void a.run(refresh);
  }, [appointment, patient]);
  return (
    <Panel title={patient ? 'Released consultation documents' : 'Consultation summary and referral letters'}>
      {a.feedback}
      {!patient && (
        <form
          className="stack no-print"
          onSubmit={(e) => {
            e.preventDefault();
            if (!confirm) return;
            void a.run(async () => {
              await v2('product/letter/issue', { appointment, kind, title, recipient, body, release });
              setBody('');
              setConfirm(false);
              await refresh();
            }, 'Clinical document issued and preserved.');
          }}
        >
          <Notice>
            <L
              en={
                'Write only the information appropriate for this document. Internal notes are never copied automatically. Issued documents are immutable. Corrections require a new referenced document.'
              }
            />
          </Notice>
          <div className="form-row">
            <Field label="Document type">
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setTitle(e.target.value === 'referral' ? 'Referral letter' : 'Consultation summary');
                }}
              >
                <option value="referral">
                  <L en={'Referral letter'} />
                </option>
                <option value="consultation_summary">
                  <L en={'Consultation summary'} />
                </option>
              </select>
            </Field>
            <Field label="Title">
              <input required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Recipient (optional)">
              <input maxLength={200} value={recipient} onChange={(e) => setRecipient(e.target.value)} />
            </Field>
          </div>
          <Field label="Clinician-authored document text">
            <textarea
              required
              rows={8}
              minLength={10}
              maxLength={12000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <label className="check-field">
            <input type="checkbox" checked={release} onChange={(e) => setRelease(e.target.checked)} />
            Release this document to the patient's authorised account
          </label>
          <label className="check-field">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I have
            checked this document and authorise issuance as the treating clinician.
          </label>
          <Button type="submit" disabled={a.busy || !confirm || body.trim().length < 10}>
            <L en={'Issue document'} />
          </Button>
        </form>
      )}
      {!rows.length && (
        <p>
          <L en="No issued documents." hi="कोई दस्तावेज़ जारी नहीं हुआ है।" />
        </p>
      )}
      <div className="ops-items no-print">
        {rows.map((r) => (
          <div className="ops-item" key={r.id}>
            <strong>{r.title}</strong> · {when(r.issuedAt)}
            <p>
              {r.doctor} · {r.released ? 'Released to patient' : 'Internal document'}
            </p>
            <Button variant="secondary" onClick={() => setSelected(r)}>
              <L en={'Open printable document'} />
            </Button>
          </div>
        ))}
      </div>
      {selected && (
        <section className="print-host">
          <div className="live-actions no-print">
            <Button onClick={() => window.print()}>
              <L en={'Print / save as PDF'} />
            </Button>
            <Button variant="secondary" onClick={() => setSelected(null)}>
              <L en={'Close document'} />
            </Button>
          </div>
          <article className="print-sheet clinical-letter">
            <header className="print-head">
              <Brand />
              <div>
                <h2>{selected.hospital}</h2>
                <p>{selected.address}</p>
                <p>{selected.phone}</p>
              </div>
            </header>
            <h1>{selected.title}</h1>
            <p className="text-sm">
              Document {selected.id} · {when(selected.issuedAt)}
            </p>
            <dl className="live-dl">
              <dt>
                <L en={'Patient'} />
              </dt>
              <dd>
                {selected.patient} · {selected.mrn}
              </dd>
              <dt>
                <L en={'Appointment'} />
              </dt>
              <dd>{selected.reference}</dd>
              {selected.recipient && (
                <>
                  <dt>
                    <L en={'To'} />
                  </dt>
                  <dd>{selected.recipient}</dd>
                </>
              )}
            </dl>
            <div className="clinical-letter-body">
              {selected.body.split(/\n\s*\n/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            <footer>
              <strong>{selected.doctor}</strong>
              <p>Medical registration: {selected.registration || 'Not recorded'}</p>
              <p className="text-sm">
                <L
                  en={
                    "Authenticated clinician attestation. Follow the hospital's approved signing procedure."
                  }
                />
              </p>
            </footer>
          </article>
        </section>
      )}
    </Panel>
  );
}
