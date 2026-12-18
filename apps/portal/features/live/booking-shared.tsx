'use client';
export type Doctor = {
  id: string;
  slug: string;
  name: string;
  specialty: string;
  qualifications?: string;
  feePaise: number;
};
export type Slot = { id: string; startsAt: string; endsAt: string };
export type Catalog = {
  branchId: string;
  timezone?: string;
  bookingEnabled: boolean;
  onlineEnabled: boolean;
  doctors: Doctor[];
};
export type GatewayOrder = { keyId: string; orderId: string; amount: number; currency: string };
export type CheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
export type Checkout = { open: () => void; on: (event: string, cb: () => void) => void };
export type CheckoutCtor = new (options: Record<string, unknown>) => Checkout;
