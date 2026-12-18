'use client';
import { useEffect, useState } from 'react';
import { Button, Field, Notice, Badge, L } from '@hms/ui';
import { rupees } from './client';
import { v2 } from './v2-client';
import { useAction, Panel } from './shared';
import { RefundTimingSettings } from './refund-timing-settings';
import { FinanceSettings, methods, toPaise } from './billing-shared';
export function FinanceSettingsTab() {
  const [f, setF] = useState<FinanceSettings | null>(null),
    [sv, setSv] = useState({ code: '', name: '', price: '' });
  const a = useAction();
  const load = async () => setF(await v2<FinanceSettings>('billing/finance'));
  useEffect(() => {
    void a.run(load);
  }, []);
  if (!f) return <Panel title="Finance settings">{a.feedback}</Panel>;
  const set = <K extends keyof FinanceSettings>(k: K, v: FinanceSettings[K]) => setF({ ...f, [k]: v });
  return (
    <div className="stack">
      <Panel title="Numbering, tax and refund settings">
        <Notice>
          <L
            en={
              'Number formats are provisional until the hospital&apos;s accountant approves them. GST is not assumed: nothing about GST is printed unless it is switched on here. Existing numbers are never changed.'
            }
          />
        </Notice>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('billing/finance/set', {
                fyStartMonth: f.fyStartMonth,
                numberScope: f.numberScope,
                invoicePrefix: f.invoicePrefix,
                receiptPrefix: f.receiptPrefix,
                creditNotePrefix: f.creditNotePrefix,
                gstRegistered: f.gstRegistered,
                gstin: f.gstRegistered ? f.gstin || '' : '',
                taxNote: f.taxNote || '',
                refundEtaMinDays: f.refundEtaMinDays,
                refundEtaMaxDays: f.refundEtaMaxDays,
                discountApprovalPaise: f.discountApprovalPaise,
                offlineMethods: f.offlineMethods,
                legalName: f.legalName || '',
                addressText: f.addressText || '',
                phone: f.phone || '',
                email: f.email || '',
              });
              await load();
            }, 'Settings saved.');
          }}
        >
          <div className="form-row">
            <Field label="Invoice prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.invoicePrefix}
                onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Receipt prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.receiptPrefix}
                onChange={(e) => set('receiptPrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Credit note prefix">
              <input
                pattern="[A-Z]{2,6}"
                value={f.creditNotePrefix}
                onChange={(e) => set('creditNotePrefix', e.target.value.toUpperCase())}
              />
            </Field>
            <Field label="Financial year starts in month">
              <input
                type="number"
                min={1}
                max={12}
                value={f.fyStartMonth}
                onChange={(e) => set('fyStartMonth', Number(e.target.value))}
              />
            </Field>
            <Field label="Numbering scope">
              <select value={f.numberScope} onChange={(e) => set('numberScope', e.target.value)}>
                <option value="organization">
                  <L en={'Whole hospital'} />
                </option>
                <option value="branch">
                  <L en={'Each branch'} />
                </option>
              </select>
            </Field>
          </div>
          <div className="form-row">
            <Field label="Legal name on documents">
              <input
                maxLength={150}
                value={f.legalName || ''}
                onChange={(e) => set('legalName', e.target.value)}
              />
            </Field>
            <Field label="Address on documents">
              <input
                maxLength={300}
                value={f.addressText || ''}
                onChange={(e) => set('addressText', e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <input maxLength={30} value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="E-mail">
              <input maxLength={120} value={f.email || ''} onChange={(e) => set('email', e.target.value)} />
            </Field>
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              checked={f.gstRegistered}
              onChange={(e) => set('gstRegistered', e.target.checked)}
            />{' '}
            <L en="The hospital is registered for GST" />
          </label>
          {f.gstRegistered && (
            <div className="form-row">
              <Field label="GSTIN">
                <input maxLength={20} value={f.gstin || ''} onChange={(e) => set('gstin', e.target.value)} />
              </Field>
              <Field label="Tax note on documents">
                <input
                  maxLength={300}
                  value={f.taxNote || ''}
                  onChange={(e) => set('taxNote', e.target.value)}
                />
              </Field>
            </div>
          )}
          <div className="form-row">
            <Field label="Refund estimate from (working days)">
              <input
                type="number"
                min={0}
                max={60}
                value={f.refundEtaMinDays}
                onChange={(e) => set('refundEtaMinDays', Number(e.target.value))}
              />
            </Field>
            <Field label="Refund estimate to (working days)">
              <input
                type="number"
                min={0}
                max={60}
                value={f.refundEtaMaxDays}
                onChange={(e) => set('refundEtaMaxDays', Number(e.target.value))}
              />
            </Field>
            <Field label="Discount needing an approver above (₹)">
              <input
                type="number"
                min={0}
                step="0.01"
                value={f.discountApprovalPaise / 100}
                onChange={(e) => set('discountApprovalPaise', toPaise(e.target.value))}
              />
            </Field>
          </div>
          <fieldset>
            <legend>
              <L en="Payment methods staff may record" />
            </legend>
            {methods.map(([k, t]) => (
              <label key={k} className="check-field">
                <input
                  type="checkbox"
                  checked={f.offlineMethods.includes(k)}
                  onChange={(e) =>
                    set(
                      'offlineMethods',
                      e.target.checked ? [...f.offlineMethods, k] : f.offlineMethods.filter((x) => x !== k),
                    )
                  }
                />{' '}
                {t}
              </label>
            ))}
          </fieldset>
          <Button type="submit" disabled={a.busy}>
            <L en={'Save settings'} />
          </Button>
        </form>
      </Panel>
      <RefundTimingSettings />
      <Panel title="Service charges">
        <div className="ops-items">
          {f.services.map((s) => (
            <div key={s.id} className="ops-item">
              {s.code} · {s.name} · {rupees(s.pricePaise)}{' '}
              {!s.active && (
                <Badge tone="neutral">
                  <L en={'Inactive'} />
                </Badge>
              )}{' '}
              <Button
                variant="ghost"
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    await v2('billing/service/save', {
                      id: s.id,
                      code: s.code,
                      name: s.name,
                      pricePaise: s.pricePaise,
                      active: !s.active,
                    });
                    await load();
                  })
                }
              >
                {s.active ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          ))}
        </div>
        <form
          className="queue-controls"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              await v2('billing/service/save', {
                id: null,
                code: sv.code,
                name: sv.name,
                pricePaise: toPaise(sv.price),
                active: true,
              });
              setSv({ code: '', name: '', price: '' });
              await load();
            }, 'Service added.');
          }}
        >
          <Field label="Code">
            <input
              required
              pattern="[A-Za-z0-9_-]{2,20}"
              value={sv.code}
              onChange={(e) => setSv({ ...sv, code: e.target.value })}
            />
          </Field>
          <Field label="Name">
            <input
              required
              minLength={2}
              maxLength={100}
              value={sv.name}
              onChange={(e) => setSv({ ...sv, name: e.target.value })}
            />
          </Field>
          <Field label="Price (₹)">
            <input
              required
              type="number"
              min="0"
              step="0.01"
              value={sv.price}
              onChange={(e) => setSv({ ...sv, price: e.target.value })}
            />
          </Field>
          <Button type="submit" disabled={a.busy}>
            <L en={'Add service'} />
          </Button>
        </form>
        {a.feedback}
      </Panel>
    </div>
  );
}
