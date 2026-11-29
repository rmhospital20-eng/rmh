'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, L } from '@hms/ui';
import { Panel, useAction } from './shared';
import { v2 } from './v2-client';
import { when } from './client';
export function FamilyBookingGrants() {
  const [rows, setRows] = useState<
      {
        id: string;
        mrn: string;
        userId: string;
        relationship: string;
        expiresAt: string;
        revokedAt: string | null;
      }[]
    >([]),
    [mrn, setMrn] = useState(''),
    [userId, setUserId] = useState(''),
    [relationship, setRelationship] = useState(''),
    [reference, setReference] = useState(''),
    [days, setDays] = useState(30),
    [verified, setVerified] = useState(false);
  const a = useAction(),
    refresh = async () => setRows(await v2<typeof rows>('product/family-grants'));
  useEffect(() => {
    void a.run(refresh);
  }, []);
  return (
    <Panel title="Verified family booking authority">
      {a.feedback}
      <Notice>
        Booking-only authority for an already registered patient. Verify the representative's identity,
        adulthood and lawful authority independently. This never grants prescriptions, medical documents or
        clinical history. The account must have a verified mobile.
      </Notice>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!verified) return;
          void a.run(async () => {
            await v2('product/family-grant', { action: 'issue', mrn, userId, relationship, reference, days });
            setVerified(false);
            setReference('');
            await refresh();
          }, 'Scoped family booking authority recorded.');
        }}
      >
        <div className="form-row">
          <Field label="Exact patient MRN">
            <input required value={mrn} maxLength={40} onChange={(e) => setMrn(e.target.value)} />
          </Field>
          <Field label="Representative account verification reference">
            <input required value={userId} onChange={(e) => setUserId(e.target.value)} />
          </Field>
          <Field label="Relationship and authority">
            <input
              required
              minLength={3}
              maxLength={80}
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
            />
          </Field>
          <Field label="Verified authority evidence reference">
            <input
              required
              minLength={5}
              maxLength={200}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          <Field label="Expires after (days)">
            <input
              type="number"
              min={1}
              max={365}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </Field>
        </div>
        <label className="check-field">
          <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          <L
            en="I have verified identity and lawful authority through the approved hospital process."
            hi="मैंने स्वीकृत अस्पताल प्रक्रिया से पहचान और वैध अधिकार सत्यापित किए हैं।"
          />
        </label>
        <Button disabled={a.busy || !verified} type="submit">
          Issue booking-only authority
        </Button>
      </form>
      <div className="ops-items">
        {rows.map((r) => (
          <div className="ops-item" key={r.id}>
            <strong>{r.mrn}</strong> · {r.relationship}
            <p>{r.revokedAt ? 'Revoked' : `Expires ${when(r.expiresAt)}`}</p>
            {!r.revokedAt && (
              <Button
                disabled={a.busy}
                variant="danger"
                onClick={() =>
                  void a.run(async () => {
                    await v2('product/family-grant', { action: 'revoke', id: r.id });
                    await refresh();
                  }, 'Family booking authority revoked.')
                }
              >
                Revoke authority
              </Button>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}
