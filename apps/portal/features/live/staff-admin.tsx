'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { api, localDay, when, rupees, human } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './extended-shared';
import { Pager, usePaged } from './pager';
export function Leaves() {
  const [data, setData] = useState<{
      doctors: { id: string; name: string }[];
      leaves: { id: string; doctor: string; starts_at: string; ends_at: string }[];
    }>({ doctors: [], leaves: [] }),
    [doctor, setDoctor] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState('');
  const a = useAction();
  const load = async () => setData(await v2('leaves'));
  useEffect(() => {
    void a.run(load);
  }, []);
  const pagedLeaves = usePaged(data.leaves);
  const asIST = (s: string) => new Date(s + ':00+05:30').toISOString();
  return (
    <Panel title="Doctor leave calendar">
      <Notice>
        <L
          en={
            'Times are in IST. Existing confirmed or held appointments must be moved or cancelled before leave is added.'
          }
        />
      </Notice>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await v2('leaves', { doctorId: doctor, start: asIST(start), end: asIST(end) });
            await load();
            setStart('');
            setEnd('');
          }, 'Leave saved.');
        }}
      >
        <Field label="Doctor">
          <select required value={doctor} onChange={(e) => setDoctor(e.target.value)}>
            <option value="">
              <L en={'Choose doctor'} />
            </option>
            {data.doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="From (IST)">
            <input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Until (IST)">
            <input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <Button type="submit" disabled={a.busy || !doctor || !start || !end || start >= end}>
          <L en={'Block availability'} />
        </Button>
      </form>
      {pagedLeaves.rows.map((l) => (
        <div className="ops-item" key={l.id}>
          <strong>{l.doctor}</strong>
          <p>
            {when(l.starts_at)} – {when(l.ends_at)}
          </p>
        </div>
      ))}
      <Pager {...pagedLeaves.pager} />
      {a.feedback}
    </Panel>
  );
}
export function Reports() {
  const [from, setFrom] = useState(localDay().slice(0, 8) + '01'),
    [to, setTo] = useState(localDay),
    [data, setData] = useState<{
      visits: {
        day: string;
        visits: number;
        completed: number;
        cancelled: number;
        no_show: number;
        online: number;
      }[];
      collections: { method: string; total: number; transactions: number }[];
      refundPaise: number;
    } | null>(null);
  const a = useAction();
  const load = async () => setData(await v2(`reports?from=${from}&to=${to}`));
  useEffect(() => {
    void a.run(load);
  }, []);
  const pagedVisits = usePaged(data?.visits ?? []);
  const total = data?.collections.reduce((s, c) => s + Number(c.total), 0) || 0;
  const exportCSV = () => {
    if (!data) return;
    const csv = [
      'day,visits,completed,cancelled,no_show,online',
      ...data.visits.map((v) => [v.day, v.visits, v.completed, v.cancelled, v.no_show, v.online].join(',')),
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'appointment-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <Panel title="Operational report">
        <div className="form-grid">
          <Field label="From">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <Button disabled={a.busy || from > to} onClick={() => void a.run(load)}>
          <L en={'Apply date range'} />
        </Button>
        {a.feedback}
      </Panel>
      {data && (
        <>
          <div className="live-kpis">
            {[
              ['Appointments', data.visits.reduce((n, v) => n + Number(v.visits), 0)],
              ['Completed', data.visits.reduce((n, v) => n + Number(v.completed), 0)],
              ['Gross captured', rupees(total)],
              ['Refunds (request date)', rupees(data.refundPaise)],
            ].map(([t, v]) => (
              <div className="surface live-kpi" key={t}>
                <p>{t}</p>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <Panel title="Appointment trends">
            {pagedVisits.rows.map((v) => (
              <div className="ops-item" key={v.day}>
                <strong>{v.day}</strong>
                <p>
                  {v.visits} appointments · {v.completed} completed · {v.online} online
                </p>
                <progress
                  value={v.completed}
                  max={Math.max(1, v.visits)}
                  style={{ width: '100%', accentColor: '#017478' }}
                />
              </div>
            ))}
            <Pager {...pagedVisits.pager} />
            <Button variant="secondary" onClick={exportCSV}>
              <L en={'Export visits CSV'} />
            </Button>
          </Panel>
          <Panel title="Collections by method">
            {data.collections.map((c) => (
              <div className="ops-item live-card-head" key={c.method}>
                <span>
                  {human(c.method)} · {c.transactions} transactions
                </span>
                <strong>{rupees(c.total)}</strong>
              </div>
            ))}
            <Notice>
              <L
                en={
                  'Gross captured amounts are not bank settlements or accounting revenue. Refunds grouped by request date; reconcile with gateway statements.'
                }
              />
            </Notice>
          </Panel>
        </>
      )}
    </>
  );
}
export function Notifications() {
  const [rows, setRows] = useState<
    {
      channel: string;
      template_key: string;
      state: string;
      attempts: number;
      last_error_code: string | null;
      created_at: string;
    }[]
  >([]);
  const a = useAction();
  const load = async () => setRows(await v2('notifications'));
  const paged = usePaged(rows);
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <Panel title="Notification delivery queue">
      <Notice>
        <L
          en={
            'Provider acceptance is not confirmed delivery. Failed or ambiguous deliveries need review. No sensitive diagnosis or treatment is included in messages.'
          }
        />
      </Notice>
      <Button variant="secondary" onClick={() => void a.run(load)}>
        <L en="Refresh jobs" />
      </Button>
      {paged.rows.map((r, i) => (
        <div className="ops-item live-card-head" key={i}>
          <div>
            <strong>{human(r.template_key)}</strong>
            <p>
              {human(r.channel)} · {r.attempts} attempt(s) · {r.last_error_code || 'No error'}
            </p>
          </div>
          <Badge tone={r.state === 'sent' ? 'green' : r.state === 'dead_letter' ? 'amber' : 'neutral'}>
            {human(r.state)}
          </Badge>
        </div>
      ))}
      <Pager {...paged.pager} />
      {a.feedback}
    </Panel>
  );
}
export function Inquiries() {
  const [rows, setRows] = useState<
    { id: string; full_name: string; phone: string; category: string; state: string; created_at: string }[]
  >([]);
  const a = useAction();
  const load = async () => setRows(await v2('inquiries'));
  const paged = usePaged(rows);
  useEffect(() => {
    void a.run(load);
  }, []);
  return (
    <Panel title="Website callback requests">
      <Notice>
        <L
          en={
            'Only use contact details to respond to the requested inquiry. Do not solicit unrelated marketing.'
          }
        />
      </Notice>
      {paged.rows.map((r) => (
        <div className="ops-item stack" key={r.id}>
          <div className="live-card-head">
            <strong>{r.full_name}</strong>
            <Badge>{human(r.state)}</Badge>
          </div>
          <p>
            {r.phone} · {human(r.category)}
          </p>
          {r.state !== 'closed' && (
            <div className="live-actions">
              {['contacted', 'closed'].map((s) => (
                <Button
                  key={s}
                  variant="secondary"
                  disabled={a.busy}
                  onClick={() =>
                    void a.run(async () => {
                      setRows(await v2('inquiries', { id: r.id, state: s }));
                    }, 'Inquiry updated.')
                  }
                >
                  {human(s)}
                </Button>
              ))}
            </div>
          )}
        </div>
      ))}
      <Pager {...paged.pager} />
      {!rows.length && (
        <Notice>
          <L en={'No inquiries.'} />
        </Notice>
      )}
      {a.feedback}
    </Panel>
  );
}
export function PatientEdit() {
  const [q, setQ] = useState(''),
    [rows, setRows] = useState<{ id: string; name: string; mrn: string; birthDate: string | null }[]>([]),
    [id, setId] = useState(''),
    [name, setName] = useState(''),
    [birth, setBirth] = useState(''),
    [gender, setGender] = useState('');
  const a = useAction();
  return (
    <Panel title="Patient demographic corrections">
      <Notice>
        <L
          en={
            'Check the MRN and identity before changing demographics. Contact verification and record merges are intentionally separate.'
          }
        />
      </Notice>
      <Field label="Search by patient name / MRN">
        <input value={q} onChange={(e) => setQ(e.target.value)} />
      </Field>
      <Button
        variant="secondary"
        onClick={() =>
          void a.run(async () => setRows(await api('staff/patients?q=' + encodeURIComponent(q))))
        }
      >
        <L en="Search" />
      </Button>
      <Field label="Patient">
        <select
          value={id}
          onChange={(e) => {
            const row = rows.find((r) => r.id === e.target.value);
            setId(e.target.value);
            setName(row?.name || '');
            setBirth(row?.birthDate || '');
            setGender('');
          }}
        >
          <option value="">
            <L en={'Choose record'} />
          </option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.mrn}
            </option>
          ))}
        </select>
      </Field>
      {id && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('patient/edit', { id, name, birth: birth || null, gender: gender || null });
            }, 'Demographics saved.');
          }}
        >
          <Field label="Corrected name">
            <input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Birth date">
            <input type="date" max={localDay()} value={birth} onChange={(e) => setBirth(e.target.value)} />
          </Field>
          <Field label="Gender (optional)">
            <select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">
                <L en={'Not recorded'} />
              </option>
              {['female', 'male', 'other', 'not_disclosed'].map((g) => (
                <option key={g} value={g}>
                  {human(g)}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en="Save corrections" />
          </Button>
        </form>
      )}
      {a.feedback}
    </Panel>
  );
}
