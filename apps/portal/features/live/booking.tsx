'use client';
import { BookingSummary } from '../../components/booking-summary';
import { AppointmentCalendar } from './appointment-calendar';
import { useLanguage, hospitalConversion } from '@hms/ui';
import type { PolicyDocument } from '@hms/types';
import { useEffect, useRef, useState } from 'react';
import { Brand, Button, Field, Notice, Badge, Icon, L } from '@hms/ui';
import { api, localDay, when, rupees, human, message, type BookingRecord } from './client';
import { CancelBookingButton, PolicyExplanation } from './manage-booking';
import { v3, type CancellationPolicy } from './v3-client';
import { Captcha } from './captcha';
import { MoveAppointment, InvoiceButton } from './extended';
type Doctor = {
  id: string;
  slug: string;
  name: string;
  specialty: string;
  qualifications?: string;
  feePaise: number;
};
type Slot = { id: string; startsAt: string; endsAt: string };
type Catalog = {
  branchId: string;
  timezone?: string;
  bookingEnabled: boolean;
  onlineEnabled: boolean;
  doctors: Doctor[];
};
type GatewayOrder = { keyId: string; orderId: string; amount: number; currency: string };
type CheckoutResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type Checkout = { open: () => void; on: (event: string, cb: () => void) => void };
type CheckoutCtor = new (options: Record<string, unknown>) => Checkout;
let loadingScript: Promise<void> | null = null;
function loadCheckout() {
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
async function checkout(id: string, onUpdate: () => Promise<void>, onError: (m: string) => void) {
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
export function BookingRecords({
  rows,
  refresh,
  externalBusy = false,
}: {
  rows: BookingRecord[];
  refresh: () => Promise<void>;
  externalBusy?: boolean;
}) {
  const [busy, setBusy] = useState(''),
    [err, setErr] = useState(''),
    [printId, setPrintId] = useState(''),
    [location, setLocation] = useState<{ name?: string; address?: string; arrivalInstructions?: string }>({});
  useEffect(() => {
    void api<typeof location>('public/settings')
      .then((v) => setLocation(v || {}))
      .catch(() => {});
  }, []);
  const locked = useRef(false);
  async function action(row: BookingRecord, kind: 'pay' | 'recover') {
    if (locked.current || externalBusy) return;
    locked.current = true;
    setBusy(row.id);
    setErr('');
    try {
      if (kind === 'pay') await checkout(row.id, refresh, setErr);
      else if (row.orderId) await api('payments/recover', { orderId: row.orderId });
      await refresh();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy('');
      locked.current = false;
    }
  }
  return (
    <div className={`stack booking-records ${printId ? 'has-print-selection' : ''}`}>
      {err && (
        <div role="alert" className="form-error">
          {err}
        </div>
      )}
      {rows.length === 0 && (
        <Notice>
          <L en="No bookings yet." />
        </Notice>
      )}
      {rows.map((r) => (
        <article className={`surface live-record ${printId === r.id ? 'selected-print' : ''}`} key={r.id}>
          <header className="appointment-print-heading">
            <Brand />
            <h2>{location.name || 'RM Hospital'}</h2>
            <p>{location.address}</p>
          </header>
          <div className="live-card-head">
            <div>
              <h3>{r.doctor}</h3>
              <p>
                {when(r.startsAt)} · {r.patient}
              </p>
            </div>
            <Badge tone={r.status === 'confirmed' ? 'green' : r.status === 'held' ? 'amber' : 'neutral'}>
              {human(r.status)}
            </Badge>
          </div>
          <dl className="live-dl">
            <dt>
              <L en="Booking reference" />
            </dt>
            <dd>{r.reference}</dd>
            <dt>
              <L en="Patient number" />
            </dt>
            <dd>{r.mrn || '—'}</dd>
            <dt>
              <L en="Consultation" />
            </dt>
            <dd>{rupees(r.feePaise)}</dd>
            <dt>
              <L en="Payment" />
            </dt>
            <dd>{human(r.paymentStatus)}</dd>
            <dt>
              <L en="Invoice reference" />
            </dt>
            <dd>{r.invoiceNumber}</dd>
          </dl>
          {r.status === 'held' && r.expiresAt && (
            <p className="text-sm">
              Slot held until {when(r.expiresAt)}. Confirmation requires captured payment.
            </p>
          )}
          {['needs_review', 'order_pending_review'].includes(r.paymentStatus) && (
            <Notice tone="warning">
              <L
                en={
                  'Payment requires review. Do not make another payment until reception has checked your booking.'
                }
              />
            </Notice>
          )}
          <p className="appointment-arrival">{location.arrivalInstructions}</p>
          <div className="live-actions">
            {r.status === 'held' && r.paymentStatus === 'unpaid' && r.paymentChoice === 'online' && (
              <Button disabled={!!busy || externalBusy} onClick={() => void action(r, 'pay')}>
                {busy === r.id ? 'Processing…' : 'Pay securely'}
              </Button>
            )}
            {r.orderId && r.paymentStatus !== 'paid' && (
              <Button
                disabled={!!busy || externalBusy}
                variant="secondary"
                onClick={() => void action(r, 'recover')}
              >
                <L en="Check payment" />
              </Button>
            )}
            <CancelBookingButton row={r} onDone={refresh} disabled={!!busy || externalBusy} />
            {r.status === 'confirmed' && (
              <Button
                variant="secondary"
                onClick={() => {
                  setPrintId(r.id);
                  requestAnimationFrame(() => window.print());
                }}
              >
                <L en="Print confirmation" />
              </Button>
            )}
            {!r.delegated && <InvoiceButton id={r.id} />}
            {r.status === 'confirmed' && !r.delegated && <MoveAppointment id={r.id} onDone={refresh} />}
          </div>
        </article>
      ))}
    </div>
  );
}
export function LiveBooking({
  websiteUrl,
  initialDoctor,
  localSynthetic = false,
}: {
  websiteUrl: string;
  initialDoctor?: string;
  localSynthetic?: boolean;
}) {
  const language = useLanguage();
  const [family, setFamily] = useState<
      {
        id: string;
        name: string;
        mrn: string;
        birthDate: string | null;
        sex: string;
        relationship: string;
        expiresAt: string;
      }[]
    >([]),
    [familyGrantId, setFamilyGrantId] = useState(''),
    [accountReference, setAccountReference] = useState('');
  const [identity, setIdentity] = useState<{
      name: string;
      mrn: string;
      birthDate: string | null;
      dobBasis: string;
      sex: string;
    } | null>(null),
    [email, setEmail] = useState('');
  const [documents, setDocuments] = useState<PolicyDocument[]>([]),
    [termsAccepted, setTermsAccepted] = useState(false),
    [dates, setDates] = useState<string[]>([]),
    [datesLoading, setDatesLoading] = useState(false),
    [loaded, setLoaded] = useState(false),
    [availabilityRefresh, setAvailabilityRefresh] = useState(0);
  const privacy = documents.find((p) => p.kind === 'privacy'),
    terms = documents.find((p) => p.kind === 'terms'),
    refund = documents.find((p) => p.kind === 'refund');
  const noticeVersion = privacy?.version || '',
    noticeUrl = websiteUrl + '/policies/privacy';
  const [policy, setPolicy] = useState<CancellationPolicy | null>(null),
    [policyAccepted, setPolicyAccepted] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [doctor, setDoctor] = useState(''),
    [date, setDate] = useState(localDay),
    [slots, setSlots] = useState<Slot[]>([]),
    [slot, setSlot] = useState(''),
    [name, setName] = useState(''),
    [dobBasis, setDobBasis] = useState<'exact' | 'estimated' | 'unknown'>('exact'),
    [birth, setBirth] = useState(''),
    [ageYears, setAgeYears] = useState(''),
    [sex, setSex] = useState('unknown'),
    [phone, setPhone] = useState('+91'),
    [code, setCode] = useState(''),
    [sent, setSent] = useState(false),
    [verified, setVerified] = useState(false),
    [captcha, setCaptcha] = useState(''),
    [reset, setReset] = useState(0),
    [consent, setConsent] = useState(false),
    [adult, setAdult] = useState(false),
    [payment, setPayment] = useState<'online' | 'hospital'>('hospital'),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [slotLoading, setSlotLoading] = useState(false),
    [error, setError] = useState(''),
    [records, setRecords] = useState<BookingRecord[]>([]);
  const conversionSent = useRef(false);
  const request = useRef(''),
    locked = useRef(false);
  const refresh = async () => setRecords(await api<BookingRecord[]>('bookings'));
  useEffect(() => {
    let active = true;
    api<PolicyDocument[]>('public/policies')
      .then((p) => active && setDocuments(p))
      .catch((e) => active && setError(message(e)));
    v3<CancellationPolicy | null>('policy')
      .then((p) => {
        if (active) setPolicy(p);
      })
      .catch((e) => active && setError(message(e)));
    api<Catalog | null>('catalog')
      .then((c) => {
        if (!active) return;
        setCatalog(c);
        setDoctor(
          initialDoctor
            ? c?.doctors.find((d) => d.slug === initialDoctor)?.id || ''
            : c?.doctors[0]?.id || '',
        );
        if (initialDoctor && !c?.doctors.some((d) => d.slug === initialDoctor))
          setError('This doctor profile is unavailable. Please select a published doctor.');
      })
      .catch((e) => active && setError(message(e)))
      .finally(() => active && setLoaded(true));
    api<{ phoneVerified: boolean; accountReference?: string }>('auth/session')
      .then((s) => {
        if (active) {
          setVerified(s.phoneVerified);
          setAccountReference(s.accountReference || '');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialDoctor]);
  useEffect(() => {
    if (!doctor) return;
    let active = true;
    setDatesLoading(true);
    api<string[]>(`dates?doctor=${encodeURIComponent(doctor)}&from=${localDay()}`)
      .then((v) => {
        if (active) {
          setDates(v);
          setDate(v[0] || localDay());
        }
      })
      .catch((e) => active && setError(message(e)))
      .finally(() => active && setDatesLoading(false));
    return () => {
      active = false;
    };
  }, [doctor]);
  useEffect(() => {
    setSlot('');
    setSlots([]);
    if (!doctor || !date) return;
    let active = true;
    setSlotLoading(true);
    api<Slot[]>(`slots?doctor=${encodeURIComponent(doctor)}&date=${encodeURIComponent(date)}`)
      .then((v) => active && setSlots(v))
      .catch((e) => active && setError(message(e)))
      .finally(() => active && setSlotLoading(false));
    return () => {
      active = false;
    };
  }, [doctor, date, availabilityRefresh]);
  async function run(task: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(message(e));
      if (/slot|availability|available|fee|policy/i.test(message(e))) {
        setStep(0);
        setAvailabilityRefresh((v) => v + 1);
        setTermsAccepted(false);
        setPolicyAccepted(false);
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!verified) return;
    let active = true;
    api<typeof family>('patient/family-grants')
      .then((g) => active && setFamily(g))
      .catch(() => {});
    api<{ name: string; mrn: string; birthDate: string | null; dobBasis: string; sex: string } | null>(
      'patient/identity',
    )
      .then((p) => {
        if (active && p) {
          setIdentity(p);
          setName(p.name);
          setBirth(p.birthDate || '');
          setDobBasis(p.birthDate ? 'exact' : 'unknown');
          setSex(p.sex || 'unknown');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [verified]);
  const d = catalog?.doctors.find((d) => d.id === doctor),
    chosen = slots.find((s) => s.id === slot);
  async function reserve() {
    if (
      !d ||
      !slot ||
      !name.trim() ||
      !adult ||
      !consent ||
      !verified ||
      !policy ||
      !policyAccepted ||
      !privacy?.id ||
      !terms?.id ||
      !refund?.id ||
      !termsAccepted
    )
      return;
    await run(async () => {
      if (!request.current) request.current = crypto.randomUUID();
      const booking = await api<BookingRecord>('bookings/create', {
        slotId: slot,
        name,
        payment,
        requestId: request.current,
        expectedFeePaise: d.feePaise,
        policyVersion: policy.version,
        privacyId: privacy!.id,
        termsId: terms!.id,
        refundId: refund!.id,
        termsAccepted,
        privacyAccepted: consent,
        language,
        familyGrantId: familyGrantId || null,
        adult,
        consent,
        dobBasis,
        birthDate: dobBasis === 'exact' ? birth : null,
        ageYears: dobBasis === 'estimated' ? Number(ageYears) : null,
        sex,
      });
      if (!familyGrantId && email.trim())
        await api('patient/email', { email: email.trim() }).catch(() =>
          setError('Appointment saved. Optional email could not be saved. Update it with reception.'),
        );
      setRecords([booking]);
      setStep(3);
      if (booking.status === 'confirmed' && !conversionSent.current) {
        hospitalConversion('appointment_confirmed', language);
        conversionSent.current = true;
      }
      await refresh().catch(() => {});
      if (payment === 'online' && booking.status === 'held') await checkout(booking.id, refresh, setError);
    });
  }
  return (
    <div className="booking-page">
      <header className="booking-header">
        <div className="booking-header-inner">
          <Brand
            name={process.env.NEXT_PUBLIC_HOSPITAL_NAME || 'Hospital'}
            href={websiteUrl}
            sub="Appointments"
          />
          <div className="live-actions">
            <a className="back-link" href="/manage-booking">
              <L en="Manage booking" />
            </a>
            <a className="back-link" href="/my-bookings">
              <L en="My bookings" />
            </a>
            <a className="back-link" href={websiteUrl}>
              <L en="Website" />
            </a>
          </div>
        </div>
      </header>
      <main id="main" className="booking-container booking-container-live">
        <div className="booking-intro">
          <span className="eyebrow">
            <L en="Appointments" />
          </span>
          <h1>
            <L en="Book your visit" />
          </h1>
          <p>
            <L en="Choose an available appointment and verify your mobile number." />
          </p>
        </div>
        <ol className="booking-steps">
          {['Doctor & time', 'Verify identity', 'Review & payment', 'Your booking'].map((s, i) => (
            <li className={i === step ? 'active' : i < step ? 'done' : ''} key={s}>
              <span>{i < step ? <Icon name="check" size={15} /> : i + 1}</span>
              <strong>
                <L en={s} />
              </strong>
            </li>
          ))}
        </ol>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {!loaded && (
          <div className="booking-skeleton" role="status">
            <L en="Loading appointment availability…" />
          </div>
        )}
        {loaded && !catalog && (
          <Notice>
            <L en={'Appointment services are not configured. Please contact reception.'} />
          </Notice>
        )}
        {catalog && !catalog.bookingEnabled && (
          <Notice tone="warning">
            <L en="Online booking is currently closed. Contact the hospital." />
          </Notice>
        )}
        {catalog?.bookingEnabled && (
          <div className="booking-grid">
            <section className="surface booking-panel stack">
              <h2>
                <L
                  en={
                    [
                      'Choose your appointment',
                      verified ? 'Patient details' : 'Verify your mobile',
                      'Review and reserve',
                      'Your appointments',
                    ][step]
                  }
                />
              </h2>
              {step === 0 && (
                <>
                  <Field label="Doctor">
                    <select value={doctor} onChange={(e) => setDoctor(e.target.value)}>
                      <option value="">
                        <L en="Select doctor" />
                      </option>
                      {catalog.doctors.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} — {x.specialty}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="appointment-picker">
                    <div className="appointment-date-pane">
                      <AppointmentCalendar
                        dates={dates}
                        value={date}
                        onChange={setDate}
                        timezone={catalog.timezone || 'Asia/Kolkata'}
                        loading={datesLoading}
                      />
                    </div>
                    <div className="appointment-time-pane">
                      <div className="live-card-head">
                        <h3>
                          <L en="Available times" />
                        </h3>
                        <button
                          className="back-link"
                          type="button"
                          disabled={slotLoading}
                          onClick={() => setAvailabilityRefresh((v) => v + 1)}
                        >
                          <L en="Refresh availability" />
                        </button>
                      </div>
                      {slotLoading ? (
                        <div className="booking-skeleton" role="status">
                          <L en="Checking availability…" />
                        </div>
                      ) : slots.length === 0 ? (
                        <Notice>
                          <L en={'No available appointments on this date.'} />
                        </Notice>
                      ) : (
                        ['Morning', 'Afternoon', 'Evening'].map((period, i) => {
                          const group = slots.filter((s) => {
                            const hour = Number(
                              new Intl.DateTimeFormat('en-GB', {
                                timeZone: catalog.timezone || 'Asia/Kolkata',
                                hour: '2-digit',
                                hourCycle: 'h23',
                              }).format(new Date(s.startsAt)),
                            );
                            return i === 0 ? hour < 12 : i === 1 ? hour >= 12 && hour < 17 : hour >= 17;
                          });
                          return group.length ? (
                            <fieldset className="slot-period" key={period}>
                              <legend>
                                <L en={period} />
                              </legend>
                              <div className="slot-grid">
                                {group.map((s) => (
                                  <button
                                    type="button"
                                    className={`slot-btn ${slot === s.id ? 'selected' : ''}`}
                                    aria-pressed={slot === s.id}
                                    key={s.id}
                                    onClick={() => setSlot(s.id)}
                                  >
                                    {new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
                                      timeZone: catalog.timezone || 'Asia/Kolkata',
                                      timeStyle: 'short',
                                    }).format(new Date(s.startsAt))}
                                  </button>
                                ))}
                              </div>
                            </fieldset>
                          ) : null;
                        })
                      )}
                    </div>
                  </div>
                  <Button
                    disabled={!slot}
                    onClick={() => {
                      hospitalConversion('appointment_started', language);
                      setStep(1);
                      setError('');
                    }}
                  >
                    <L en="Continue" />
                  </Button>
                </>
              )}
              {step === 1 && (
                <>
                  {!verified ? (
                    <div className="booking-verification stack">
                      <div className="verification-intro">
                        <span className="icon-tile">
                          <Icon name="shield" />
                        </span>
                        <p>
                          <L
                            en="Start with your mobile number. We’ll verify it before asking for patient details."
                            hi="पहले अपना मोबाइल नंबर दें। रोगी का विवरण पूछने से पहले हम इसे सत्यापित करेंगे।"
                          />
                        </p>
                      </div>
                      <Field label="Mobile number (with country code)">
                        <input
                          type="tel"
                          autoComplete="tel"
                          value={phone}
                          disabled={sent || busy}
                          onChange={(e) => setPhone(e.target.value)}
                        />
                      </Field>
                      {!sent ? (
                        <>
                          {localSynthetic ? (
                            <p className="booking-local-hint">
                              Local test: +919000000001 · code 123456. No SMS is sent.
                            </p>
                          ) : (
                            <Captcha onToken={setCaptcha} resetKey={reset} />
                          )}
                          <Button
                            disabled={
                              busy || (!captcha && !localSynthetic) || !/^\+[1-9]\d{7,14}$/.test(phone)
                            }
                            onClick={() =>
                              void run(async () => {
                                try {
                                  await api('auth/otp', {
                                    phone,
                                    captchaToken: localSynthetic ? 'local-synthetic' : captcha,
                                  });
                                  setSent(true);
                                } finally {
                                  setCaptcha('');
                                  setReset((v) => v + 1);
                                }
                              })
                            }
                          >
                            <L
                              en={busy ? 'Sending code…' : 'Send verification code'}
                              hi={busy ? 'कोड भेज रहे हैं…' : 'सत्यापन कोड भेजें'}
                            />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Field label="6-digit SMS code">
                            <input
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              value={code}
                              maxLength={6}
                              onChange={(e) => setCode(e.target.value)}
                            />
                          </Field>
                          <Button
                            disabled={busy || !/^\d{6}$/.test(code)}
                            onClick={() =>
                              void run(async () => {
                                await api('auth/verify-otp', { phone, code });
                                setVerified(true);
                              })
                            }
                          >
                            <L en="Verify code" />
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busy}
                            onClick={() => {
                              setSent(false);
                              setCode('');
                            }}
                          >
                            <L en="Change number / resend" />
                          </Button>
                        </>
                      )}
                      <p className="booking-privacy-note">
                        <L
                          en="Your mobile is used to verify your account."
                          hi="आपके खाते के सत्यापन के लिए मोबाइल का उपयोग होता है।"
                        />{' '}
                        <a href={noticeUrl} target="_blank" rel="noopener noreferrer">
                          <L en="Privacy policy" />
                        </a>
                      </p>
                      <Button variant="secondary" onClick={() => setStep(0)}>
                        <L en="Back" />
                      </Button>
                    </div>
                  ) : (
                    <div className="patient-details-grid">
                      <div className="verified-account">
                        <Icon name="check" size={16} />
                        <span>
                          <L en="Mobile verified" hi="मोबाइल सत्यापित" />
                          {identity && !familyGrantId ? ` · ${identity.mrn}` : ''}
                        </span>
                      </div>
                      {family.length > 0 && (
                        <Field label="Booking for">
                          <select
                            value={familyGrantId}
                            onChange={(e) => {
                              const value = e.target.value;
                              setFamilyGrantId(value);
                              const p = value ? family.find((x) => x.id === value) : identity;
                              setName(p?.name || '');
                              setBirth(p?.birthDate || '');
                              setDobBasis(p?.birthDate ? 'exact' : 'unknown');
                              setSex(p?.sex || 'unknown');
                            }}
                          >
                            <option value="">Myself</option>
                            {family.map((g) => (
                              <option value={g.id} key={g.id}>
                                {g.name} · {g.relationship}
                              </option>
                            ))}
                          </select>
                        </Field>
                      )}
                      <Field label="Patient full name">
                        <input
                          required
                          maxLength={100}
                          autoComplete="name"
                          disabled={!!familyGrantId}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </Field>
                      <Field label="Sex">
                        <select value={sex} onChange={(e) => setSex(e.target.value)}>
                          <option value="unknown">
                            <L en="Prefer not to say" />
                          </option>
                          <option value="female">
                            <L en="Female" />
                          </option>
                          <option value="male">
                            <L en="Male" />
                          </option>
                          <option value="other">
                            <L en="Other" />
                          </option>
                        </select>
                      </Field>
                      <Field label="Birth information">
                        <select
                          value={dobBasis}
                          onChange={(e) => setDobBasis(e.target.value as typeof dobBasis)}
                        >
                          <option value="exact">
                            <L en="Exact date" />
                          </option>
                          <option value="estimated">
                            <L en="I only know my age" />
                          </option>
                          <option value="unknown">
                            <L en="Prefer not to say" />
                          </option>
                        </select>
                      </Field>
                      {dobBasis === 'exact' && (
                        <Field label="Birth date">
                          <input
                            type="date"
                            required
                            min="1900-01-01"
                            max={
                              familyGrantId
                                ? localDay()
                                : new Date(new Date().setFullYear(new Date().getFullYear() - 18))
                                    .toISOString()
                                    .slice(0, 10)
                            }
                            autoComplete="bday"
                            value={birth}
                            onChange={(e) => setBirth(e.target.value)}
                          />
                        </Field>
                      )}
                      {dobBasis === 'estimated' && (
                        <Field label="Age in years">
                          <input
                            type="number"
                            required
                            min={18}
                            max={120}
                            value={ageYears}
                            onChange={(e) => setAgeYears(e.target.value)}
                          />
                        </Field>
                      )}
                      <details className="optional-patient-fields">
                        <summary>
                          <L
                            en="Optional email & family booking help"
                            hi="वैकल्पिक ईमेल और परिवार की बुकिंग सहायता"
                          />
                        </summary>
                        <div className="optional-patient-content">
                          <Field label="Optional email">
                            <input
                              type="email"
                              value={email}
                              maxLength={254}
                              autoComplete="email"
                              onChange={(e) => setEmail(e.target.value)}
                            />
                          </Field>
                          {!family.length && (
                            <>
                              <p>
                                <L
                                  en="For a family member, reception must register the patient and verify your authority. A shared mobile does not grant access to another patient’s records."
                                  hi="परिवार के सदस्य के लिए रिसेप्शन रोगी का पंजीकरण और आपके अधिकार का सत्यापन करेगा। साझा मोबाइल से दूसरे रोगी के रिकॉर्ड की पहुँच नहीं मिलती।"
                                />
                              </p>
                              <small>
                                Account verification reference:{' '}
                                {accountReference || 'Available after sign-in'}
                              </small>
                              <a href={`${websiteUrl}/contact`}>
                                <L en="Contact reception" />
                              </a>
                            </>
                          )}
                        </div>
                      </details>
                      {familyGrantId && (
                        <p className="family-booking-note">
                          Authorised family booking only. Clinical records remain restricted.
                        </p>
                      )}
                      <label className="check-field patient-adult">
                        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
                        <L
                          en="I am at least 18 and authorised to book for the selected patient."
                          hi="मेरी उम्र कम से कम 18 वर्ष है और मैं चुने गए रोगी के लिए बुकिंग करने को अधिकृत हूँ।"
                        />
                      </label>
                      <div className="live-actions booking-step-actions">
                        <Button variant="secondary" onClick={() => setStep(0)}>
                          <L en="Back" />
                        </Button>
                        <Button
                          disabled={
                            !verified ||
                            !adult ||
                            name.trim().length < 2 ||
                            (dobBasis === 'exact' && !birth) ||
                            (!familyGrantId &&
                              dobBasis === 'estimated' &&
                              !(Number(ageYears) >= 18 && Number(ageYears) <= 120)) ||
                            (!!email && !/^[^ @]+@[^ @]+\.[^ @]+$/.test(email))
                          }
                          onClick={() => setStep(2)}
                        >
                          <L en="Review appointment" hi="अपॉइंटमेंट की समीक्षा करें" />
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {step === 2 && (
                <>
                  <div className="review-row">
                    <span>
                      <L en="Patient" />
                    </span>
                    <strong>{name}</strong>
                  </div>
                  <div className="review-row">
                    <span>
                      <L en="Visit" />
                    </span>
                    <strong>{chosen && when(chosen.startsAt)}</strong>
                  </div>
                  <div className="review-row">
                    <span>
                      <L en="Consultation" />
                    </span>
                    <strong>{d && rupees(d.feePaise)}</strong>
                  </div>
                  <label className="payment-option">
                    <input
                      type="radio"
                      name="pay"
                      checked={payment === 'hospital'}
                      onChange={() => setPayment('hospital')}
                    />
                    <L en="Pay at hospital" />
                  </label>
                  {catalog.onlineEnabled && !!d?.feePaise && (
                    <label className="payment-option">
                      <input
                        type="radio"
                        name="pay"
                        checked={payment === 'online'}
                        onChange={() => setPayment('online')}
                      />
                      <L en="Pay online using Razorpay" />
                    </label>
                  )}
                  <label className="check-field">
                    <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    <span>
                      <L en="I acknowledge the" hi="मैं" />{' '}
                      <a className="back-link" href={noticeUrl} target="_blank" rel="noopener noreferrer">
                        <L en="privacy policy" hi="गोपनीयता नीति" />
                      </a>{' '}
                      ({noticeVersion}){' '}
                      <L
                        en="and understand how my information is used for this visit."
                        hi="और इस मुलाकात के लिए जानकारी के उपयोग को समझता/समझती हूँ।"
                      />
                    </span>
                  </label>
                  <label className="check-field">
                    <input
                      type="checkbox"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                    />
                    <span>
                      <L en="I accept the terms and conditions" />{' '}
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={`${websiteUrl}/policies/terms?version=${encodeURIComponent(terms?.version || '')}&lang=${language}`}
                      >
                        ({terms?.version || 'Unavailable'})
                      </a>
                    </span>
                  </label>
                  <div className="stack">
                    {policy && refund?.id ? (
                      <>
                        <PolicyExplanation policy={policy} />
                        <label className="check-field">
                          <input
                            type="checkbox"
                            checked={policyAccepted}
                            onChange={(e) => setPolicyAccepted(e.target.checked)}
                          />
                          <L
                            en="I have read and accept this cancellation and refund policy."
                            hi="मैंने रद्दीकरण और धनवापसी नीति पढ़ ली है और इसे स्वीकार करता/करती हूँ।"
                          />
                        </label>
                      </>
                    ) : (
                      <Notice tone="warning">
                        <L
                          en="Cancellation policy is unavailable. Booking is disabled."
                          hi="रद्दीकरण नीति उपलब्ध नहीं है। बुकिंग बंद है।"
                        />
                      </Notice>
                    )}
                  </div>
                  <Notice>
                    <L en="Online payment reserves the selected slot for up to ten minutes. If payment is delayed, check your booking before paying again." />
                  </Notice>
                  <div className="live-actions">
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        request.current = '';
                        setStep(1);
                      }}
                    >
                      <L en="Back" />
                    </Button>
                    <Button
                      disabled={
                        busy ||
                        !consent ||
                        !policy ||
                        !policyAccepted ||
                        !termsAccepted ||
                        !privacy?.id ||
                        !terms?.id ||
                        !refund?.id
                      }
                      onClick={() => void reserve()}
                    >
                      {busy ? 'Reserving…' : payment === 'online' ? 'Reserve & pay' : 'Confirm appointment'}
                    </Button>
                  </div>
                </>
              )}
              {step === 3 && (
                <>
                  <BookingRecords rows={records} refresh={refresh} externalBusy={busy} />
                  <div className="live-actions">
                    <Button disabled={busy} variant="secondary" onClick={() => void run(refresh)}>
                      <L en="Refresh status" />
                    </Button>
                    <Button href="/my-bookings">
                      <L en="My bookings" />
                    </Button>
                  </div>
                </>
              )}
            </section>
            <aside className="surface booking-summary stack">
              <BookingSummary total={d ? rupees(d.feePaise) : undefined}>
                <h3>
                  <L en="Appointment summary" />
                </h3>
                <p>{d?.name || 'Select a doctor'}</p>
                <p>{d?.specialty}</p>
                <div className="review-row">
                  <span>
                    <L en="Date" />
                  </span>
                  <strong>{date}</strong>
                </div>
                <div className="review-row">
                  <span>
                    <L en="Time" />
                  </span>
                  <strong>{chosen ? when(chosen.startsAt) : 'Not selected'}</strong>
                </div>
                <div className="summary-total">
                  <span>
                    <L en="Consultation" />
                  </span>
                  <strong>{d ? rupees(d.feePaise) : '—'}</strong>
                </div>
                <Notice>
                  <L en="For emergencies or urgent symptoms, contact local emergency services instead of online booking." />
                </Notice>
              </BookingSummary>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
export function MyBookings({ websiteUrl }: { websiteUrl: string }) {
  const [rows, setRows] = useState<BookingRecord[]>([]),
    [error, setError] = useState(''),
    [loaded, setLoaded] = useState(false);
  const refresh = async () => {
    setRows(await api<BookingRecord[]>('bookings'));
    setLoaded(true);
    setError('');
  };
  useEffect(() => {
    void refresh().catch((e) => {
      setLoaded(true);
      setError(message(e));
    });
  }, []);
  return (
    <main id="main" className="booking-container stack">
      <a className="back-link" href="/patient">
        <L en={'Patient records & preferences'} />
      </a>
      <Brand name={process.env.NEXT_PUBLIC_HOSPITAL_NAME || 'Hospital'} href={websiteUrl} />
      <div className="live-card-head">
        <h1>
          <L en="My appointments" />
        </h1>
        <div className="live-actions">
          <Button href="/book">
            <L en="Book a visit" />
          </Button>
          <Button
            variant="secondary"
            onClick={async () => {
              await api('auth/logout', {});
              window.location.replace('/book');
            }}
          >
            <L en="Sign out" />
          </Button>
        </div>
      </div>
      {error && (
        <Notice tone="warning">
          {error}{' '}
          <a href="/book" className="back-link">
            <L en="Verify your mobile to continue." />
          </a>
        </Notice>
      )}
      {loaded && !error && (
        <>
          <BookingRecords rows={rows} refresh={refresh} />
          <Button variant="secondary" onClick={() => void refresh().catch((e) => setError(message(e)))}>
            <L en="Refresh status" />
          </Button>
        </>
      )}
    </main>
  );
}
