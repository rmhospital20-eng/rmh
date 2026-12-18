'use client';
import { api, message } from './client';
import { GatewayOrder, CheckoutResult, CheckoutCtor } from './booking-shared';
let loadingScript: Promise<void> | null = null;
export function loadCheckout() {
  if ((window as unknown as { Razorpay?: CheckoutCtor }).Razorpay) return Promise.resolve();
  if (loadingScript) return loadingScript;
  loadingScript = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loadingScript = null;
      s.remove();
      reject(new Error('Payment checkout could not be loaded.'));
    };
    document.head.appendChild(s);
  });
  return loadingScript;
}
export async function checkout(id: string, onUpdate: () => Promise<void>, onError: (m: string) => void) {
  await loadCheckout();
  const order = await api<GatewayOrder>('payments/order', { appointmentId: id });
  const Razorpay = (window as unknown as { Razorpay?: CheckoutCtor }).Razorpay;
  if (!Razorpay) throw new Error('Payment checkout could not be loaded.');
  await new Promise<void>((resolve) => {
    let finished = false;
    const finish = () => {
      if (!finished) {
        finished = true;
        resolve();
      }
    };
    const instance = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: 'Hospital appointment',
      description: 'Consultation fee',
      theme: { color: '#017478' },
      handler: async (r: CheckoutResult) => {
        try {
          await api('payments/verify', {
            orderId: r.razorpay_order_id,
            paymentId: r.razorpay_payment_id,
            signature: r.razorpay_signature,
          });
        } catch (e) {
          onError(message(e));
        } finally {
          await onUpdate().catch(() => {});
          finish();
        }
      },
      modal: {
        ondismiss: () => {
          void onUpdate()
            .catch(() => {})
            .finally(finish);
        },
      },
      retry: { enabled: true },
    });
    instance.on('payment.failed', () =>
      onError('Payment attempt was unsuccessful. Check the booking status before retrying.'),
    );
    instance.open();
  });
}
