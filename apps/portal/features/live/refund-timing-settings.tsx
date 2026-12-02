'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, L } from '@hms/ui';
import { Panel, useAction } from './shared';
import { v2 } from './v2-client';
type Timing = {
  version: string | null;
  minDays: number | null;
  maxDays: number | null;
  policyId: string | null;
  policyVersion: string | null;
  approved: boolean;
  reference: string | null;
  approvedAt: string | null;
};
export function RefundTimingSettings() {
  const [data, setData] = useState<Timing | null>(null),
    [reference, setReference] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [loadError, setLoadError] = useState(''),
    a = useAction();
  const load = async () => {
    setData(await v2<Timing>('billing/refund-timing'));
    setLoadError('');
    setConfirmed(false);
  };
  useEffect(() => {
    let active = true;
    void v2<Timing>('billing/refund-timing')
      .then((next) => {
        if (active) setData(next);
      })
      .catch((error) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load refund timing.');
      });
    return () => {
      active = false;
    };
  }, []);
  const save = (withdraw = false) =>
    void a.run(async () => {
      if (!data?.version) return;
      await v2('billing/refund-timing', {
        expected: data.version,
        policyId: withdraw ? null : data.policyId,
        reference: withdraw ? '' : reference,
        confirm: !withdraw && confirmed,
      });
      await load();
    }, 'Refund timing reference updated.');
  return (
    <Panel title="Patient refund timing">
      {a.feedback}
      {loadError && (
        <p role="alert" className="form-error">
          {loadError}
        </p>
      )}
      <Notice>
        <L en="Saving finance settings does not approve a patient-facing estimate. Link the saved timing to the current published refund policy only after checking that it supports those working days after initiation. A provider's processed status is not proof of bank credit." />
      </Notice>
      {data && (
        <>
          <p>
            <L en="Saved working-day range" />: {data.minDays ?? '—'}–{data.maxDays ?? '—'} ·{' '}
            <L en="Current refund policy" />: {data.policyVersion || 'Not published'}
          </p>
          <p>
            <L
              en={
                data.approved
                  ? 'A policy-backed estimate can be shown to patients.'
                  : 'No approved timing estimate is shown to patients.'
              }
            />
          </p>
          {data.reference && (
            <p>
              <L en="Recorded reference" />: {data.reference}
            </p>
          )}
          <Field label="Approval reference (no patient or sensitive evidence)">
            <input value={reference} maxLength={300} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <label className="check-field">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <L en="The published refund policy supports the saved working-day estimate after initiation; bank-credit timing is not guaranteed." />
          </label>
          <div className="live-actions">
            <Button
              disabled={
                a.busy || !data.version || !data.policyId || !confirmed || reference.trim().length < 5
              }
              onClick={() => save()}
            >
              Record policy reference
            </Button>
            <Button
              variant="secondary"
              disabled={a.busy || !data.version || !data.approved}
              onClick={() => save(true)}
            >
              Withdraw estimate
            </Button>
            <Button variant="secondary" disabled={a.busy} onClick={() => void a.run(load)}>
              Refresh saved settings
            </Button>
          </div>
        </>
      )}
    </Panel>
  );
}
