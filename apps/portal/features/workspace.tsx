'use client';
import * as React from 'react';
import { Brand, Button, Icon, Avatar, Badge, Notice, Field, Empty, LanguageSwitch, L } from '@hms/ui';
import { ExtendedPanel } from './live/extended';
import { extendedNav } from '../lib/extended-nav';
import {
  doctors,
  articles,
  services,
  type Role,
  type Appointment,
  type Patient,
  type AppointmentStatus,
} from '@hms/types';
import { formatINR } from '@hms/validation';
import {
  initialAppointments,
  initialPatients,
  roleLabels,
  roleUsers,
  roleNav,
  demoUsers,
  permissionRows,
} from '../lib/demo';
type Modal = {
  kind:
    | 'appointment'
    | 'patient'
    | 'newAppointment'
    | 'newPatient'
    | 'consultation'
    | 'prescription'
    | 'payment'
    | 'content'
    | 'user';
  id?: string;
  title: string;
};
type State = {
  appointments: Appointment[];
  patients: Patient[];
  search: string;
  filter: string;
  menu: boolean;
  collapsed: boolean;
  modal: Modal | null;
  toast: string;
  notifications: boolean;
  profileMenu: boolean;
  activeQueue: number | null;
  draftName: string;
  draftDoctor: string;
  draftTime: string;
  draftDate: string;
  draftService: string;
  draftNote: string;
  draftDrug: string;
  draftStatus: string;
  draftAmount: string;
  draftContent: string;
  draftRole: string;
  draftName2: string;
  error: string;
  consults: { id: string; patient: string; status: string; note: string }[];
  prescriptions: { id: string; patient: string; status: string; item: string }[];
  audit: { event: string; actor: string; time: string }[];
  contentStates: Record<string, string>;
  staffStates: Record<string, string>;
  schedule: Record<string, { open: boolean; ranges: { start: string; end: string }[] }>;
  settings: { name: string; timezone: string; slot: string; email: boolean; sms: boolean };
};
const statusTone = (status: string): 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal' =>
  (
    ({
      Confirmed: 'blue',
      'Checked in': 'amber',
      'In consultation': 'teal',
      Completed: 'green',
      Cancelled: 'red',
      'No-show': 'neutral',
      Paid: 'green',
      Unpaid: 'amber',
      Refunded: 'neutral',
      Active: 'green',
      Inactive: 'neutral',
      Draft: 'amber',
      Published: 'green',
      Approved: 'teal',
      'Medical review': 'blue',
    }) as Record<string, 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal'>
  )[status] || 'neutral';
