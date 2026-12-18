'use client';
export type Entry = {
  id: string;
  token: number;
  tokenLabel: string;
  state: string;
  priority: number;
  priorityReason: string | null;
  source: string;
  doctorId: string;
  doctorName: string;
  enteredAt: string;
  calledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  callCount: number;
  appointmentId: string;
  reference: string;
  appointmentStatus: string;
  patient: string;
  mrn: string;
  invoiceStatus: string | null;
  feePaise: number;
  waitingMinutes: number | null;
  consultMinutes: number | null;
};
export type Expected = {
  id: string;
  reference: string;
  source: string;
  patient: string;
  mrn: string;
  doctorName: string;
  startsAt: string;
  invoiceStatus: string | null;
  feePaise: number;
};
export type Summary = Record<
  | 'booked'
  | 'expected'
  | 'waiting'
  | 'inConsultation'
  | 'completed'
  | 'noShow'
  | 'cancelled'
  | 'walkIns'
  | 'online'
  | 'followUps',
  number
>;
export type Board = { date: string; scope: string; entries: Entry[]; expected: Expected[]; summary: Summary };
export type DoctorRow = {
  id: string;
  name: string;
  dailyLimit: number | null;
  walkinLimit: number | null;
  availableNow: boolean;
  schedules: { id: string; weekday: number; start: string; end: string; minutes: number }[];
  breaks: { id: string; weekday: number; start: string; end: string; label: string }[];
};
export type Overview = {
  settings: {
    walkinEnabled: boolean;
    walkinDailyLimit: number;
    sameDayBooking: boolean;
    bookingCutoffMinutes: number;
    maxAdvanceDays: number;
    followupWindowDays: number;
    queueOrdering: string;
  };
  doctors: DoctorRow[];
  holidays: { id: string; date: string; label: string }[];
};
export type PatientHit = {
  id: string;
  mrn: string;
  name: string;
  birthDate: string | null;
  dobBasis: string;
  sex: string | null;
  ageYears: number | null;
  phoneHint: string | null;
  activeVisits: { id: string; reference: string; status: string; doctor: string; source: string }[] | null;
};
export type Candidate = {
  id: string;
  mrn: string;
  name: string;
  reason: string;
  blocking: boolean;
  birthDate: string | null;
};

export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const stateTone: Record<string, 'neutral' | 'green' | 'amber' | 'blue' | 'red' | 'teal'> = {
  expected: 'neutral',
  checked_in: 'blue',
  waiting: 'blue',
  requeued: 'blue',
  called: 'amber',
  in_consultation: 'teal',
  completed: 'green',
  skipped: 'amber',
  no_show: 'red',
  cancelled: 'red',
};
export const sourceLabel: Record<string, string> = {
  online: 'Online booking',
  reception: 'Reception booking',
  walk_in: 'Walk-in',
  follow_up: 'Follow-up',
};

export const ageText = (p: { ageYears: number | null; dobBasis: string }) =>
  p.ageYears === null ? 'Age unknown' : `${p.dobBasis === 'estimated' ? '~' : ''}${p.ageYears} y`;
export const reasonText: Record<string, string> = {
  same_name_and_birth_date: 'Same name and date of birth',
  same_name_and_phone: 'Same name and phone number',
  similar_name_and_birth_date: 'Similar name, same date of birth',
  similar_name_and_phone: 'Similar name, same phone number',
  shared_phone: 'Shares a phone number (family members often do)',
};
