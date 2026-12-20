'use client';
import { HospitalStructure } from './structure';
import { FamilyBookingGrants } from './family-grants';
import { PatientNotifications } from './patient-notifications';
import { PatientOverview } from './patient-overview';
import { ClinicalLetters } from './clinical-documents';
import {
  PolicyManagement,
  HospitalPublicSettings,
  DoctorManagement,
  DisplayCredentials,
  IntegrationStatus,
  RecordsCustodian,
} from './product';
import { useEffect, useState } from 'react';
import { Brand, Button, Notice, Badge, L } from '@hms/ui';
import { when, rupees, human } from './client';
import { PatientTimeline, PrescriptionRegister, CancellationPolicySettings } from './patient-history';
import { v2 } from './v2-client';
import type { StaffContext } from '../../lib/server/supabase';
import type { Role } from '@hms/types';
import { navFor } from '../../lib/workspace-nav';
import { WorkspaceShell } from './shell';
import { RxStatusBadge } from './consultation';
import { OpdBoard } from './opd-board';
import { ReceptionDesk } from './reception-desk';
import { ReviewDesk } from './review-desk';
import { ScheduleAdmin } from './schedule-admin';
import { BillingDesk, MyBills } from './billing';
import { PrivacyCenter } from './privacy-center';
import { PrivacyAdmin } from './privacy-admin';
import { NotificationCenter } from './notification-center';
import { ReportsCenter } from './reports-center';
import { Rx, useAction, Panel } from './extended-shared';
import { PrintPrescription, Documents, CarePanel } from './care-panel';
import { Leaves, Reports, Notifications, Inquiries, PatientEdit } from './staff-admin';
import { Team } from './team-admin';
export function ExtendedPanel({
  section,
  role = 'staff',
  permissions = [],
  mfaRequired = true,
}: {
  section: string;
  role?: Role;
  permissions?: string[];
  mfaRequired?: boolean;
}) {
  switch (section) {
    case 'hospital-structure':
      return <HospitalStructure />;
    case 'records-custodian':
      return (
        <>
          <RecordsCustodian />
          <FamilyBookingGrants />
        </>
      );
    case 'policies':
      return <PolicyManagement permissions={permissions} />;
    case 'hospital-public':
      return <HospitalPublicSettings permissions={permissions} />;
    case 'doctors':
      return <DoctorManagement />;
    case 'display-credentials':
      return <DisplayCredentials />;
    case 'integration-status':
      return <IntegrationStatus />;
    case 'reception':
      return <ReceptionDesk />;
    case 'billing':
      return <BillingDesk role={role === 'admin' ? 'admin' : 'staff'} />;
    case 'privacy':
      return <PrivacyAdmin />;
    case 'notification-center':
      return <NotificationCenter />;
    case 'operational-reports':
      return <ReportsCenter role={role === 'admin' ? 'admin' : role === 'doctor' ? 'doctor' : 'staff'} />;
    case 'waiting-room':
      return (
        <section className="surface ops-panel stack">
          <h2>
            <L en="Waiting-room display" />
          </h2>
          <p>
            <L en="A full-screen board for the waiting area. It shows only token numbers, the doctor or room and the queue state: no names, MRNs or medical information. Pair it using a separate, revocable display credential." />
          </p>
          <Button href="/display">
            <L en={'Open the display'} />
          </Button>
          <Button href={`/${role}/display-credentials`} variant="secondary">
            <L en={'Manage display access'} />
          </Button>
        </section>
      );
    case 'reviews':
      return <ReviewDesk />;
    case 'schedule':
      return <ScheduleAdmin />;
    case 'history':
      return <PatientTimeline />;
    case 'prescription-register':
      return <PrescriptionRegister />;
    case 'cancellation-policy':
      return <CancellationPolicySettings />;
    case 'care':
      return <CarePanel />;
    case 'opd':
      return <OpdBoard role={role === 'doctor' || role === 'admin' ? role : 'staff'} />;
    case 'leave':
      return <Leaves />;
    case 'analytics':
      return <Reports />;
    case 'team-management':
      return <Team mfaRequired={mfaRequired} />;
    case 'communications':
      return <Notifications />;
    case 'inquiries':
      return <Inquiries />;
    case 'patient-edit':
      return <PatientEdit />;
    default:
      return (
        <Notice>
          <L en={'Module unavailable.'} />
        </Notice>
      );
  }
}
export function ExtendedWorkspace({
  section,
  role,
  context,
}: {
  section: string;
  role: Role;
  context?: StaffContext;
}) {
  const nav = navFor(role, (p) => !!context?.permissions.includes(p));
  const allowed = nav.some((n) => n.id === section);
  return (
    <WorkspaceShell
      role={role}
      current={section}
      nav={nav}
      context={context}
      title={allowed ? undefined : 'Restricted module'}
    >
      {allowed ? (
        <ExtendedPanel
          section={section}
          role={role}
          permissions={context?.permissions}
          mfaRequired={context?.mfaRequired !== false}
        />
      ) : (
        <Notice tone="warning">
          <L en={'Access not permitted.'} />
        </Notice>
      )}
    </WorkspaceShell>
  );
}
export function PatientRecords() {
  const [records, setRecords] = useState<{
      profile: { name: string; mrn: string; birthDate: string | null } | null;
      prescriptions: Rx[];
      notices?: {
        id: string;
        kind: string;
        createdAt: string;
        acknowledgedAt: string | null;
        prescriptionVersion: number;
        replacementVersion: number | null;
        doctor: string | null;
      }[];
      invoices: {
        invoice_number: string;
        reference: string;
        status: string;
        total_paise: number;
        issued_at: string;
      }[];
    } | null>(null),
    [prefs, setPrefs] = useState<Record<string, boolean>>({}),
    [rx, setRx] = useState<Rx | null>(null);
  const a = useAction();
  useEffect(() => {
    void a.run(async () => {
      const r = await v2<NonNullable<typeof records>>('patient/records');
      setRecords(r);
      if (r.profile) setPrefs(await v2('patient/preferences'));
    });
  }, []);
  return (
    <main id="main" className="booking-container stack">
      <div className="live-card-head">
        <Brand href="/login" sub="Patient services" />
        <a href="/my-bookings">
          <L en="My appointments" />
        </a>
      </div>
      <h1>
        <L en="My health records" />
      </h1>
      {a.feedback}
      {records && !records.profile ? (
        <Notice>
          <L en={'Verify your phone and book a visit before using patient records.'} />
        </Notice>
      ) : (
        records && (
          <>
            {!!records.notices?.length && (
              <section className="surface ops-panel stack" aria-label="Prescription corrections">
                <h2>
                  <L en="Prescription corrections" />
                </h2>
                <p>
                  <L en="Your doctor has corrected a prescription. Do not follow a prescription that is shown as withdrawn or replaced." />
                </p>
                {records.notices.map((n) => (
                  <div key={n.id} className="ops-item">
                    <Badge tone={n.acknowledgedAt ? 'green' : 'amber'}>
                      {n.kind === 'prescription_replaced' ? 'Replaced' : 'Withdrawn'}
                    </Badge>
                    <p>
                      {n.kind === 'prescription_replaced'
                        ? `Prescription version ${n.prescriptionVersion} was replaced by version ${n.replacementVersion ?? ''}.`
                        : `Prescription version ${n.prescriptionVersion} was withdrawn.`}{' '}
                      {n.doctor ? `Doctor: ${n.doctor}. ` : ''}
                      {when(n.createdAt)}
                    </p>
                    {!n.acknowledgedAt && (
                      <Button
                        variant="secondary"
                        disabled={a.busy}
                        onClick={() =>
                          void a.run(async () => {
                            await v2('patient/notice/ack', { id: n.id });
                            setRecords(
                              (r) =>
                                r && {
                                  ...r,
                                  notices: r.notices?.map((x) =>
                                    x.id === n.id ? { ...x, acknowledgedAt: new Date().toISOString() } : x,
                                  ),
                                },
                            );
                          }, 'Thank you. The correction is marked as read.')
                        }
                      >
                        <L en="I have read this" />
                      </Button>
                    )}
                  </div>
                ))}
              </section>
            )}
            <PatientOverview />
            <Panel title="My profile">
              <h3>{records.profile?.name}</h3>
              <p>{records.profile?.mrn}</p>
              <p>
                <L en={'Request identity corrections through hospital reception.'} />
              </p>
              <Button href="/my-bookings">
                <L en="View appointments" />
              </Button>
            </Panel>
            <Panel title="Released prescriptions">
              {records.prescriptions.map((r) => (
                <div className="ops-item live-card-head" key={r.id}>
                  <span>
                    {r.doctor} · version {r.version} · <RxStatusBadge rx={r} all={records.prescriptions} />
                  </span>
                  <Button variant="secondary" onClick={() => setRx(r)}>
                    <L en="View prescription" />
                  </Button>
                </div>
              ))}
              {rx && <PrintPrescription rx={rx} />}
            </Panel>
            <Panel title="Invoices">
              {records.invoices.map((i) => (
                <div className="ops-item" key={i.invoice_number}>
                  <strong>{i.invoice_number}</strong>
                  <p>
                    {rupees(i.total_paise)} · {human(i.status)}
                  </p>
                  <p>{i.reference}</p>
                </div>
              ))}
            </Panel>
            <Documents patient />
            <MyBills />
            <PatientNotifications />
            <ClinicalLetters patient />
            <PrivacyCenter />
            <Panel title="Communication preferences">
              <p>
                <L
                  en={
                    'Opt in to generic appointment updates. Only verified contact channels are eligible; no marketing consent is implied.'
                  }
                />
              </p>
              {['whatsapp', 'sms', 'email'].map((channel) => (
                <label key={channel} className="check-field">
                  <input
                    type="checkbox"
                    disabled={a.busy}
                    checked={!!prefs[channel]}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      void a.run(
                        async () => setPrefs(await v2('patient/preferences', { channel, enabled })),
                        'Preference updated.',
                      );
                    }}
                  />
                  {human(channel)}
                </label>
              ))}
            </Panel>
          </>
        )
      )}
    </main>
  );
}
