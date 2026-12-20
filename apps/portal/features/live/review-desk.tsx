'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { when, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { Pager, usePaged } from './pager';
/* ------------------------------------------------------------------------------------------------ review desk */
export type Review = {
  id: string;
  status: string;
  reason: string;
  decidedAt: string;
  mrn: string;
  name: string;
  candidates: { mrn: string; name: string }[] | null;
};
export type Followup = {
  id: string;
  kind: string;
  createdAt: string;
  followupAt: string | null;
  followupNote: string | null;
  mrn: string;
  name: string;
  phone: string | null;
  prescriptionVersion: number;
};
export function ReviewDesk() {
  const [reviews, setReviews] = useState<Review[]>([]),
    [follow, setFollow] = useState<Followup[]>([]),
    [note, setNote] = useState<Record<string, string>>({});
  const a = useAction();
  const pagedReviews = usePaged(reviews);
  const pagedFollow = usePaged(follow);
  const load = async () => {
    const [r, f] = await Promise.all([
      v2<Review[]>('patients/duplicates').catch(() => [] as Review[]),
      v2<Followup[]>('notices/followups').catch(() => [] as Followup[]),
    ]);
    setReviews(r);
    setFollow(f);
  };
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <div className="stack">
      <Panel title="Prescription corrections not yet acknowledged">
        <p>
          <L en="These patients have not opened a correction notice for 24 hours or more. Contact them and record what you did. External messages follow each patient's own preferences." />
        </p>
        {!follow.length && (
          <Notice>
            <L en={'No unacknowledged corrections.'} />
          </Notice>
        )}
        <div className="ops-items">
          {pagedFollow.rows.map((f) => (
            <div key={f.id} className="ops-item">
              <strong>{f.name}</strong> <span className="muted">{f.mrn}</span>
              <p>
                {human(f.kind)} · prescription v{f.prescriptionVersion} · {when(f.createdAt)} ·{' '}
                {f.phone || 'No phone on file'}
              </p>
              {f.followupAt ? (
                <p>
                  <Badge tone="green">
                    <L en={'Followed up'} />
                  </Badge>{' '}
                  {f.followupNote} ({when(f.followupAt)})
                </p>
              ) : (
                <div className="queue-actions">
                  <Field label="What was done">
                    <input
                      maxLength={300}
                      value={note[f.id] || ''}
                      onChange={(e) => setNote({ ...note, [f.id]: e.target.value })}
                    />
                  </Field>
                  <Button
                    variant="secondary"
                    disabled={a.busy || (note[f.id] || '').trim().length < 3}
                    onClick={() =>
                      void a.run(async () => {
                        await v2('notices/followup', { id: f.id, note: note[f.id].trim() });
                        await load();
                      }, 'Follow-up recorded.')
                    }
                  >
                    <L en="Record follow-up" />
                  </Button>
                </div>
              )}
            </div>
          ))}
          <Pager {...pagedFollow.pager} />
        </div>
      </Panel>
      <Panel title="Possible duplicate patients">
        <p>
          <L en="Registrations where staff decided the person is different from a similar record. Nothing is merged automatically." />
        </p>
        {!reviews.length && (
          <Notice>
            <L en={'No duplicate decisions to review.'} />
          </Notice>
        )}
        <div className="ops-items">
          {pagedReviews.rows.map((r) => (
            <div key={r.id} className="ops-item">
              <strong>{r.name}</strong> <span className="muted">{r.mrn}</span>
              <p>Similar to: {(r.candidates || []).map((c) => `${c.name} (${c.mrn})`).join(', ') || '—'}</p>
              <p className="muted">
                Reason given: {r.reason} · {when(r.decidedAt)}
              </p>
              {r.status === 'open' ? (
                <Button
                  variant="secondary"
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      await v2('patients/duplicates/close', { id: r.id });
                      await load();
                    }, 'Marked as reviewed.')
                  }
                >
                  <L en="Mark reviewed" />
                </Button>
              ) : (
                <Badge tone="green">
                  <L en={'Reviewed'} />
                </Badge>
              )}
            </div>
          ))}
          <Pager {...pagedReviews.pager} />
        </div>
      </Panel>
      {a.feedback}
    </div>
  );
}
