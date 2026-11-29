'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, L } from '@hms/ui';
import { v2 } from './v2-client';
import { Panel, useAction } from './shared';
type Item = { id: string; name: string; active: boolean; code?: string; timezone?: string };
export function HospitalStructure() {
  const [data, setData] = useState<{ branches: Item[]; departments: Item[] }>({
      branches: [],
      departments: [],
    }),
    [kind, setKind] = useState<'branch' | 'department'>('department'),
    [id, setId] = useState<string | null>(null),
    [name, setName] = useState(''),
    [code, setCode] = useState(''),
    [timezone, setTimezone] = useState('Asia/Kolkata'),
    [active, setActive] = useState(true);
  const a = useAction(),
    refresh = async () => setData(await v2('product/structure'));
  useEffect(() => {
    void a.run(refresh);
  }, []);
  return (
    <Panel title="Branches and departments">
      {a.feedback}
      <Notice>
        Clinical history is retained when a department is inactive. Staff permissions remain branch scoped.
        You cannot deactivate the branch you are using or change its timezone across upcoming visits.
      </Notice>
      <div className="ops-items">
        {data[kind === 'branch' ? 'branches' : 'departments'].map((x) => (
          <div className="ops-item" key={x.id}>
            <strong>{x.name}</strong> · {x.active ? 'Active' : 'Inactive'}
            <Button
              variant="secondary"
              onClick={() => {
                setId(x.id);
                setName(x.name);
                setCode(x.code || '');
                setTimezone(x.timezone || 'Asia/Kolkata');
                setActive(x.active);
              }}
            >
              Edit
            </Button>
          </div>
        ))}
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run(async () => {
            await v2('product/structure', { id, kind, name, code, timezone, active });
            await refresh();
          }, 'Hospital structure saved.');
        }}
      >
        <div className="form-row">
          <Field label="Type">
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as typeof kind);
                setId(null);
                setName('');
                setCode('');
              }}
            >
              <option value="department">Department</option>
              <option value="branch">Branch</option>
            </select>
          </Field>
          <Field label="Name">
            <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {kind === 'branch' && (
            <>
              <Field label="Branch code">
                <input
                  required
                  pattern="[A-Z0-9-]{2,20}"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="Hospital timezone">
                <input required value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              </Field>
            </>
          )}
        </div>
        <label className="check-field">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <L en="Active" />
        </label>
        <div className="live-actions">
          <Button disabled={a.busy} type="submit">
            Save
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setId(null);
              setName('');
              setCode('');
              setActive(true);
            }}
          >
            New entry
          </Button>
        </div>
      </form>
    </Panel>
  );
}
