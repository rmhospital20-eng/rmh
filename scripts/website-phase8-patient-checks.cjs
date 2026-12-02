/* global document */
// Real owned Supabase patient/financial contracts; Razorpay transport is explicitly offline, never provider acceptance.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID, randomBytes, createHmac } = require('node:crypto');
const ts = require('typescript');
const S = require('./website-phase8-stack.cjs');
const { portalRequire } = require('./website-phase8-fixtures.cjs');
module.exports = async function ({ F, contexts, pages, call, shot, record, base, sync }) {
  const navigate = async (page, url) => {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
    } catch (error) {
      // A dev Fast Refresh can cancel an in-flight navigation; retry only that transport race once.
      if (!String(error.message).includes('ERR_ABORTED')) throw error;
      await page.goto(url, { waitUntil: 'domcontentloaded' });
    }
  };
  const policy = await F.rpc('anon', 'hms_v4_policy', { p_slug: F.slug, p_branch: 'MAIN' }, false);
  const input = (slot, request = randomUUID()) => ({
    slotId: slot.id,
    name: 'Synthetic Patient',
    payment: 'online',
    requestId: request,
    expectedFeePaise: 47000,
    policyVersion: policy.version,
    privacyId: F.policies.privacy,
    termsId: F.policies.terms,
    refundId: F.policies.refund,
    termsAccepted: true,
    privacyAccepted: true,
    language: 'en',
    familyGrantId: null,
    adult: true,
    consent: true,
    dobBasis: 'exact',
    birthDate: '1990-01-01',
    ageYears: null,
    sex: 'unknown',
  });
  const slot = F.slots[0],
    bookInput = input(slot),
    inputs = { patient: bookInput, otherPatient: input(slot) };
  const testDay = S.sql(
    `SELECT (starts_at AT TIME ZONE 'Asia/Kolkata')::date FROM hms.appointment_slots WHERE id='${slot.id}';`,
  );
  const available = () =>
    F.rpc(
      'anon',
      'hms_available_slots',
      { p_slug: F.slug, p_branch: 'MAIN', p_doctor: F.doctor, p_date: testDay },
      false,
    );
  const dates = await F.rpc(
    'anon',
    'hms_product_dates',
    { p_slug: F.slug, p_branch: 'MAIN', p_doctor: F.doctor, p_from: testDay },
    false,
  );
  assert.ok(dates.includes(testDay));
  const baseline = await available();
  assert.ok(baseline.length >= 2);
  assert.equal((Date.parse(baseline[0].endsAt) - Date.parse(baseline[0].startsAt)) / 60000, 30);
  const holiday = randomUUID();
  S.sql(
    `INSERT INTO hms.branch_holidays(id,organization_id,branch_id,on_date,label) VALUES('${holiday}','${F.org}','${F.branch}','${testDay}','Synthetic closure');`,
  );
  assert.deepEqual(await available(), []);
  S.sql(`DELETE FROM hms.branch_holidays WHERE id='${holiday}' AND organization_id='${F.org}';`);
  const pause = randomUUID(),
    weekday = S.sql(`SELECT extract(dow FROM '${testDay}'::date)::integer;`);
  S.sql(
    `INSERT INTO hms.doctor_breaks(id,organization_id,branch_id,doctor_id,weekday,start_local,end_local,label) VALUES('${pause}','${F.org}','${F.branch}','${F.doctor}',${weekday},'10:00','10:30','Synthetic break');`,
  );
  assert.ok(!(await available()).some((s) => s.id === slot.id));
  S.sql(`DELETE FROM hms.doctor_breaks WHERE id='${pause}' AND organization_id='${F.org}';`);
  record('Actual availability dates, configured 30-minute slots, branch holiday and doctor break exclusions');
  const bad = await contexts.patient.request.post(base + '/api/v1/bookings/create', {
    headers: { Origin: base },
    data: { ...bookInput, expectedFeePaise: 1 },
  });
  assert.notEqual(bad.status(), 200);
  const concurrent = await Promise.allSettled(
    ['patient', 'otherPatient'].map((who) => call(who, '/api/v1/bookings/create', inputs[who])),
  );
  assert.equal(
    concurrent.filter((r) => r.status === 'fulfilled').length,
    1,
    concurrent
      .filter((r) => r.status === 'rejected')
      .map((r) => r.reason.message)
      .join('; '),
  );
  const winner = concurrent[0].status === 'fulfilled' ? 'patient' : 'otherPatient',
    loser = winner === 'patient' ? 'otherPatient' : 'patient',
    booking = concurrent.find((r) => r.status === 'fulfilled').value;
  const originalInput = inputs[winner];
  if (originalInput) {
    const again = await call(winner, '/api/v1/bookings/create', originalInput);
    assert.equal(again.id, booking.id);
  }
  assert.equal(booking.status, 'held');
  assert.ok(!(await available()).some((s) => s.id === slot.id));
  assert.equal(booking.feePaise, 47000);
  assert.match(booking.reference, /^BK-[0-9A-F]{12}$/);
  assert.equal(
    S.sql(
      `SELECT count(*) FROM hms.appointments WHERE slot_id='${slot.id}' AND status IN ('held','confirmed');`,
    ),
    '1',
  );
  record(
    'Actual booking API: authoritative synthetic fee, concurrent capacity-one hold, idempotency and server reference',
  );
  assert.ok(
    (
      await F.users[loser].client.rpc('hms_v4_find_booking', {
        p_slug: F.slug,
        p_branch: 'MAIN',
        p_reference: booking.reference,
        p_identity: 'Synthetic Patient',
      })
    ).data === null,
  );
  record('Booking reference alone does not authorize another authenticated patient');
  const c = pages[winner];
  await c.goto(base + '/book?doctor=synthetic-physician', { waitUntil: 'domcontentloaded' });
  await c.getByRole('heading', { name: 'Book your visit', exact: true }).waitFor();
  await c.locator('.appointment-calendar[aria-busy="false"]').waitFor();
  await c.getByRole('button', { name: testDay, exact: true }).click();
  await c.locator('.slot-grid button').first().waitFor();
  await shot(winner, '03-actual-appointment-selection');
  await c.locator('.slot-grid button').first().click();
  await c.locator('.slot-grid button[aria-pressed="true"]').waitFor();
  await c.getByRole('button', { name: 'Continue', exact: true }).click();
  // Patient ownership was established by the authoritative booking, so identity fields remain its canonical values.
  const adult = c.getByLabel('I am at least 18 and authorised to book for the selected patient.', {
    exact: true,
  });
  await adult.check();
  await c.getByRole('button', { name: 'Review appointment', exact: true }).click();
  await c.getByRole('heading', { name: 'Review and reserve', exact: true }).waitFor();
  await shot(winner, '04-actual-booking-review');
  const unavailable = await contexts[winner].request.post(base + '/api/v1/payments/order', {
    headers: { Origin: base },
    data: { appointmentId: booking.id },
  });
  assert.equal(unavailable.status(), 503);
  await navigate(c, base + '/my-bookings');
  await c.getByText(booking.reference, { exact: true }).waitFor();
  await c.getByRole('button', { name: 'Pay securely', exact: true }).click();
  await c.getByText('Payment checkout could not be loaded.', { exact: true }).waitFor();
  await shot(winner, '11-disabled-payment-provider');
  record('Disabled Razorpay returns an unavailable response without creating a provider order');
  const expiring = await call(loser, '/api/v1/bookings/create', input(F.slots[3]));
  // Advance only this synthetic hold's deadline, then use the existing maintenance workflow.
  S.sql(
    `UPDATE hms.appointments SET hold_expires_at=now()-interval '1 minute' WHERE id='${expiring.id}' AND organization_id='${F.org}' AND status='held';`,
  );
  await F.rpc('service', 'hms_v3_maintenance', { p_slug: F.slug, p_branch: 'MAIN' }, false);
  assert.equal(S.sql(`SELECT status FROM hms.appointments WHERE id='${expiring.id}';`), 'expired');
  assert.ok((await available()).some((s) => s.id === F.slots[3].id));
  record(
    'Actual maintenance releases an expired synthetic hold and restores availability; fixture deadline advanced explicitly',
  );
  // Actual server payment module against real SQL, with all Razorpay HTTP calls replaced in this process only.
  const originalFetch = global.fetch,
    orderId = 'order_' + randomBytes(8).toString('hex'),
    paymentId = 'pay_' + randomBytes(8).toString('hex');
  let amount = 47000,
    orderCalls = 0,
    receipt = '',
    refundAccess;
  const keys = ['HMS_RAZORPAY_MODE', 'HMS_ENABLE_REAL_PAYMENTS'],
    before = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  process.env.HMS_RAZORPAY_MODE = 'test';
  process.env.HMS_ENABLE_REAL_PAYMENTS = 'false';
  function load(file, overrides) {
    const module = { exports: {} },
      code = ts.transpileModule(fs.readFileSync(path.join(S.root, file), 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText;
    new Function('module', 'exports', 'require', code)(module, module.exports, (name) =>
      name === 'server-only' ? {} : name in overrides ? overrides[name] : portalRequire(name),
    );
    return module.exports;
  }
  const crypto = load('apps/portal/lib/server/payment-crypto.ts', {});
  const signature = createHmac('sha256', 'offline-secret').update('exact raw body\n').digest('hex');
  assert.ok(crypto.signatureValid('exact raw body\n', signature, 'offline-secret'));
  assert.ok(!crypto.signatureValid('exact raw body', signature, 'offline-secret'));
  const fakeEnv = (k) =>
    ({ RAZORPAY_KEY_ID: 'rzp_test_offline_phase8', RAZORPAY_KEY_SECRET: 'offline-fixture-only' })[k] || '';
  const api = load('apps/portal/lib/server/razorpay.ts', {
    './payment-crypto': crypto,
    './supabase': {
      env: fakeEnv,
      serviceClient: () => F.service,
      rpc: async (c, name, args) => F.ok(await c.rpc(name, args)),
    },
  });
  global.fetch = async (url, options) => {
    const u = new URL(url);
    if (u.hostname !== 'api.razorpay.com') {
      assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname));
      return originalFetch(url, options);
    }
    const body = options?.body ? JSON.parse(options.body) : {};
    let data;
    if (u.pathname === '/v1/orders' && options?.method === 'POST') {
      orderCalls++;
      receipt = body.receipt;
      assert.equal(body.amount, 47000);
      data = { id: orderId, amount: 47000, currency: 'INR', status: 'created' };
    } else if (u.pathname === '/v1/payments/' + paymentId)
      data = {
        id: paymentId,
        order_id: orderId,
        amount,
        currency: 'INR',
        status: 'captured',
        captured: true,
      };
    else if (u.pathname === '/v1/orders/' + orderId + '/payments')
      data = { items: [{ id: paymentId, status: 'captured', captured: true }] };
    else if (u.pathname === '/v1/payments/' + paymentId + '/refund')
      data = {
        id: 'rfnd_' + randomBytes(8).toString('hex'),
        payment_id: paymentId,
        amount: body.amount,
        currency: 'INR',
        receipt: body.receipt,
        status: 'pending',
      };
    else if (u.pathname.startsWith('/v1/refunds/'))
      data = {
        id: u.pathname.split('/').pop(),
        payment_id: paymentId,
        amount: refundAccess.amount,
        currency: 'INR',
        receipt: refundAccess.receipt,
        status: 'processed',
      };
    else throw Error('Unexpected offline gateway path');
    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const order = await api.createOrder(F.users[winner].id, booking.id),
      second = await api.createOrder(F.users[winner].id, booking.id);
    assert.equal(order.orderId, second.orderId);
    assert.equal(orderCalls, 1);
    assert.ok(receipt);
    amount = 1;
    await assert.rejects(api.settle(orderId, paymentId, F.users[winner].id), /PAYMENT_MISMATCH/);
    amount = 47000;
    await api.settle(orderId, paymentId, F.users[winner].id, 'offline-' + randomUUID(), 'a'.repeat(64));
    await api.recoverOrder(orderId, F.users[winner].id);
    await api.settle(orderId, paymentId, F.users[winner].id);
    assert.equal(S.sql(`SELECT count(*) FROM hms.payments WHERE provider_payment_id='${paymentId}';`), '1');
    assert.equal(S.sql(`SELECT status FROM hms.appointments WHERE id='${booking.id}';`), 'confirmed');
    record(
      'Offline Razorpay transport + actual SQL: single order, amount mismatch rejection, interrupted-response recovery and duplicate capture safety',
    );
    await navigate(c, base + '/my-bookings');
    await c.getByText(booking.reference, { exact: true }).waitFor();
    await c.evaluate(() => {
      const n = document.createElement('aside');
      n.textContent = 'Synthetic acceptance: offline Razorpay transport, no provider transaction';
      n.style.cssText =
        'pointer-events:none;position:fixed;bottom:0;left:0;background:#dceeee;padding:10px;z-index:99999';
      document.body.append(n);
    });
    await shot(winner, '05-offline-payment-confirmation-reference');
    const unknown = await F.rpc('anon', 'hms_v6_refund_info', { p_slug: F.slug, p_branch: 'MAIN' }, false);
    assert.equal(unknown.estimate, false);
    await F.renew('publisher');
    await sync?.('publisher');
    await F.rpc('publisher', 'hms_v6_finance_set', {
      p_args: { refundEtaMinDays: 2, refundEtaMaxDays: 4, legalName: 'Synthetic test operator' },
    });
    let timing = await F.rpc('publisher', 'hms_v8_refund_timing');
    await call('publisher', '/api/v2/billing/refund-timing', {
      expected: timing.version,
      policyId: F.policies.refund,
      reference: 'Synthetic policy timing fixture only',
      confirm: true,
    });
    assert.ok(
      (
        await F.users.editor.client.rpc('hms_v8_refund_timing_set', {
          p_org: F.org,
          p_branch: F.branch,
          p_expected: timing.version,
          p_policy: F.policies.refund,
          p_reference: 'Unauthorized reference',
          p_confirm: true,
        })
      ).error,
    );
    const estimate = await F.rpc('anon', 'hms_v6_refund_info', { p_slug: F.slug, p_branch: 'MAIN' }, false);
    assert.equal(estimate.etaMinDays, 2);
    assert.equal(estimate.etaMaxDays, 4);
    assert.equal(estimate.approved, true);
    record(
      'No implicit ETA; actual finance authority, recent MFA and current published-policy reference enable a synthetic estimate',
    );
    const quote = await call(winner, '/api/v3/cancel/quote?id=' + booking.id);
    assert.equal(quote.refundPaise, 47000);
    const confirm = {
      id: booking.id,
      paidPaise: quote.paidPaise,
      deductionPaise: quote.deductionPaise,
      refundPaise: quote.refundPaise,
      policyVersion: quote.policyVersion,
      slotId: quote.slotId,
    };
    assert.notEqual(
      (
        await contexts[winner].request.post(base + '/api/v3/cancel/confirm', {
          headers: { Origin: base },
          data: { ...confirm, refundPaise: quote.refundPaise - 1 },
        })
      ).status(),
      200,
    );
    await c.getByRole('button', { name: 'Cancel booking', exact: true }).first().click();
    await c.getByRole('dialog').waitFor();
    await c.getByText(/2–4 working days/).waitFor();
    await shot(winner, '06-actual-cancellation-quote-policy-eta');
    await c.getByRole('button', { name: 'Keep appointment', exact: true }).click();
    const cancelled = await call(winner, '/api/v3/cancel/confirm', confirm);
    assert.equal(cancelled.cancelled, true);
    assert.equal(cancelled.refundInfo.approved, true);
    assert.equal((await call(winner, '/api/v3/cancel/confirm', confirm)).refundId, cancelled.refundId);
    refundAccess = await F.rpc(
      'service',
      'hms_v4_claim_requested_refund',
      { p_id: cancelled.refundId },
      false,
    );
    assert.ok(refundAccess);
    await api.sendRefund(refundAccess);
    assert.equal(
      await F.rpc('service', 'hms_v4_claim_requested_refund', { p_id: cancelled.refundId }, false),
      null,
    );
    const provider = S.sql(`SELECT provider_refund_id FROM hms.refunds WHERE id='${cancelled.refundId}';`);
    await api.checkRefund({ ...refundAccess, providerRefundId: provider });
    await api.checkRefund({ ...refundAccess, providerRefundId: provider });
    const credit = S.sql(`SELECT count(*) FROM hms.credit_notes WHERE refund_id='${cancelled.refundId}';`);
    assert.equal(credit, '1');
    assert.equal(S.sql(`SELECT status FROM hms.refunds WHERE id='${cancelled.refundId}';`), 'processed');
    record(
      'Actual cancellation revalidates quote, deduplicates requests/refund claims and preserves one credit note on repeated offline provider reconciliation',
    );
    await c.reload({ waitUntil: 'domcontentloaded' });
    await c.getByText('The payment provider reports the refund as processed.', { exact: false }).waitFor();
    await shot(winner, '07-refund-provider-processed-not-bank-credit');
    await F.rpc('publisher', 'hms_v6_finance_set', { p_args: { refundEtaMinDays: 3 } });
    assert.equal(
      (await F.rpc('anon', 'hms_v6_refund_info', { p_slug: F.slug, p_branch: 'MAIN' }, false)).estimate,
      false,
    );
    record('Changing saved ETA invalidates its policy reference without changing refund amounts');
    const print = await F.rpc(
      winner,
      'hms_v6_document',
      { p_kind: 'refund', p_id: cancelled.refundId },
      false,
    );
    assert.ok(!print.eta);
    assert.equal(print.refundInfo.estimate, false);
  } finally {
    global.fetch = originalFetch;
    for (const k of keys) {
      if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
    }
  }
  // Existing notification queue: real preferences/lease/retry transitions, no provider delivery.
  const hookBody = JSON.stringify({ event: 'payment.failed', payload: {} }) + '\n',
    eventId = 'phase8-offline-' + randomUUID(),
    hookSignature = createHmac('sha256', 'phase8-offline-signature-fixture').update(hookBody).digest('hex');
  assert.equal(
    (
      await contexts[winner].request.post(base + '/api/v1/payments/webhook', {
        headers: { 'x-razorpay-event-id': eventId, 'x-razorpay-signature': 'a'.repeat(64) },
        data: hookBody,
      })
    ).status(),
    401,
  );
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await contexts[winner].request.post(base + '/api/v1/payments/webhook', {
          headers: { 'x-razorpay-event-id': eventId, 'x-razorpay-signature': hookSignature },
          data: hookBody,
        })
      ).status(),
      200,
    );
  assert.equal(S.sql(`SELECT count(*) FROM hms.webhook_events WHERE provider_event_id='${eventId}';`), '1');
  record(
    'Actual HTTP webhook raw-body signature verification and duplicate-event persistence; offline signed fixture only',
  );
  // A second wholly synthetic paid booking exercises the existing partial-refund ledger and independent approval.
  const partialBooking = await call(winner, '/api/v1/bookings/create', input(F.slots[4])),
    partialOrder = 'order_' + randomBytes(8).toString('hex'),
    partialPayment = 'pay_' + randomBytes(8).toString('hex');
  const claim = await F.rpc(
    'service',
    'hms_claim_order',
    { p_user: F.users[winner].id, p_appointment: partialBooking.id },
    false,
  );
  await F.rpc(
    'service',
    'hms_attach_order',
    { p_invoice: claim.invoiceId, p_claim: claim.claim, p_order: partialOrder, p_amount: claim.amount },
    false,
  );
  await F.rpc(
    'service',
    'hms_capture_payment',
    {
      p_order: partialOrder,
      p_payment: partialPayment,
      p_amount: claim.amount,
      p_currency: 'INR',
      p_event: null,
      p_digest: null,
    },
    false,
  );
  const paymentRow = S.sql(`SELECT id FROM hms.payments WHERE provider_payment_id='${partialPayment}';`);
  await F.renew('billing');
  await F.renew('publisher');
  await sync?.('publisher');
  const request = randomUUID(),
    requestArgs = {
      p_payment: paymentRow,
      p_amount: 10000,
      p_kind: 'partial',
      p_note: 'Synthetic partial refund contract',
      p_request: request,
    };
  const partial = await F.rpc('billing', 'hms_v6_refund_request', requestArgs);
  assert.equal(await F.rpc('billing', 'hms_v6_refund_request', requestArgs), partial);
  await F.rpc('publisher', 'hms_v6_refund_decide', {
    p_refund: partial,
    p_approve: true,
    p_note: 'Synthetic independent approval',
  });
  await F.rpc('publisher', 'hms_v6_refund_dispatch', { p_refund: partial, p_provider_ready: true });
  const providerId = 'rfnd_' + randomBytes(8).toString('hex');
  assert.ok(
    (
      await F.service.rpc('hms_apply_refund', {
        p_id: partial,
        p_provider: providerId,
        p_payment: partialPayment,
        p_amount: 10001,
        p_status: 'processed',
      })
    ).error,
  );
  for (const status of ['processed', 'pending', 'processed'])
    await F.rpc(
      'service',
      'hms_apply_refund',
      { p_id: partial, p_provider: providerId, p_payment: partialPayment, p_amount: 10000, p_status: status },
      false,
    );
  assert.equal(S.sql(`SELECT status FROM hms.payments WHERE id='${paymentRow}';`), 'partially_refunded');
  assert.equal(S.sql(`SELECT count(*) FROM hms.credit_notes WHERE refund_id='${partial}';`), '1');
  record(
    'Actual partial-refund ledger, independent approval, amount limit and duplicate/out-of-order provider-state guards; offline financial fixtures',
  );
  await F.rpc(winner, 'hms_v3_preferences', { p_slug: F.slug, p_channel: 'sms', p_enabled: true }, false);
  S.sql(
    `SELECT hms_private.v3_enqueue('${booking.id}','refund_processed','phase8-queue-test',now());SELECT hms_private.v3_enqueue('${booking.id}','refund_processed','phase8-queue-test',now());`,
  );
  assert.equal(
    S.sql(
      `SELECT count(*) FROM hms.notification_jobs WHERE appointment_id='${booking.id}' AND idempotency_key LIKE '%phase8-queue-test%';`,
    ),
    '1',
  );
  let jobs = await F.rpc(
    'service',
    'hms_v3_claim_notifications',
    { p_slug: F.slug, p_branch: 'MAIN', p_channels: [] },
    false,
  );
  assert.equal(jobs.length, 0);
  jobs = await F.rpc(
    'service',
    'hms_v3_claim_notifications',
    { p_slug: F.slug, p_branch: 'MAIN', p_channels: ['sms'] },
    false,
  );
  assert.ok(jobs.length);
  const job = jobs.find((j) => j.template === 'refund_processed') || jobs[0];
  await F.rpc(
    'service',
    'hms_v3_finish_notification',
    { p_id: job.id, p_lease: job.lease, p_state: 'dead_letter', p_provider: 'delivery_unknown' },
    false,
  );
  assert.ok(
    (
      await F.users.publisher.client.rpc('hms_v6_notification_retry', {
        p_org: F.org,
        p_branch: F.branch,
        p_id: job.id,
        p_confirm: false,
      })
    ).error,
  );
  await F.rpc('publisher', 'hms_v6_notification_retry', { p_id: job.id, p_confirm: true });
  for (let attempt = 1; attempt <= 4; attempt++) {
    S.sql(`UPDATE hms.notification_jobs SET next_attempt_at=now() WHERE id='${job.id}';`);
    const claimed = await F.rpc(
        'service',
        'hms_v3_claim_notifications',
        { p_slug: F.slug, p_branch: 'MAIN', p_channels: ['sms'] },
        false,
      ),
      next = claimed.find((j) => j.id === job.id);
    assert.ok(next);
    await F.rpc(
      'service',
      'hms_v3_finish_notification',
      { p_id: next.id, p_lease: next.lease, p_state: 'retry', p_provider: 'temporary_provider_failure' },
      false,
    );
  }
  assert.equal(S.sql(`SELECT state FROM hms.notification_jobs WHERE id='${job.id}';`), 'dead_letter');
  record(
    'Actual notification queue deduplication, disabled-channel behavior, unknown-outcome confirmation and bounded retry',
  );
  // Synthetic document fixture exercises existing released-document ownership and actual private Storage delivery.
  // Activate the existing pending care relationship through the authorized reception workflow, not a direct grant.
  await F.rpc(
    'receptionist',
    'hms_change_status',
    { p_id: partialBooking.id, p_status: 'checked_in' },
    false,
  );
  const patientId = S.sql(`SELECT patient_id FROM hms.appointments WHERE id='${booking.id}';`),
    docId = randomUUID(),
    storageKey = F.org + '/' + patientId + '/' + docId,
    pdf = Buffer.from('%PDF-1.4\n% Synthetic document fixture only\n%%EOF');
  F.ok(
    await F.service.storage
      .from('hms-private-documents')
      .upload(storageKey, pdf, { contentType: 'application/pdf', cacheControl: '0' }),
  );
  S.sql(
    `INSERT INTO hms.patient_documents(id,organization_id,branch_id,patient_id,storage_path,mime_type,byte_size,document_type,uploaded_by,original_name,appointment_id,scan_state,patient_visible) VALUES('${docId}','${F.org}','${F.branch}','${patientId}','${storageKey}','application/pdf',${pdf.length},'report','${F.users.reviewer.id}','Synthetic released document','${booking.id}','clean',true);`,
  );
  const download = await contexts[winner].request.get(base + '/api/v2/documents/download?id=' + docId);
  assert.equal(download.status(), 200);
  const fileUrl = (await download.json()).url;
  assert.equal(fileUrl, '/api/v2/documents/file/' + docId);
  const file = await contexts[winner].request.get(base + fileUrl);
  assert.equal(file.status(), 200);
  assert.match(file.headers()['cache-control'], /private, no-store/);
  assert.ok((await file.body()).equals(pdf));
  assert.equal((await contexts[loser].request.get(base + fileUrl)).status(), 403);
  assert.notEqual(
    (await contexts[loser].request.get(base + '/api/v2/documents/download?id=' + docId)).status(),
    200,
  );
  assert.ok((await F.anon.rpc('hms_v3_document_access', { p_id: docId })).error);
  await F.rpc(
    'reviewer',
    'hms_v6_document_move',
    { p_id: docId, p_to: 'withdrawn', p_reason: 'Synthetic withdrawal acceptance' },
    false,
  );
  assert.equal((await contexts[winner].request.get(base + fileUrl)).status(), 403);
  await F.rpc('reviewer', 'hms_v6_document_move', { p_id: docId, p_to: 'verified', p_reason: null }, false);
  await F.rpc('reviewer', 'hms_v6_document_move', { p_id: docId, p_to: 'released', p_reason: null }, false);
  assert.equal((await contexts[winner].request.get(base + fileUrl)).status(), 200);
  await c.goto(base + '/patient', { waitUntil: 'domcontentloaded' });
  await c.getByRole('heading', { name: 'My profile', exact: true }).waitFor();
  await shot(winner, '08-actual-patient-portal');
  record(
    'Actual released-document ownership and private download; synthetic clean-document fixture only, scanner provider not asserted',
  );
  const disabled = await contexts[winner].request.post(base + '/api/public/inquiry', {
    headers: { Origin: 'http://127.0.0.1:3618' },
    data: { name: 'Synthetic', phone: '+919000000001', category: 'general', consent: true, token: 'offline' },
  });
  assert.equal(disabled.status(), 503);
  record(
    'Callback remains unavailable when disabled; no simulated acceptance or external CAPTCHA/message request',
  );
  await pages.publisher.goto(base + '/admin/notification-center', { waitUntil: 'domcontentloaded' });
  await pages.publisher.getByRole('heading', { name: 'Delivery history', exact: true }).waitFor();
  await pages.publisher.locator('.ops-item').filter({ hasText: 'Dead letter' }).first().waitFor();
  await shot('publisher', '09-actual-notification-history');
  await c.goto(base + '/book?doctor=development-only-principal', { waitUntil: 'domcontentloaded' });
  await c.getByText('This doctor profile is unavailable.', { exact: false }).waitFor();
  await shot(winner, '10-unavailable-doctor');
  record('Development-only or guessed doctor preselection cannot enable booking');
  const sw = fs.readFileSync(path.join(S.root, 'apps/portal/public/sw.js'), 'utf8');
  assert.ok(!/cache\.put|caches\.open/.test(sw));
  assert.match(sw, /cache: 'no-store'/);
  record(
    'Portal service worker retains network-only authenticated navigation and no stored clinical/payment responses',
  );
  const logout = await contexts[winner].request.post(base + '/api/v1/auth/logout', {
    headers: { Origin: base },
    data: {},
  });
  assert.equal(logout.status(), 200);
  assert.notEqual(
    (await contexts[winner].request.get(base + '/api/v2/documents/download?id=' + docId)).status(),
    200,
  );
  assert.equal((await contexts[winner].request.get(base + fileUrl)).status(), 403);
  record('Actual local-session logout removes private document access');
};
