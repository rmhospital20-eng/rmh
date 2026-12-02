'use client';

import { useState } from 'react';
import { Badge, Button, Field, L, Notice } from '@hms/ui';

type DemoRow = {
  id: string;
  title: string;
  subtitle: string;
  status: string;
  tone?: 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal';
  nextStatus?: string;
  actionLabel?: string;
};

type DemoModuleConfig = {
  title: string;
  description: string;
  addLabel?: string;
  addPlaceholder?: string;
  rows: DemoRow[];
};

const DEMO_MODULES: Record<string, DemoModuleConfig> = {
  opd: {
    title: 'OPD queue & tokens',
    description: 'Interactive staging preview for OPD token flow, check-in, and consultation handoff.',
    addLabel: 'Issue walk-in token',
    addPlaceholder: 'Patient name',
    rows: [
      { id: 'T-101', title: 'Token #101 · Aarav Verma', subtitle: 'Dr. Ananya Sharma · 09:30 AM', status: 'In consultation', tone: 'teal', nextStatus: 'Completed', actionLabel: 'Complete' },
      { id: 'T-102', title: 'Token #102 · Meera Devi', subtitle: 'Dr. Ananya Sharma · 09:45 AM', status: 'Checked in', tone: 'amber', nextStatus: 'In consultation', actionLabel: 'Call next' },
      { id: 'T-103', title: 'Token #103 · Rajesh Kumar', subtitle: 'Dr. Vikram Singh · 10:00 AM', status: 'Confirmed', tone: 'blue', nextStatus: 'Checked in', actionLabel: 'Check in' },
    ],
  },
  reception: {
    title: 'Reception desk',
    description: 'Register walk-in patients, verify arrival, and route to OPD queues.',
    addLabel: 'Quick register patient',
    addPlaceholder: 'Full name',
    rows: [
      { id: 'REC-1', title: 'Sunita Kumari · MRN-2041', subtitle: 'Walk-in · General Medicine', status: 'Waiting check-in', tone: 'amber', nextStatus: 'Checked in', actionLabel: 'Check in' },
      { id: 'REC-2', title: 'Mohan Lal · MRN-2042', subtitle: 'Follow-up · Cardiology', status: 'Checked in', tone: 'green', nextStatus: 'Completed', actionLabel: 'Mark done' },
    ],
  },
  reviews: {
    title: 'Reviews & follow-ups',
    description: 'Track scheduled follow-up visits and pending clinical review reminders.',
    addLabel: 'Schedule follow-up',
    addPlaceholder: 'Patient & follow-up note',
    rows: [
      { id: 'REV-1', title: 'Kiran Patel · 7-day BP review', subtitle: 'Due today · Dr. Ananya Sharma', status: 'Pending', tone: 'amber', nextStatus: 'Scheduled', actionLabel: 'Confirm' },
      { id: 'REV-2', title: 'Deepak Joshi · Lab report review', subtitle: 'Due tomorrow · Dr. Vikram Singh', status: 'Scheduled', tone: 'blue', nextStatus: 'Completed', actionLabel: 'Complete' },
    ],
  },
  schedule: {
    title: 'Scheduling & capacity',
    description: 'Manage clinic session templates, slot durations, and daily booking capacity.',
    addLabel: 'Add session block',
    addPlaceholder: 'Session label (e.g. Evening OPD 4–7 PM)',
    rows: [
      { id: 'SCH-1', title: 'Morning OPD · 09:00 – 13:00', subtitle: '15 min slots · Max 16 patients', status: 'Active', tone: 'green', nextStatus: 'Paused', actionLabel: 'Toggle' },
      { id: 'SCH-2', title: 'Evening OPD · 16:00 – 19:00', subtitle: '15 min slots · Max 12 patients', status: 'Active', tone: 'green', nextStatus: 'Paused', actionLabel: 'Toggle' },
    ],
  },
  billing: {
    title: 'Billing & payments',
    description: 'Review consultation invoices, record counter collections, and process refunds.',
    addLabel: 'Create draft invoice',
    addPlaceholder: 'Patient name & service',
    rows: [
      { id: 'INV-301', title: 'INV-2026-0301 · Aarav Verma', subtitle: 'OPD Consultation · ₹500', status: 'Paid', tone: 'green', nextStatus: 'Refunded', actionLabel: 'Mark refunded' },
      { id: 'INV-302', title: 'INV-2026-0302 · Meera Devi', subtitle: 'OPD Consultation · ₹500', status: 'Unpaid', tone: 'amber', nextStatus: 'Paid', actionLabel: 'Collect payment' },
    ],
  },
  privacy: {
    title: 'Privacy & requests',
    description: 'Handle patient data access, export, and correction governance requests.',
    rows: [
      { id: 'PRV-1', title: 'Record export request · MRN-1988', subtitle: 'Submitted 2 hours ago', status: 'Pending review', tone: 'amber', nextStatus: 'Approved', actionLabel: 'Approve' },
      { id: 'PRV-2', title: 'Demographic correction · MRN-2010', subtitle: 'Submitted yesterday', status: 'Completed', tone: 'green' },
    ],
  },
  'notification-center': {
    title: 'Notification centre',
    description: 'Monitor SMS, email, and WhatsApp notification templates and delivery status.',
    rows: [
      { id: 'NTF-1', title: 'Appointment confirmation (EN/HI)', subtitle: 'Channel: WhatsApp & SMS', status: 'Delivered', tone: 'green', nextStatus: 'Queued', actionLabel: 'Re-queue test' },
      { id: 'NTF-2', title: 'Refund processed alert', subtitle: 'Channel: Email', status: 'Pending', tone: 'amber', nextStatus: 'Delivered', actionLabel: 'Send now' },
    ],
  },
  'operational-reports': {
    title: 'Operational reports',
    description: 'Daily OPD throughput, collection summaries, and appointment conversion metrics.',
    rows: [
      { id: 'RPT-1', title: 'Daily OPD Summary', subtitle: '24 appointments · 21 completed · ₹10,500 collected', status: 'Ready', tone: 'teal' },
      { id: 'RPT-2', title: 'Refund & Reconciliation Ledger', subtitle: '1 refund processed · ₹500', status: 'Ready', tone: 'teal' },
    ],
  },
  'hospital-structure': {
    title: 'Branches & departments',
    description: 'Manage active hospital branches, OPD rooms, and clinical departments.',
    addLabel: 'Add department',
    addPlaceholder: 'Department name',
    rows: [
      { id: 'BR-1', title: 'Main Branch (MAIN)', subtitle: 'Sasaram · Active', status: 'Active', tone: 'green' },
      { id: 'DEP-1', title: 'General Medicine & OPD', subtitle: 'Room 101–104', status: 'Active', tone: 'green', nextStatus: 'Inactive', actionLabel: 'Toggle' },
      { id: 'DEP-2', title: 'Cardiology & Diagnostics', subtitle: 'Room 201', status: 'Active', tone: 'green', nextStatus: 'Inactive', actionLabel: 'Toggle' },
    ],
  },
  'records-custodian': {
    title: 'Records custodian & family grants',
    description: 'Review clinical record custody attestations and authorized family booking grants.',
    rows: [
      { id: 'CUS-1', title: 'Family booking grant · Verma household', subtitle: '2 dependents linked', status: 'Active', tone: 'green', nextStatus: 'Revoked', actionLabel: 'Revoke' },
      { id: 'CUS-2', title: 'Record release attestation · MRN-2041', subtitle: 'Pending clinician sign-off', status: 'Pending', tone: 'amber', nextStatus: 'Verified', actionLabel: 'Verify' },
    ],
  },
  policies: {
    title: 'Policy management',
    description: 'Draft, review, and publish Privacy, Terms, and Refund policies.',
    rows: [
      { id: 'POL-1', title: 'Privacy Policy (v1.2)', subtitle: 'EN & HI', status: 'Published', tone: 'green', nextStatus: 'Draft', actionLabel: 'New draft' },
      { id: 'POL-2', title: 'Terms of Service (v1.1)', subtitle: 'EN & HI', status: 'Published', tone: 'green', nextStatus: 'Draft', actionLabel: 'New draft' },
      { id: 'POL-3', title: 'Cancellation & Refund Policy (v1.0)', subtitle: 'EN & HI', status: 'Published', tone: 'green', nextStatus: 'Draft', actionLabel: 'New draft' },
    ],
  },
  'hospital-public': {
    title: 'Public hospital information',
    description: 'Manage published hospital contact details, hours, and arrival instructions.',
    rows: [
      { id: 'PUB-1', title: 'Rajnish Memorial Hospital', subtitle: 'OPD Hours: Mon–Sat 09:00–19:00', status: 'Published', tone: 'green', nextStatus: 'Updated', actionLabel: 'Publish update' },
    ],
  },
  doctors: {
    title: 'Doctor profiles',
    description: 'Manage doctor directory profiles, registration numbers, and public visibility.',
    addLabel: 'Add doctor profile',
    addPlaceholder: 'Doctor name & specialty',
    rows: [
      { id: 'DOC-1', title: 'Dr. Ambedkar Ranjan', subtitle: 'General Medicine · Published', status: 'Published', tone: 'green', nextStatus: 'Hidden', actionLabel: 'Toggle' },
      { id: 'DOC-2', title: 'Dr. Ananya Sharma', subtitle: 'Internal Medicine · Published', status: 'Published', tone: 'green', nextStatus: 'Hidden', actionLabel: 'Toggle' },
    ],
  },
  'display-credentials': {
    title: 'Display access',
    description: 'Generate and revoke pairing codes for waiting-room display boards.',
    addLabel: 'Generate display token',
    addPlaceholder: 'Display screen label (e.g. Ground Floor Lobby)',
    rows: [
      { id: 'DSP-1', title: 'Ground Floor Waiting Area', subtitle: 'Paired · Token-only mode', status: 'Active', tone: 'green', nextStatus: 'Revoked', actionLabel: 'Revoke' },
    ],
  },
  'integration-status': {
    title: 'Integration readiness',
    description: 'Staging readiness status across database, auth, storage, and messaging.',
    rows: [
      { id: 'INT-1', title: 'Supabase Database & Migrations', subtitle: 'Migrations 001–045 applied', status: 'Ready', tone: 'green' },
      { id: 'INT-2', title: 'Staging Demo Mode', subtitle: 'Unlocked for E2E testing', status: 'Active', tone: 'teal' },
    ],
  },
};

