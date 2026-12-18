'use client';
import { human } from './client';
export type Money = {
  invoiceStatus: string;
  totalPaise: number;
  chargesPaise: number;
  discountsPaise: number;
  creditNotesPaise: number;
  netPaise: number;
  receivedPaise: number;
  refundedPaise: number;
  transferredOutPaise: number;
  netReceivedPaise: number;
  balancePaise: number;
  overpaidPaise: number;
};
export type Header = {
  legalName: string;
  branch: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  gstRegistered: boolean;
  gstin: string | null;
  taxNote: string | null;
};
export type Detail = {
  header: Header;
  invoice: {
    id: string;
    number: string;
    status: string;
    issuedAt: string;
    appointmentId: string;
    reference: string;
    appointmentStatus: string;
    source: string;
  };
  patient: { name: string; mrn: string };
  doctor: string;
  items: { description: string; quantity: number; unitPaise: number; totalPaise: number }[];
  adjustments: {
    kind: string;
    description: string;
    quantity: number;
    amountPaise: number;
    reason: string | null;
    at: string;
  }[];
  payments: {
    id: string;
    method: string;
    label: string | null;
    reference: string | null;
    amountPaise: number;
    status: string;
    applied: boolean;
    at: string | null;
    receiptId: string | null;
    receiptNumber: string | null;
    by: string | null;
  }[];
  refunds: { id: string; status: string; kind: string; amountPaise: number; at: string; paymentId: string }[];
  creditNotes: {
    id: string;
    number: string;
    kind: string;
    amountPaise: number;
    reason: string;
    at: string;
  }[];
  reversals: { id: string; status: string; paymentId: string; reason: string }[];
  money: Money;
};
export type Found = {
  appointmentId: string;
  reference: string;
  appointmentStatus: string;
  source: string;
  invoiceNumber: string;
  invoiceStatus: string;
  patient: string;
  mrn: string;
  doctor: string;
  issuedAt: string;
  money: Money;
};
export type Service = { id: string; code: string; name: string; pricePaise: number; active: boolean };
export type FinanceSettings = {
  fyStartMonth: number;
  numberScope: string;
  invoicePrefix: string;
  receiptPrefix: string;
  creditNotePrefix: string;
  gstRegistered: boolean;
  gstin: string | null;
  taxNote: string | null;
  refundEtaMinDays: number;
  refundEtaMaxDays: number;
  discountApprovalPaise: number;
  offlineMethods: string[];
  legalName: string | null;
  addressText: string | null;
  phone: string | null;
  email: string | null;
  services: Service[];
};
export const methods: [string, string][] = [
  ['cash', 'Cash'],
  ['upi_offline', 'UPI (recorded by staff)'],
  ['card_offline', 'Card (recorded by staff)'],
  ['bank_transfer', 'Bank transfer'],
  ['other_offline', 'Other'],
];
export const needsReference = (m: string) => ['upi_offline', 'card_offline', 'bank_transfer'].includes(m);
export const toPaise = (v: string) => Math.round(Number(v) * 100);
export const fmtMethod = (m: string, label?: string | null) =>
  label ? `${human(m)} (${label})` : m === 'razorpay' ? 'Online (Razorpay)' : human(m);
