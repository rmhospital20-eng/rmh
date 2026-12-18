'use client';
import { useState } from 'react';
import { Button, Notice, L } from '@hms/ui';
import { rupees } from './client';
import { v2 } from './v2-client';
import { useAction } from './shared';
import { DoctorRow } from './opd-shared';
/* ------------------------------------------------------------------------------------------------ paid transfer */
export type TransferQuote = {
  eligible: boolean;
  reason: string | null;
  receivedPaise: number;
  newFeePaise: number;
  carriedPaise: number;
  additionalDuePaise: number;
  refundDuePaise: number;
  doctor: string;
};
export const transferWhy: Record<string, string> = {
  visit_started: 'The consultation has started.',
  unpaid: 'The visit is unpaid: use the ordinary transfer.',
  balance_due: 'The invoice still has a balance.',
  doctor_unavailable: 'That doctor is not available now.',
  capacity: 'That doctor has reached the limit for today.',
  same_doctor: 'Choose a different doctor.',
  not_found: 'That doctor is not available at this branch.',
};
export function PaidTransfer({
  appointmentId,
  currentDoctor,
  doctors,
  onDone,
}: {
  appointmentId: string;
  currentDoctor: string;
  doctors: DoctorRow[];
  onDone: () => Promise<void>;
}) {
  const [target, setTarget] = useState(''),
    [why, setWhy] = useState(''),
    [q, setQ] = useState<TransferQuote | null>(null);
  const a = useAction();
  return (
    <div className="stack">
      <p className="muted">
        <L en="Paid visit: the money stays on record. Billing approves the move and the difference in fee is shown first." />
      </p>
      <div className="queue-actions">
        <select
          aria-label="Move to doctor"
          value={target}
          onChange={(ev) => {
            setTarget(ev.target.value);
            setQ(null);
          }}
        >
          <option value="">
            <L en={'Move to…'} />
          </option>
          {doctors
            .filter((d) => d.id !== currentDoctor)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
        <Button
          variant="secondary"
          disabled={a.busy || !target}
          onClick={() =>
            void a.run(async () =>
              setQ(
                await v2<TransferQuote>(
                  `billing/transfer/quote?appointment=${appointmentId}&target=${target}`,
                ),
              ),
            )
          }
        >
          <L en="Check fees" />
        </Button>
      </div>
      {q && (
        <Notice tone={q.eligible ? 'info' : 'warning'}>
          {q.eligible
            ? `Paid ${rupees(q.receivedPaise)}; ${q.doctor} charges ${rupees(q.newFeePaise)}. ${q.additionalDuePaise > 0 ? 'Additional to collect: ' + rupees(q.additionalDuePaise) + '. ' : ''}${q.refundDuePaise > 0 ? 'Refund due after approval: ' + rupees(q.refundDuePaise) + '.' : ''}`
            : transferWhy[q.reason || ''] || 'This visit cannot be transferred.'}
        </Notice>
      )}
      {q?.eligible && (
        <div className="queue-actions">
          <input
            aria-label="Reason for the transfer"
            placeholder="Reason"
            maxLength={300}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
          <Button
            disabled={a.busy || why.trim().length < 3}
            onClick={() =>
              void a.run(async () => {
                await v2('billing/transfer/request', {
                  appointmentId,
                  targetDoctorId: target,
                  reason: why.trim(),
                });
                await onDone();
              }, 'Sent for billing approval.')
            }
          >
            <L en="Send for billing approval" />
          </Button>
        </div>
      )}
      {a.feedback}
    </div>
  );
}