export function DemoExtendedModule({ section }: { section: string }) {
  const config = DEMO_MODULES[section];
  const [rows, setRows] = useState<DemoRow[]>(config?.rows ?? []);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');

  if (!config) {
    return (
      <Notice>
        <L en={'Module unavailable.'} />
      </Notice>
    );
  }

  function advance(id: string) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id || !row.nextStatus) return row;
        return {
          ...row,
          status: row.nextStatus,
          tone: 'teal',
          nextStatus: row.status,
        };
      }),
    );
    setNotice('Staging preview state updated.');
  }

  function addItem(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setRows((prev) => [
      {
        id: `NEW-${prev.length + 1}`,
        title: text,
        subtitle: 'Added in staging preview',
        status: 'Active',
        tone: 'blue',
      },
      ...prev,
    ]);
    setDraft('');
    setNotice(`Added "${text}" in staging preview.`);
  }

  return (
    <section className="surface ops-panel stack">
      <div>
        <h2>
          <L en={config.title} />
        </h2>
        <p>{config.description}</p>
      </div>
      {notice && <Notice tone="success">{notice}</Notice>}
      {config.addLabel && (
        <form className="inline-form" onSubmit={addItem}>
          <Field label={config.addLabel}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={config.addPlaceholder || ''}
            />
          </Field>
          <Button type="submit">{config.addLabel}</Button>
        </form>
      )}
      <div className="stack">
        {rows.map((row) => (
          <div
            key={row.id}
            className="surface"
            style={{
              padding: '12px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>{row.title}</strong>
              <div style={{ fontSize: '0.9rem', opacity: 0.8 }}>{row.subtitle}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Badge tone={row.tone || 'neutral'}>{row.status}</Badge>
              {row.actionLabel && row.nextStatus && (
                <Button variant="secondary" onClick={() => advance(row.id)}>
                  {row.actionLabel}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
