import { extendedNav } from './extended-nav';

export type NavItem = { id: string; label: string; icon: string; perms: string[]; roles?: string[] };

// Core sections rendered by LiveWorkspace. The rest come from extended-nav.ts. One list feeds one sidebar.
export const coreNav: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: 'grid', perms: [] },
  {
    id: 'appointments',
    label: 'Appointments & queue',
    icon: 'calendar',
    perms: ['appointments.read', 'appointments.assigned.read'],
  },
  {
    id: 'patients',
    label: 'Patients',
    icon: 'users',
    perms: ['patients.demographics.read', 'patients.assigned.read'],
  },
  {
    id: 'consultations',
    label: 'Consultation drafts',
    icon: 'stethoscope',
    perms: ['clinical.assigned.write'],
  },
  { id: 'billing', label: 'Billing & payments', icon: 'wallet', perms: ['billing.read'] },
  { id: 'staff', label: 'Team & roles', icon: 'shield', perms: ['users.manage'] },
  {
    id: 'content',
    label: 'Website Management',
    icon: 'book',
    perms: ['cms.manage', 'cms.review', 'cms.publish'],
  },
  { id: 'audit', label: 'Audit log', icon: 'lock', perms: ['audit.read'] },
  { id: 'settings', label: 'Settings', icon: 'settings', perms: [] },
];

// Sidebar sections, in display order. An id that is not listed lands in "More" so a new module is never hidden.
export const navGroups: { label: string; ids: string[] }[] = [
  { label: '', ids: ['overview'] },
  {
    label: 'Operations',
    ids: [
      'appointments',
      'opd',
      'reception',
      'patients',
      'inquiries',
      'reviews',
      'schedule',
      'leave',
      'waiting-room',
      'display-credentials',
    ],
  },
  {
    label: 'Clinical',
    ids: ['consultations', 'care', 'history', 'records-custodian', 'prescription-register', 'patient-edit'],
  },
  { label: 'Finance & reports', ids: ['billing', 'analytics', 'operational-reports'] },
  { label: 'People & access', ids: ['team-management', 'staff', 'doctors'] },
  {
    label: 'Hospital setup',
    ids: ['hospital-structure', 'hospital-public', 'cancellation-policy', 'integration-status', 'settings'],
  },
  { label: 'Website & policies', ids: ['content', 'policies'] },
  { label: 'Communications', ids: ['notification-center', 'communications'] },
  { label: 'Privacy & audit', ids: ['privacy', 'audit'] },
];

// One line under each page title. Optional: a missing entry simply shows no subtitle.
export const navDescriptions: Record<string, string> = {
  overview: 'Today at a glance: visits, check-ins and collections.',
  appointments: 'Search, check in and manage visits and the queue.',
  'team-management': 'Invite staff, approve their access and manage who can do what.',
  doctors: 'Doctor profiles, fees and what the public website shows.',
  billing: 'Invoices, collections and refunds.',
  analytics: 'Visit and collection trends.',
  'operational-reports': 'Operational reports and exports.',
  audit: 'A tamper-evident record of who did what.',
  settings: 'Hospital settings and your own access.',
  schedule: 'Doctor timings, capacity, breaks and holidays.',
  'hospital-structure': 'Branches and departments.',
  'hospital-public': 'Public hospital information shown on the website.',
  policies: 'Privacy, terms and refund policies with review and publishing.',
  content: 'Website pages and media.',
  privacy: 'Patient privacy requests and legal holds.',
  'notification-center': 'Message delivery and templates.',
  communications: 'Queued notification jobs.',
  inquiries: 'Callback requests from the website.',
  leave: 'Doctor leave and availability.',
  'integration-status': 'Payment, messaging and storage readiness.',
  'display-credentials': 'Pair and revoke waiting-room displays.',
  'cancellation-policy': 'Cancellation windows and refund rules.',
  opd: 'Live OPD queue by doctor.',
};

/** Navigation visible to one role/permission set: deduplicated, with the old read-only team list folded into Team management. */
export function navFor(role: string, has: (permission: string) => boolean): NavItem[] {
  const all: NavItem[] = [...coreNav, ...extendedNav.filter((n) => n.roles.includes(role))]
    .filter((n, i, list) => list.findIndex((x) => x.id === n.id) === i)
    .filter((n) => !n.perms.length || n.perms.some(has));
  return all.some((n) => n.id === 'team-management') ? all.filter((n) => n.id !== 'staff') : all;
}

export function groupNav(items: NavItem[]): { label: string; items: NavItem[] }[] {
  const placed = new Set<string>();
  const groups = navGroups
    .map((g) => ({
      label: g.label,
      items: g.ids.flatMap((id) => {
        const item = items.find((n) => n.id === id);
        if (item) placed.add(id);
        return item ? [item] : [];
      }),
    }))
    .filter((g) => g.items.length);
  const rest = items.filter((n) => !placed.has(n.id));
  return rest.length ? [...groups, { label: 'More', items: rest }] : groups;
}
