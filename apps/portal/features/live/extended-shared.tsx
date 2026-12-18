'use client';
export type Item = {
  medicine: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
};
export type Rx = {
  id: string;
  version: number;
  status: string;
  issuedAt: string | null;
  doctor: string;
  registration: string;
  patient: string;
  mrn: string;
  followUp: string | null;
  released: boolean;
  items: Item[];
  // lifecycle (Phase 1C): only an issued prescription is 'current'
  current?: boolean;
  statusReason?: string | null;
  statusChangedAt?: string | null;
  supersededBy?: string | null;
  replacesId?: string | null;
};
export type Visit = {
  reference: string;
  status: string;
  created_at: string;
  note: string;
  vitals: Record<string, number>[];
  diagnoses: string[];
};
export type Care = {
  patient: string;
  mrn: string;
  status: string;
  history: { kind: string; detail: string; recorded_at: string }[];
  visits: Visit[];
  prescriptions: Rx[];
};
export type Apt = {
  id: string;
  reference: string;
  patient: string;
  doctor: string;
  status: string;
  startsAt: string;
};
export type Doc = {
  id: string;
  original_name: string;
  document_type: string;
  mime_type: string;
  byte_size: number;
  created_at: string;
  patient_visible: boolean;
};
export type Invoice = {
  number: string;
  reference: string;
  status: string;
  issuedAt: string;
  totalPaise: number;
  items: { description: string; quantity: number; unitPaise: number; totalPaise: number }[];
};
export const blank = (): Item => ({ medicine: '', dose: '', frequency: '', duration: '', instructions: '' });
export { useAction } from './shared';
export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="surface ops-panel stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