function Status({ value }: { value: string }) {
  return <Badge tone={statusTone(value)}>{value}</Badge>;
}
function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`surface work-card ${className}`}>
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
function Metric({
  label,
  value,
  icon,
  sub,
  tone = 'mint',
}: {
  label: string;
  value: string | number;
  icon: string;
  sub: string;
  tone?: string;
}) {
  return (
    <div className="surface metric">
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon metric-${tone}`}>
          <Icon name={icon} size={20} />
        </span>
      </div>
      <strong>{value}</strong>
      <small>{sub}</small>
    </div>
  );
}
function Table({
  headers,
  children,
  label,
}: {
  headers: string[];
  children: React.ReactNode;
  label: string;
}) {
  return (
    <div
      className="table-wrap"
      tabIndex={0}
      role="region"
      aria-label={`${label} table, scroll horizontally if needed`}
    >
      <table>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
function initials(s: string) {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}
const times = [
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '02:00 PM',
  '02:30 PM',
  '03:00 PM',
  '03:30 PM',
  '04:00 PM',
];
const businessHours = Array.from({ length: 33 }, (_, i) => {
  const totalMins = 6 * 60 + i * 30;
  const h24 = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
});
const dayNames: Record<string, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
  Sun: 'Sunday',
};
const sectionDescriptions: Record<string, string> = {
  dashboard: 'A clear view of your daily hospital operations.',
  appointments: 'Manage upcoming visits and track appointment status.',
  patients: 'Find and manage patient records.',
  consultations: 'Review assigned visits and draft consultation notes.',
  prescriptions: 'Review and manage prescription records.',
  schedule: 'Manage your weekly consultation availability.',
  queue: 'Track arrivals, waiting patients and active consultations.',
  billing: 'Review consultation invoices and outstanding amounts.',
  payments: 'Track collection and payment status.',
  doctors: 'Manage doctor directory and availability information.',
  staff: 'Review team memberships and role assignments.',
  roles: 'Review the permission model for each role.',
  finance: 'View revenue and collections.',
  reports: 'Explore operational metrics from sample data.',
  content: 'Review website publishing workflows.',
  audit: 'Inspect local demo activity events.',
  settings: 'Review configuration and preferences.',
};
export class Workspace extends React.Component<
  { role: Role; section: string; websiteUrl: string; extended?: boolean },
  State
> {
  state: State = {
    appointments: initialAppointments.map((a) => ({ ...a })),
    patients: initialPatients.map((p) => ({ ...p })),
    search: '',
    filter: 'All',
    menu: false,
    collapsed: false,
    modal: null,
    toast: '',
    notifications: false,
    profileMenu: false,
    activeQueue: null,
    draftName: '',
    draftDoctor: doctors[0].name,
    draftTime: times[0],
    draftDate: 'Today',
    draftService: 'General consultation',
    draftNote: '',
    draftDrug: '',
    draftStatus: 'Draft',
    draftAmount: '500',
    draftContent: '',
    draftRole: 'Receptionist',
    draftName2: '',
    error: '',
    consults: [
      {
        id: 'CON-1001',
        patient: 'Sample Patient A',
        status: 'Completed',
        note: 'Fictional consultation summary.',
      },
    ],
    prescriptions: [
      {
        id: 'RX-1001',
        patient: 'Sample Patient A',
        status: 'Draft',
        item: 'Demo item — not a medication order',
      },
    ],
    audit: [
      { event: 'Demo workspace opened', actor: 'System', time: 'Just now' },
      { event: 'Sample booking created', actor: 'Reception', time: 'Earlier today' },
    ],
    contentStates: {},
    staffStates: {},
    schedule: {
      Mon: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Tue: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Wed: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Thu: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Fri: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Sat: { open: true, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
      Sun: { open: false, ranges: [{ start: '09:00 AM', end: '04:00 PM' }] },
    },
    settings: { name: 'RM Hospital (demo)', timezone: 'Asia/Kolkata', slot: '30', email: true, sms: false },
  };
  modalRef: { current: HTMLDivElement | null } = { current: null };
  previousFocus: HTMLElement | null = null;
  profileWrapRef: { current: HTMLDivElement | null } = { current: null };
  notifWrapRef: { current: HTMLDivElement | null } = { current: null };
  handleDocumentClick = (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (this.state.profileMenu && this.profileWrapRef.current && !this.profileWrapRef.current.contains(target)) {
      this.setState({ profileMenu: false });
    }
    if (this.state.notifications && this.notifWrapRef.current && !this.notifWrapRef.current.contains(target)) {
      this.setState({ notifications: false });
    }
  };
  handleDocumentKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (this.state.profileMenu || this.state.notifications)) {
      this.setState({ profileMenu: false, notifications: false });
    }
  };
  componentDidMount() {
    document.addEventListener('mousedown', this.handleDocumentClick);
    document.addEventListener('keydown', this.handleDocumentKey);
  }
  componentWillUnmount() {
    document.removeEventListener('mousedown', this.handleDocumentClick);
    document.removeEventListener('keydown', this.handleDocumentKey);
  }
  componentDidUpdate(
    _p: Readonly<{ role: Role; section: string; websiteUrl: string }>,
    prev: Readonly<State>,
  ) {
    if (!prev.modal && this.state.modal) {
      this.previousFocus = document.activeElement as HTMLElement;
      this.modalRef.current?.focus();
    }
    if (prev.modal && !this.state.modal) this.previousFocus?.focus();
  }
  get role() {
    return this.props.role;
  }
  get scopedAppointments() {
    return this.role === 'doctor'
      ? this.state.appointments.filter((a) => a.doctor === doctors[0].name)
      : this.state.appointments;
  }
  get scopedPatients() {
    return this.role === 'doctor'
      ? this.state.patients.filter((p) => p.doctor === doctors[0].name)
      : this.state.patients;
  }
  link = (id: string) => `/${this.role}${id === 'dashboard' ? '' : `/${id}`}`;
  flash = (message: string) =>
    this.setState((s) => ({
      toast: message,
      audit: [{ event: message, actor: roleLabels[this.role], time: 'Just now' }, ...s.audit],
    }));
  open = (kind: Modal['kind'], title: string, id?: string) => {
    const a = this.state.appointments.find((x) => x.id === id),
      p = this.state.patients.find((x) => x.id === id);
    this.setState({
      modal: { kind, title, id },
      draftName: a?.patient || p?.name || 'Sample Patient I',
      draftDoctor: a?.doctor || doctors[0].name,
      draftTime: times[0],
      draftDate: 'Today',
      draftService: 'General consultation',
      draftNote: 'Fictional demo note — no clinical instruction.',
      draftDrug: 'Sample item (not a medicine)',
      draftStatus: this.state.contentStates[id || ''] || 'Draft',
      draftAmount: '500',
      draftContent: 'Sample content for review.',
      draftRole: 'Receptionist',
      draftName2: '',
      error: '',
    });
  };
  close = () => this.setState({ modal: null, error: '' });
  changeStatus = (id: string, status: AppointmentStatus) => {
    this.setState((s) => ({
      appointments: s.appointments.map((a) => (a.id === id ? { ...a, status } : a)),
      modal: null,
    }));
    this.flash(`Demo appointment ${id}: ${status.toLowerCase()}.`);
  };
  save = () => {
    const s = this.state,
      m = s.modal;
    if (!m) return;
    const fail = (error: string) => this.setState({ error });
    if (m.kind === 'newPatient') {
      if (!/^Sample Patient [A-Z][A-Z0-9 -]{0,20}$/i.test(s.draftName.trim()))
        return fail('Use a fictional name starting with Sample Patient.');
      if (s.patients.some((p) => p.name.toLowerCase() === s.draftName.trim().toLowerCase()))
        return fail('That sample patient already exists.');
      this.setState((x) => ({
        patients: [
          ...x.patients,
          {
            id: `MRN-${String(101 + x.patients.length).padStart(5, '0')}`,
            name: s.draftName.trim(),
            age: 30,
            gender: 'Not specified',
            lastVisit: 'No recent visit',
            doctor: s.draftDoctor,
          },
        ],
        modal: null,
      }));
      this.flash('Sample patient registered in this page only.');
    } else if (m.kind === 'newAppointment') {
      if (!s.patients.some((p) => p.name === s.draftName)) return fail('Select an existing sample patient.');
      if (
        s.appointments.some(
          (a) =>
            a.doctor === s.draftDoctor &&
            a.date === s.draftDate &&
            a.time === s.draftTime &&
            !['Cancelled', 'No-show'].includes(a.status),
        )
      )
        return fail('That doctor already has a sample appointment at this time.');
      this.setState((x) => ({
        appointments: [
          ...x.appointments,
          {
            id: `APT-${1001 + x.appointments.length}`,
            patient: s.draftName,
            initials: initials(s.draftName),
            doctor: s.draftDoctor,
            time: s.draftTime,
            date: s.draftDate,
            service: s.draftService,
            status: 'Confirmed',
            payment: 'Unpaid',
          },
        ],
        modal: null,
      }));
      this.flash('Sample appointment created in this page only.');
    } else if (m.kind === 'consultation') {
      if (this.role !== 'doctor') return;
      const a = this.scopedAppointments.find((x) => x.id === m.id);
      if (!a) return fail('No assigned appointment selected.');
      if (!s.draftNote.trim()) return fail('Choose the sample note.');
      this.setState((x) => ({
        consults: [
          ...x.consults,
          { id: `CON-${1001 + x.consults.length}`, patient: a.patient, status: 'Draft', note: s.draftNote },
        ],
        modal: null,
      }));
      this.flash('Demo consultation draft created.');
    } else if (m.kind === 'prescription') {
      if (this.role !== 'doctor') return;
      if (!this.scopedPatients.some((p) => p.name === s.draftName))
        return fail('Select an assigned sample patient.');
      this.setState((x) => ({
        prescriptions: [
          ...x.prescriptions,
          {
            id: `RX-${1001 + x.prescriptions.length}`,
            patient: s.draftName,
            status: 'Draft',
            item: s.draftDrug,
          },
        ],
        modal: null,
      }));
      this.flash('Sample prescription draft created. Not a medical order.');
    } else if (m.kind === 'payment') {
      if (this.role === 'doctor') return;
      const a = s.appointments.find((x) => x.id === m.id);
      if (!a || a.payment !== 'Unpaid') return fail('No unpaid sample invoice selected.');
      this.setState((x) => ({
        appointments: x.appointments.map((v) => (v.id === m.id ? { ...v, payment: 'Paid' } : v)),
        modal: null,
      }));
      this.flash('Simulated collection recorded. No money collected.');
    } else if (m.kind === 'content') {
      this.setState((x) => ({ contentStates: { ...x.contentStates, [m.id!]: s.draftStatus }, modal: null }));
      this.flash(`Demo content state changed to ${s.draftStatus}. Website not changed.`);
    } else if (m.kind === 'user') {
      this.setState((x) => ({ staffStates: { ...x.staffStates, [m.id!]: s.draftStatus }, modal: null }));
      this.flash(`Demo membership state updated to ${s.draftStatus}. No account changed.`);
    }
  };
  get selectedSection() {
    const found = roleNav[this.role].flatMap((g) => g.items).find((x) => x.id === this.props.section);
    if (found) return found;
    const ext = extendedNav.find((n) => n.id === this.props.section);
    return ext ? { id: ext.id, label: ext.label, icon: ext.icon } : { id: this.props.section, label: 'Overview', icon: 'grid' };
  }
  filteredAppointments() {
    const s = this.state;
    return this.scopedAppointments.filter(
      (a) =>
        (s.filter === 'All' || a.status === s.filter) &&
        `${a.patient} ${a.doctor} ${a.id} ${a.service}`.toLowerCase().includes(s.search.toLowerCase()),
    );
  }
  appointmentTable(items: Appointment[], compact = false) {
    return (
      <>
        {items.length === 0 ? (
          <Empty
            title="No appointments found"
            description="Try adjusting the search or status filter."
            icon="calendar"
          />
        ) : (
          <Table
            label="Appointments"
            headers={
              compact
                ? ['Patient', 'Time', 'Status', '']
                : ['Patient / reference', 'Doctor', 'Visit', 'Schedule', 'Status', 'Payment', 'Action']
            }
          >
            {items.map((a) => (
              <tr key={a.id}>
                <td>
                  <div className="person">
                    <Avatar initials={a.initials} color="mint" size="sm" />
                    <div>
                      <strong>{a.patient}</strong>
                      <small>{a.id}</small>
                    </div>
                  </div>
                </td>
                {!compact && (
                  <>
                    <td>{a.doctor.replace('Dr. ', '')}</td>
                    <td>{a.service}</td>
                  </>
                )}
                <td>
                  <strong className="table-strong">{a.time}</strong>
                  <small className="table-sub">{a.date}</small>
                </td>
                <td>
                  <Status value={a.status} />
                </td>
                {!compact && (
                  <td>
                    <Status value={a.payment} />
                  </td>
                )}
                <td>
                  <button
                    className="table-action"
                    aria-label={`View ${a.id}`}
                    onClick={() => this.open('appointment', 'Appointment details', a.id)}
                  >
                    <Icon name="chevron" size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }
  toolbar(placeholder: string, options?: string[]) {
    return (
      <div className="toolbar">
        <label className="search-box">
          <Icon name="search" size={18} />
          <input
            aria-label={placeholder}
            placeholder={placeholder}
            value={this.state.search}
            onChange={(e) => this.setState({ search: e.target.value })}
          />
          {this.state.search && (
            <button aria-label="Clear search" onClick={() => this.setState({ search: '' })}>
              <Icon name="close" size={16} />
            </button>
          )}
        </label>
        {options && (
          <select
            className="control filter-select"
            aria-label="Filter by status"
            value={this.state.filter}
            onChange={(e) => this.setState({ filter: e.target.value })}
          >
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        )}
      </div>
    );
  }
  dashboard() {
    const a = this.scopedAppointments,
      t = a.filter((x) => x.date === 'Today'),
      completed = t.filter((x) => x.status === 'Completed').length,
      waiting = t.filter((x) => x.status === 'Checked in').length,
      paid = a
        .filter((x) => x.payment === 'Paid')
        .reduce((sum, x) => sum + (doctors.find((d) => d.name === x.doctor)?.fee || 500), 0);
    const metrics =
      this.role === 'doctor'
        ? [
            ['Today’s visits', t.length, 'calendar', 'Scheduled for you', 'mint'],
            ['Waiting patients', waiting, 'users', 'Checked in', 'peach'],
            ['Completed', completed, 'check', 'Today’s consultations', 'blue'],
            ['My patients', this.scopedPatients.length, 'heart', 'Assigned sample records', 'lavender'],
          ]
        : this.role === 'staff'
          ? [
              ['Today’s appointments', t.length, 'calendar', 'Across all doctors', 'mint'],
              ['Waiting patients', waiting, 'users', 'Checked in', 'peach'],
              ['Patients registered', this.state.patients.length, 'heart', 'Sample directory', 'blue'],
              [
                'Pending payments',
                a.filter((x) => x.payment === 'Unpaid').length,
                'wallet',
                'Unpaid sample visits',
                'lavender',
              ],
            ]
          : [
              ['Today’s appointments', t.length, 'calendar', 'All doctors', 'mint'],
              ['Active doctors', doctors.length, 'stethoscope', 'Demo care team', 'blue'],
              ['Sample collections', formatINR(paid), 'wallet', 'All paid demo visits', 'peach'],
              ['Team members', demoUsers.length, 'users', 'Active sample directory', 'lavender'],
            ];
    return (
      <>
        <div className="metrics-grid">
          {metrics.map(([label, value, icon, sub, tone]) => (
            <Metric
              key={String(label)}
              label={String(label)}
              value={value}
              icon={String(icon)}
              sub={String(sub)}
              tone={String(tone)}
            />
          ))}
        </div>
        <div className="dashboard-grid">
          <Card
            title="Today's appointments"
            subtitle="Sample visits for your workspace"
            action={
              <a className="text-link" href={this.link('appointments')}>
                View all <Icon name="arrow" size={15} />
              </a>
            }
          >
            {this.appointmentTable(t.slice(0, 5), true)}
          </Card>
          <Card
            title={this.role === 'admin' ? 'Appointment overview' : 'Care queue'}
            subtitle="Status breakdown"
          >
            {(() => {
              const segments = [
                { label: 'Completed', count: completed, color: '#14877a' },
                { label: 'Waiting', count: waiting, color: '#e5ad62' },
                { label: 'Other visits', count: Math.max(0, t.length - completed - waiting), color: '#c6dbd5' },
              ];
              const total = t.length || 1;
              const r = 60;
              const circ = 2 * Math.PI * r;
              let offset = 0;
              const active = this.state.activeQueue !== null ? segments[this.state.activeQueue] : null;
              return (
                <div className="queue-summary queue-chart-only">
                  <div className="donut-svg-wrap" onMouseLeave={() => this.setState({ activeQueue: null })}>
                    <svg viewBox="0 0 160 160" className="donut-svg" role="img" aria-label="Care queue status chart">
                      <circle cx="80" cy="80" r={r} fill="none" stroke="#eef4f2" strokeWidth="18" />
                      {segments.map((seg, i) => {
                        const len = (seg.count / total) * circ;
                        const dashOffset = -offset;
                        offset += len;
                        if (seg.count <= 0) return null;
                        const isActive = this.state.activeQueue === i;
                        return (
                          <circle
                            key={seg.label}
                            cx="80"
                            cy="80"
                            r={r}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth={isActive ? 22 : 18}
                            strokeDasharray={`${len} ${circ}`}
                            strokeDashoffset={dashOffset}
                            transform="rotate(-90 80 80)"
                            style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease' }}
                            tabIndex={0}
                            aria-label={`${seg.label}: ${seg.count}`}
                            onMouseEnter={() => this.setState({ activeQueue: i })}
                            onFocus={() => this.setState({ activeQueue: i })}
                            onBlur={() => this.setState({ activeQueue: null })}
                            onClick={() => this.setState({ activeQueue: isActive ? null : i })}
                          >
                            <title>{`${seg.label}: ${seg.count}`}</title>
                          </circle>
                        );
                      })}
                    </svg>
                    <div className="donut-center" aria-live="polite">
                      <strong>{active ? active.count : t.length}</strong>
                      <small style={active ? { color: '#0f2330', fontWeight: 700 } : undefined}>
                        {active ? active.label : 'Today'}
                      </small>
                    </div>
                  </div>
                </div>
              );
            })()}
          </Card>
        </div>
        <div className="dashboard-grid bottom-grid">
          <Card title="Quick actions" subtitle="Common tasks for your role">
            <div className="quick-actions">
              {(this.role === 'doctor'
                ? [
                    ['patients', 'users', 'Find patient'],
                    ['consultations', 'stethoscope', 'Consultations'],
                    ['schedule', 'clock', 'Availability'],
                  ]
                : this.role === 'staff'
                  ? [
                      ['patients', 'users', 'Patient registration'],
                      ['queue', 'pulse', 'Open OPD queue'],
                      ['billing', 'wallet', 'Review billing'],
                    ]
                  : [
                      ['doctors', 'stethoscope', 'Doctor directory'],
                      ['roles', 'shield', 'Review permissions'],
                      ['content', 'book', 'Manage content'],
                    ]
              ).map(([id, i, t]) => (
                <a key={id} href={this.link(id)}>
                  <span className="icon-tile">
                    <Icon name={i} />
                  </span>
                  <strong>{t}</strong>
                  <Icon name="chevron" size={17} />
                </a>
              ))}
            </div>
          </Card>
          <Card title="Recent activity" subtitle="Synthetic events from this page">
            <div className="activity-list">
              {this.state.audit.slice(0, 4).map((a, i) => (
                <div key={`${a.event}-${i}`}>
                  <span className="icon-tile">
                    <Icon name="clock" size={17} />
                  </span>
                  <div className="grow">
                    <strong>{a.event}</strong>
                    <small>
                      {a.actor} · {a.time}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </>
    );
  }
  appointments() {
    return (
      <Card
        title="Appointment list"
        subtitle="Online and reception appointments — synthetic data"
        action={
          this.role === 'staff' ? (
            <Button icon="plus" onClick={() => this.open('newAppointment', 'New demo appointment')}>
              New appointment
            </Button>
          ) : undefined
        }
      >
        {this.toolbar('Search patient, doctor or reference', [
          'All',
          'Confirmed',
          'Checked in',
          'In consultation',
          'Completed',
          'Cancelled',
          'No-show',
        ])}
        {this.appointmentTable(this.filteredAppointments())}
      </Card>
    );
  }
  patients() {
    const ps = this.scopedPatients.filter((p) =>
      `${p.name} ${p.id}`.toLowerCase().includes(this.state.search.toLowerCase()),
    );
    return (
      <Card
        title="Patient directory"
        subtitle="Patient records"
        action={
          this.role === 'staff' ? (
            <Button icon="plus" onClick={() => this.open('newPatient', 'Register patient')}>
              Register patient
            </Button>
          ) : undefined
        }
      >
        {this.toolbar('Search patient name or MRN')}
        {ps.length ? (
          <Table
            label="Patients"
            headers={['Patient', 'MRN', 'Age', 'Assigned doctor', 'Last visit', 'Action']}
          >
            {ps.map((p) => (
              <tr key={p.id}>
                <td>
                  <div className="person">
                    <Avatar initials={initials(p.name)} size="sm" />
                    <strong>{p.name}</strong>
                  </div>
                </td>
                <td>{p.id}</td>
                <td>{p.age}</td>
                <td>{p.doctor}</td>
                <td>{p.lastVisit}</td>
                <td>
                  <button
                    className="table-action"
                    onClick={() => this.open('patient', 'Sample patient profile', p.id)}
                    aria-label={`View ${p.name}`}
                  >
                    <Icon name="chevron" size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty title="No sample patients" description="Try a different search." icon="users" />
        )}
      </Card>
    );
  }
  queue() {
    const today = this.scopedAppointments.filter((a) => a.date === 'Today');
    return (
      <div className="queue-grid">
        {(['Confirmed', 'Checked in', 'In consultation', 'Completed'] as const).map((status) => (
          <div className="surface queue-column" key={status}>
            <div className="queue-column-head">
              <Status value={status} />
              <strong>{today.filter((a) => a.status === status).length}</strong>
            </div>
            {today
              .filter((a) => a.status === status)
              .map((a) => (
                <div className="queue-ticket" key={a.id}>
                  <div className="person">
                    <Avatar initials={a.initials} size="sm" />
                    <div>
                      <strong>{a.patient}</strong>
                      <small>
                        {a.time} · {a.id}
                      </small>
                    </div>
                  </div>
                  <p>{a.doctor}</p>
                  <Button
                    variant="secondary"
                    onClick={() => this.open('appointment', 'Appointment details', a.id)}
                  >
                    View / update
                  </Button>
                </div>
              ))}
            {!today.some((a) => a.status === status) && <p className="queue-empty">No sample visits</p>}
          </div>
        ))}
      </div>
    );
  }
  consultations() {
    const a = this.scopedAppointments.filter((x) =>
      ['Checked in', 'In consultation', 'Completed'].includes(x.status),
    );
    return (
      <div className="stack">
        <Notice>
          Clinical UI only. Do not enter real symptoms, diagnoses, medicines or patient information.
        </Notice>
        <Card title="Assigned consultations" subtitle="Select a visit to preview the consultation form">
          <div className="record-grid">
            {a.map((v) => (
              <div className="record-card" key={v.id}>
                <div className="person">
                  <Avatar initials={v.initials} />
                  <div>
                    <strong>{v.patient}</strong>
                    <small>
                      {v.id} · {v.time}
                    </small>
                  </div>
                </div>
                <Status value={v.status} />
                <Button
                  variant="secondary"
                  icon="edit"
                  onClick={() => this.open('consultation', 'Draft sample consultation', v.id)}
                >
                  Open consultation
                </Button>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Sample consultation records">
          <Table label="Consultations" headers={['Reference', 'Patient', 'Note', 'Status']}>
            {this.state.consults.map((c) => (
              <tr key={c.id}>
                <td>{c.id}</td>
                <td>{c.patient}</td>
                <td>{c.note}</td>
                <td>
                  <Status value={c.status} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    );
  }
  prescriptions() {
    return (
      <div className="stack">
        <Notice tone="warning">
          No real medicine order is created. Prescription drafting and signature verification require a live
          clinical backend.
        </Notice>
        <Card
          title="Prescription drafts"
          action={
            <Button icon="plus" onClick={() => this.open('prescription', 'New sample prescription')}>
              New draft
            </Button>
          }
        >
          <Table label="Prescription drafts" headers={['Reference', 'Patient', 'Sample item', 'Status']}>
            {this.state.prescriptions.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{p.patient}</td>
                <td>{p.item}</td>
                <td>
                  <Status value={p.status} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    );
  }
  schedule() {
    return (
      <Card
        title="Weekly availability"
        subtitle="Set your working days and consultation hours."
      >
        <div className="schedule-list">
          {Object.entries(this.state.schedule).map(([d, day]) => (
            <div className="schedule-row schedule-gbp-row" key={d}>
              <strong className="schedule-day-name">{dayNames[d] || d}</strong>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={day.open}
                  onChange={(e) => {
                    const open = e.target.checked;
                    this.setState((s) => ({
                      schedule: {
                        ...s.schedule,
                        [d]: {
                          open,
                          ranges: day.ranges.length ? day.ranges : [{ start: '09:00 AM', end: '04:00 PM' }],
                        },
                      },
                    }));
                  }}
                />
                <span>{day.open ? 'Open' : 'Closed'}</span>
              </label>
              <div className="schedule-ranges">
                {day.open ? (
                  <>
                    {day.ranges.map((range, idx) => (
                      <div className="schedule-range-item" key={idx}>
                        <select
                          aria-label={`${dayNames[d] || d} start time ${idx + 1}`}
                          value={range.start}
                          onChange={(e) => {
                            const val = e.target.value;
                            this.setState((s) => ({
                              schedule: {
                                ...s.schedule,
                                [d]: {
                                  ...day,
                                  ranges: day.ranges.map((r, i) => (i === idx ? { ...r, start: val } : r)),
                                },
                              },
                            }));
                          }}
                        >
                          {businessHours.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <span className="schedule-sep">–</span>
                        <select
                          aria-label={`${dayNames[d] || d} end time ${idx + 1}`}
                          value={range.end}
                          onChange={(e) => {
                            const val = e.target.value;
                            this.setState((s) => ({
                              schedule: {
                                ...s.schedule,
                                [d]: {
                                  ...day,
                                  ranges: day.ranges.map((r, i) => (i === idx ? { ...r, end: val } : r)),
                                },
                              },
                            }));
                          }}
                        >
                          {businessHours.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        {day.ranges.length > 1 && (
                          <button
                            type="button"
                            className="icon-button schedule-remove-btn"
                            aria-label="Remove hours"
                            onClick={() => {
                              this.setState((s) => ({
                                schedule: {
                                  ...s.schedule,
                                  [d]: {
                                    ...day,
                                    ranges: day.ranges.filter((_, i) => i !== idx),
                                  },
                                },
                              }));
                            }}
                          >
                            <Icon name="close" size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      className="text-link schedule-add-btn"
                      onClick={() => {
                        this.setState((s) => ({
                          schedule: {
                            ...s.schedule,
                            [d]: {
                              ...day,
                              ranges: [...day.ranges, { start: '05:00 PM', end: '08:00 PM' }],
                            },
                          },
                        }));
                      }}
                    >
                      + Add hours
                    </button>
                  </>
                ) : (
                  <span className="muted">Closed</span>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="card-pad">
          <Button onClick={() => this.flash('Weekly availability updated.')}>Save availability</Button>
        </div>
      </Card>
    );
  }
  finance() {
    const a = this.scopedAppointments;
    const total = (items: Appointment[]) =>
      items.reduce((n, v) => n + (doctors.find((d) => d.name === v.doctor)?.fee || 500), 0);
    const paid = a.filter((x) => x.payment === 'Paid'),
      unpaid = a.filter((x) => x.payment === 'Unpaid'),
      refunded = a.filter((x) => x.payment === 'Refunded');
    return (
      <>
        <div className="metrics-grid three">
          <Metric
            label="Sample collections"
            value={formatINR(total(paid))}
            icon="wallet"
            sub={`${paid.length} simulated paid visits`}
          />
          <Metric
            label="Outstanding"
            value={formatINR(total(unpaid))}
            icon="clock"
            sub={`${unpaid.length} unpaid sample visits`}
            tone="peach"
          />
          <Metric
            label="Refunded"
            value={formatINR(total(refunded))}
            icon="refresh"
            sub="Demo reversals"
            tone="blue"
          />
        </div>
        <Card
          title={this.props.section === 'billing' ? 'Consultation invoices' : 'Payment transactions'}
          subtitle="No payment gateway is connected."
        >
          <Table label="Payments" headers={['Invoice', 'Patient', 'Doctor', 'Amount', 'Payment', 'Action']}>
            {a.map((v, i) => (
              <tr key={v.id}>
                <td>INV-{2001 + i}</td>
                <td>{v.patient}</td>
                <td>{v.doctor}</td>
                <td className="table-strong">
                  {formatINR(doctors.find((d) => d.name === v.doctor)?.fee || 500)}
                </td>
                <td>
                  <Status value={v.payment} />
                </td>
                <td>
                  {v.payment === 'Unpaid' && this.role !== 'doctor' ? (
                    <button
                      className="text-link"
                      onClick={() => this.open('payment', 'Simulate payment collection', v.id)}
                    >
                      Collect demo
                    </button>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </>
    );
  }
  doctorsPage() {
    return (
      <Card
        title="Doctor directory"
        subtitle="Sample profiles; actual account provisioning is not connected."
      >
        <div className="record-grid">
          {doctors.map((d) => (
            <div className="record-card" key={d.slug}>
              <div className="person">
                <Avatar initials={d.initials} color={d.color} size="lg" />
                <div>
                  <strong>{d.name}</strong>
                  <small>{d.specialty}</small>
                </div>
              </div>
              <div className="flex wrap">
                <Badge tone="green">Demo active</Badge>
                <span className="text-sm muted">{d.availability}</span>
              </div>
              <p>Sample consultation fee: {formatINR(d.fee)}</p>
              <Button variant="secondary" href={`${this.props.websiteUrl}/doctors/${d.slug}`}>
                View public profile
              </Button>
            </div>
          ))}
        </div>
      </Card>
    );
  }
  staffPage() {
    return (
      <Card
        title="Team members"
        subtitle="Role and membership preview; no invitations or real account changes."
      >
        <Table label="Staff members" headers={['Name', 'Role', 'Status', 'Action']}>
          {demoUsers.map((u) => (
            <tr key={u.name}>
              <td>
                <div className="person">
                  <Avatar initials={u.initials} size="sm" />
                  <strong>{u.name}</strong>
                </div>
              </td>
              <td>{u.role}</td>
              <td>
                <Status value={this.state.staffStates[u.name] || u.status} />
              </td>
              <td>
                {u.role === 'Super admin' ? (
                  <span className="muted">Protected</span>
                ) : (
                  <button
                    className="text-link"
                    onClick={() => {
                      this.open('user', 'Preview membership status', u.name);
                      this.setState({ draftStatus: this.state.staffStates[u.name] || u.status });
                    }}
                  >
                    <L en="Manage" />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  }
  roles() {
    return (
      <div className="stack">
        <Notice tone="warning">
          This is a UI permission preview, not an authorization boundary. Live role checks, organization
          scoping and RLS must be integrated before use.
        </Notice>
        <Card title="Permission matrix" subtitle="Initial roles · clinical access is assigned-care scoped">
          <Table label="Permission matrix" headers={['Permission', 'Doctor', 'Staff', 'Super admin']}>
            {permissionRows.map(([p, ...roles]) => (
              <tr key={p}>
                <td>
                  <strong>{p}</strong>
                </td>
                {roles.map((allowed, i) => (
                  <td key={i}>
                    {allowed ? (
                      <span className="permission-yes">
                        <Icon name="check" size={16} /> Allowed
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Access principles">
          <div className="card-pad stack">
            <p>
              <strong>Least privilege:</strong> staff see only information needed to perform operational
              tasks.
            </p>
            <p>
              <strong>Clinical confidentiality:</strong> administrators do not automatically receive medical
              record access.
            </p>
            <p>
              <strong>Database enforcement:</strong> UI menus are not security controls.
            </p>
          </div>
        </Card>
      </div>
    );
  }
  reports() {
    const a = this.scopedAppointments;
    const statuses = ['Confirmed', 'Checked in', 'In consultation', 'Completed', 'Cancelled', 'No-show'];
    return (
      <div className="stack">
        <div className="metrics-grid three">
          <Metric label="Total appointments" value={a.length} icon="calendar" sub="Sample data" />
          <Metric
            label="Completed visits"
            value={a.filter((x) => x.status === 'Completed').length}
            icon="check"
            sub="Sample data"
            tone="blue"
          />
          <Metric
            label="Registered patients"
            value={this.scopedPatients.length}
            icon="users"
            sub="Sample data"
            tone="peach"
          />
        </div>
        <div className="dashboard-grid">
          <Card title="Appointments by status" subtitle="Counts derived from the current demo state">
            <div className="report-bars">
              {statuses.map((s) => (
                <div className="report-bar-row" key={s}>
                  <span>{s}</span>
                  <div>
                    <span
                      style={{
                        width: `${a.length ? (a.filter((x) => x.status === s).length / a.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <strong>{a.filter((x) => x.status === s).length}</strong>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Visits by doctor">
            <div className="report-bars">
              {doctors.map((d) => (
                <div className="report-bar-row" key={d.slug}>
                  <span>{d.name.replace('Dr. ', '')}</span>
                  <div>
                    <span
                      style={{
                        width: `${a.length ? (a.filter((x) => x.doctor === d.name).length / a.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <strong>{a.filter((x) => x.doctor === d.name).length}</strong>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    );
  }
  content() {
    const entries = [
      ...articles.map((a) => ({
        id: a.slug,
        title: a.title,
        type: 'Article',
        href: `/health-library/${a.slug}`,
      })),
      ...services.map((s) => ({
        id: s.slug,
        title: s.title,
        type: 'Service page',
        href: `/services/${s.slug}`,
      })),
    ];
    return (
      <div className="stack">
        <Notice>Publishing actions are simulated. They do not change the public website.</Notice>
        <Card title="Content inventory" subtitle="Draft → Medical review → Approved → Published">
          <Table label="Website content" headers={['Title', 'Type', 'Workflow status', 'Actions']}>
            {entries.map((e) => (
              <tr key={e.id}>
                <td>
                  <strong>{e.title}</strong>
                </td>
                <td>{e.type}</td>
                <td>
                  <Status value={this.state.contentStates[e.id] || 'Draft'} />
                </td>
                <td>
                  <div className="flex wrap">
                    <a className="text-link" href={`${this.props.websiteUrl}${e.href}`}>
                      Preview
                    </a>
                    <button
                      className="text-link"
                      onClick={() => this.open('content', 'Preview content workflow', e.id)}
                    >
                      Review
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    );
  }
  audit() {
    return (
      <Card title="Activity log" subtitle="Local demo events only. Not an immutable audit trail.">
        <Table label="Audit events" headers={['Event', 'Actor', 'Time']}>
          {this.state.audit.map((a, i) => (
            <tr key={i}>
              <td>
                <strong>{a.event}</strong>
              </td>
              <td>{a.actor}</td>
              <td>{a.time}</td>
            </tr>
          ))}
        </Table>
      </Card>
    );
  }
  settings() {
    const s = this.state.settings;
    return (
      <div className="stack">
        <Card
          title={this.role === 'admin' ? 'Hospital configuration' : 'My profile'}
          subtitle="Account & app preferences"
          action={
            <Button
              variant="secondary"
              onClick={() => window.dispatchEvent(new Event('hms:pwa-install'))}
            >
              Install app
            </Button>
          }
        >
          <div className="card-pad stack">
            <div className="person">
              <Avatar initials={roleUsers[this.role].initials} size="lg" />
              <div>
                <strong>{roleUsers[this.role].name}</strong>
                <small>{roleUsers[this.role].title}</small>
              </div>
            </div>
            {this.role === 'admin' ? (
              <div className="form-grid">
                <Field label="Hospital name">
                  <input value={s.name} readOnly />
                </Field>
                <Field label="Timezone">
                  <select
                    value={s.timezone}
                    onChange={(e) =>
                      this.setState((x) => ({ settings: { ...x.settings, timezone: e.target.value } }))
                    }
                  >
                    <option>Asia/Kolkata</option>
                    <option>UTC</option>
                  </select>
                </Field>
                <Field label="Default slot duration">
                  <select
                    value={s.slot}
                    onChange={(e) =>
                      this.setState((x) => ({ settings: { ...x.settings, slot: e.target.value } }))
                    }
                  >
                    <option value="15">15 minutes</option>
                    <option value="30">30 minutes</option>
                    <option value="45">45 minutes</option>
                  </select>
                </Field>
              </div>
            ) : (
              <div className="form-grid">
                <Field label="Demo name">
                  <input value={roleUsers[this.role].name} readOnly />
                </Field>
                <Field label="Role">
                  <input value={roleLabels[this.role]} readOnly />
                </Field>
              </div>
            )}
            <h3>Notification preferences</h3>
            {(['email', 'sms'] as const).map((k) => (
              <label key={k} className="check-field">
                <input
                  type="checkbox"
                  checked={s[k]}
                  onChange={(e) =>
                    this.setState((x) => ({ settings: { ...x.settings, [k]: e.target.checked } }))
                  }
                />
                <span>{k === 'email' ? 'Email alerts (preview)' : 'SMS reminders (preview)'}</span>
              </label>
            ))}
            <div>
              <Button onClick={() => this.flash('Demo settings applied to this screen only.')}>
                Apply demo settings
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Security">
          <div className="card-pad">
            <Notice>
              Real MFA, session revocation, password reset and account settings require Supabase Auth. They
              are not active in this preview.
            </Notice>
          </div>
        </Card>
      </div>
    );
  }
  modal() {
    const s = this.state,
      m = s.modal;
    if (!m) return null;
    const a = this.scopedAppointments.find((x) => x.id === m.id),
      p = this.scopedPatients.find((x) => x.id === m.id);
    const transition: Record<AppointmentStatus, AppointmentStatus[]> = {
      Confirmed: ['Checked in', 'Cancelled', 'No-show'],
      'Checked in': ['In consultation', 'Cancelled'],
      'In consultation': ['Completed'],
      Completed: [],
      Cancelled: [],
      'No-show': [],
    };
    let content: React.ReactNode;
    let saveLabel = 'Apply demo change';
    if (m.kind === 'appointment' && a) {
      content = (
        <>
          <div className="person">
            <Avatar initials={a.initials} size="lg" />
            <div>
              <strong>{a.patient}</strong>
              <small>{a.id}</small>
            </div>
          </div>
          {[
            ['Doctor', a.doctor],
            ['Visit', a.service],
            ['Date and time', `${a.date} · ${a.time}`],
            ['Payment', a.payment],
          ].map(([k, v]) => (
            <div className="review-row" key={k}>
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
          <div className="flex">
            <span className="muted">Status</span>
            <Status value={a.status} />
          </div>
          {this.role !== 'admin' && transition[a.status].length > 0 && (
            <div className="stack">
              <h3>Update sample status</h3>
              <div className="flex wrap">
                {transition[a.status]
                  .filter((x) =>
                    this.role === 'doctor'
                      ? ['In consultation', 'Completed'].includes(x)
                      : !['In consultation', 'Completed'].includes(x),
                  )
                  .map((v) => (
                    <Button
                      key={v}
                      variant={v === 'Cancelled' ? 'danger' : 'secondary'}
                      onClick={() => this.changeStatus(a.id, v)}
                    >
                      {v}
                    </Button>
                  ))}
              </div>
            </div>
          )}
        </>
      );
    } else if (m.kind === 'patient' && p) {
      content = (
        <>
          <div className="person">
            <Avatar initials={initials(p.name)} size="lg" />
            <div>
              <strong>{p.name}</strong>
              <small>{p.id}</small>
            </div>
          </div>
          {[
            ['Age', String(p.age)],
            ['Assigned doctor', p.doctor],
            ['Last visit', p.lastVisit],
          ].map(([k, v]) => (
            <div className="review-row" key={k}>
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
          <Notice>
            {this.role === 'doctor'
              ? 'Only assigned-care data is shown for this patient.'
              : 'Clinical notes are not shown to reception staff.'}
          </Notice>
        </>
      );
    } else if (m.kind === 'newPatient') {
      saveLabel = 'Register patient';
      content = (
        <>
          <Field label="Patient name">
            <input
              value={s.draftName}
              onChange={(e) => this.setState({ draftName: e.target.value, error: '' })}
              maxLength={36}
            />
          </Field>
          <Field label="Assigned doctor">
            <select value={s.draftDoctor} onChange={(e) => this.setState({ draftDoctor: e.target.value })}>
              {doctors.map((d) => (
                <option key={d.slug}>{d.name}</option>
              ))}
            </select>
          </Field>
        </>
      );
    } else if (m.kind === 'newAppointment') {
      saveLabel = 'Create demo appointment';
      content = (
        <>
          <Field label="Sample patient">
            <select value={s.draftName} onChange={(e) => this.setState({ draftName: e.target.value })}>
              <option value="Sample Patient I">Select sample patient</option>
              {this.state.patients.map((p) => (
                <option key={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Doctor">
            <select value={s.draftDoctor} onChange={(e) => this.setState({ draftDoctor: e.target.value })}>
              {doctors.map((d) => (
                <option key={d.slug}>{d.name}</option>
              ))}
            </select>
          </Field>
          <div className="form-grid">
            <Field label="Day">
              <select value={s.draftDate} onChange={(e) => this.setState({ draftDate: e.target.value })}>
                <option>Today</option>
                <option>Tomorrow</option>
              </select>
            </Field>
            <Field label="Time">
              <select value={s.draftTime} onChange={(e) => this.setState({ draftTime: e.target.value })}>
                {times.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Visit type">
            <select value={s.draftService} onChange={(e) => this.setState({ draftService: e.target.value })}>
              <option>General consultation</option>
              <option>Follow-up</option>
              <option>Specialty consultation</option>
            </select>
          </Field>
        </>
      );
    } else if (m.kind === 'consultation') {
      saveLabel = 'Create sample draft';
      content = (
        <>
          <Notice tone="warning">Use sample placeholders only. No real clinical documentation.</Notice>
          <Field label="Patient">
            <input value={a?.patient || 'No assigned patient'} readOnly />
          </Field>
          <div className="form-grid">
            <Field label="Vitals preview">
              <input value="Sample values not recorded" readOnly />
            </Field>
            <Field label="Visit type">
              <input value={a?.service || 'Sample consultation'} readOnly />
            </Field>
          </div>
          <Field label="Consultation notes">
            <textarea value={s.draftNote} readOnly />
          </Field>
          <Field label="Plan">
            <input value="Sample follow-up discussion" readOnly />
          </Field>
        </>
      );
    } else if (m.kind === 'prescription') {
      saveLabel = 'Create demo draft';
      content = (
        <>
          <Notice tone="warning">This does not create a prescription or authorize medication.</Notice>
          <Field label="Assigned sample patient">
            <select value={s.draftName} onChange={(e) => this.setState({ draftName: e.target.value })}>
              <option value="Sample Patient I">Select sample patient</option>
              {this.scopedPatients.map((p) => (
                <option key={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Sample prescription item">
            <input value={s.draftDrug} readOnly />
          </Field>
          <Field label="Instructions">
            <input value="No dosing or medication instructions" readOnly />
          </Field>
        </>
      );
    } else if (m.kind === 'payment' && a) {
      saveLabel = 'Simulate collection';
      content = (
        <>
          <Notice tone="warning">No money will be collected. This is an in-memory simulation.</Notice>
          <div className="review-row">
            <span>Sample patient</span>
            <strong>{a.patient}</strong>
          </div>
          <div className="review-row">
            <span>Amount</span>
            <strong>{formatINR(doctors.find((d) => d.name === a.doctor)?.fee || 500)}</strong>
          </div>
          <Field label="Payment method preview">
            <select>
              <option>Cash (demo)</option>
              <option>UPI (demo)</option>
              <option>Card (demo)</option>
            </select>
          </Field>
        </>
      );
    } else if (m.kind === 'content') {
      content = (
        <>
          <Field label="Content identifier">
            <input readOnly value={m.id} />
          </Field>
          <Field label="Workflow status">
            <select value={s.draftStatus} onChange={(e) => this.setState({ draftStatus: e.target.value })}>
              {['Draft', 'Medical review', 'Approved', 'Published'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <Notice>Changing the demo status does not publish content.</Notice>
        </>
      );
    } else if (m.kind === 'user') {
      content = (
        <>
          <Field label="Sample team member">
            <input value={m.id} readOnly />
          </Field>
          <Field label="Membership state">
            <select value={s.draftStatus} onChange={(e) => this.setState({ draftStatus: e.target.value })}>
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </Field>
          <Notice>No real login account or permissions will be changed.</Notice>
        </>
      );
    } else {
      content = <Empty title="Record not found" description="Close the dialog and try again." />;
    }
    return (
      <div className="modal-overlay" onClick={this.close}>
        <div
          className="modal surface"
          ref={(el) => {
            this.modalRef.current = el;
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') this.close();
            if (e.key === 'Tab') {
              const els = Array.from(
                this.modalRef.current?.querySelectorAll<HTMLElement>(
                  'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)',
                ) || [],
              );
              const first = els[0],
                last = els[els.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last?.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <div className="modal-head">
            <h2 id="modal-title">{m.title}</h2>
            <button className="icon-button" aria-label="Close dialog" onClick={this.close}>
              <Icon name="close" />
            </button>
          </div>
          <div className="modal-body stack">
            {content}
            {s.error && (
              <p role="alert" className="form-error">
                {s.error}
              </p>
            )}
          </div>
          <div className="modal-foot">
            <Button variant="secondary" onClick={this.close}>
              <L en="Close" />
            </Button>
            {!['appointment', 'patient'].includes(m.kind) && <Button onClick={this.save}>{saveLabel}</Button>}
          </div>
        </div>
      </div>
    );
  }
  render() {
    const s = this.state,
      role = this.role,
      section = this.props.section,
      user = roleUsers[role];
    const pages: Record<string, () => React.ReactNode> = {
      dashboard: () => this.dashboard(),
      appointments: () => this.appointments(),
      patients: () => this.patients(),
      queue: () => this.queue(),
      consultations: () => this.consultations(),
      prescriptions: () => this.prescriptions(),
      schedule: () => this.schedule(),
      billing: () => this.finance(),
      payments: () => this.finance(),
      finance: () => this.finance(),
      doctors: () => this.doctorsPage(),
      staff: () => this.staffPage(),
      roles: () => this.roles(),
      reports: () => this.reports(),
      content: () => this.content(),
      audit: () => this.audit(),
      settings: () => this.settings(),
    };
    return (
      <div className="portal-frame">
        <header className="work-header">
          <div className="flex grow" style={{ gap: '14px', alignItems: 'center', minWidth: 0 }}>
            <button
              className="icon-button mobile-toggle"
              aria-label="Open navigation"
              aria-expanded={s.menu}
              onClick={() => this.setState({ menu: !s.menu })}
            >
              <Icon name="menu" size={23} />
            </button>
            <Brand href={this.link('dashboard')} />
            <span className="header-breadcrumb">
              <span>
                <L en="Workspace" />
              </span>
              <Icon name="chevron" size={15} />
              <strong>{section === 'settings' ? 'My profile' : this.selectedSection.label}</strong>
            </span>
          </div>
          <div className="notification-wrap" ref={(el) => { this.notifWrapRef.current = el; }}>
            <button
              className="icon-button"
              aria-label="Notifications"
              aria-expanded={s.notifications}
              onClick={() => this.setState({ notifications: !s.notifications, profileMenu: false })}
            >
              <Icon name="bell" size={21} />
              <span className="notification-dot" />
            </button>
            {s.notifications && (
              <div className="notification-pop surface">
                <strong>Notifications</strong>
                <p>No new notifications.</p>
                <button className="text-link" onClick={() => this.setState({ notifications: false })}>
                  Dismiss
                </button>
              </div>
            )}
          </div>
          <div className="profile-menu-wrap" ref={(el) => { this.profileWrapRef.current = el; }}>
            <button
              type="button"
              className="profile-trigger"
              aria-label="Account menu"
              aria-expanded={s.profileMenu}
              onClick={() => this.setState({ profileMenu: !s.profileMenu, notifications: false })}
            >
              <Avatar initials={user.initials} />
            </button>
            {s.profileMenu && (
              <div className="profile-pop surface">
                <div className="profile-pop-head">
                  <strong>{user.name}</strong>
                  <small>{roleLabels[role]}</small>
                </div>
                <div className="profile-pop-lang">
                  <span>
                    <L en="Language" hi="भाषा" />
                  </span>
                  <LanguageSwitch />
                </div>
                <a href={this.link('settings')} onClick={() => this.setState({ profileMenu: false })}>
                  <Icon name="settings" size={16} /> My profile
                </a>
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ profileMenu: false });
                    window.dispatchEvent(new Event('hms:pwa-install'));
                  }}
                >
                  <Icon name="plus" size={16} /> Install app
                </button>
                <a href="/login">
                  <Icon name="logout" size={16} /> Sign out
                </a>
              </div>
            )}
          </div>
        </header>
        <div className={`workspace ${s.collapsed ? 'workspace-collapsed' : ''}`}>
          <aside className={`sidebar ${s.menu ? 'sidebar-open' : ''}`} aria-label="Portal navigation">
            <div className="sidebar-mobile-head">
              <span className="nav-group" style={{ margin: 0 }}>
                Menu
              </span>
              <button
                className="icon-button sidebar-close"
                aria-label="Close navigation"
                onClick={() => this.setState({ menu: false })}
              >
                <Icon name="close" />
              </button>
            </div>
            <button
              type="button"
              className="sidebar-collapse-btn"
              aria-label={s.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!s.collapsed}
              onClick={() => this.setState({ collapsed: !s.collapsed })}
            >
              <span aria-hidden="true" style={{ fontSize: '14px', fontWeight: 700, lineHeight: 1 }}>
                {s.collapsed ? '›' : '‹'}
              </span>
            </button>
            <nav className="side-nav">
              {roleNav[role].map((g) => (
                <div key={g.group}>
                  <span className="nav-group">{g.group}</span>
                  {g.items.map((i) => (
                    <a
                      key={i.id}
                      href={this.link(i.id)}
                      className={section === i.id ? 'active' : ''}
                      aria-current={section === i.id ? 'page' : undefined}
                      title={s.collapsed ? i.label : undefined}
                    >
                      <Icon name={i.icon} size={19} />
                      <span className="nav-label">{i.label}</span>
                      {section === i.id && <span className="nav-active-dot" />}
                    </a>
                  ))}
                </div>
              ))}
            </nav>
          </aside>
          {s.menu && (
            <button
              className="mobile-scrim"
              aria-label="Close navigation"
              onClick={() => this.setState({ menu: false })}
            />
          )}
          <div className="work-main">
            <main id="main" className="work-content">
            <div className="work-title">
              <div>
                <div className="flex wrap">
                  <span className="eyebrow">{roleLabels[role]} workspace</span>
                </div>
                <h1>
                  {section === 'dashboard'
                    ? `Welcome, ${role === 'doctor' ? 'Dr. Ananya' : role === 'staff' ? 'Reception team' : 'Admin'}.`
                    : this.selectedSection.label}
                </h1>
                <p>{sectionDescriptions[section]}</p>
              </div>
            </div>
            {s.toast && (
              <div className="toast-inline">
                <Notice tone="success">{s.toast}</Notice>
                <button
                  className="icon-button"
                  aria-label="Dismiss message"
                  onClick={() => this.setState({ toast: '' })}
                >
                  <Icon name="close" size={17} />
                </button>
              </div>
            )}
            <div className="page-content">
              {this.props.extended ? (
                <ExtendedPanel section={section} demo role={role} />
              ) : (
                pages[section]?.()
              )}
            </div>
          </main>
          </div>
        </div>
        {this.modal()}
      </div>
    );
  }
}
