'use strict';
// Scenario helpers shared by the runtime tests. Everything goes through the application's own RPCs.
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');

const NOTICE = 'qa-notice-v1';
const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

/** Future, enabled, unbooked slots of a doctor, soonest first (skipping `offset`). */
function freeSlots(doctorId, n, offset = 0) {
  return L.rows(`
    select s.id, s.starts_at from hms.appointment_slots s
    where s.doctor_id='${doctorId}' and s.enabled and s.starts_at > now() + interval '2 hours'
      and not exists (select 1 from hms.appointments a where a.slot_id=s.id
        and a.status in ('held','confirmed','checked_in','in_consultation','completed','no_show'))
    order by s.starts_at offset ${offset} limit ${n}`);
}

async function policyVersion(st) {
  const r = await L.rpc(L.anonClient(), 'hms_v4_policy', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  if (!r.ok) throw new Error('hms_v4_policy failed: ' + r.message);
  return r.data.version;
}

/** Patient self-booking through the production RPC. */
async function book(
  client,
  st,
  {
    slot,
    name,
    payment = 'hospital',
    request = randomUUID(),
    fee = 50000,
    policy,
    birth = '1990-01-01',
    sex = 'unknown',
  },
) {
  const base = {
    p_slug: st.org1.slug,
    p_branch: 'MAIN',
    p_slot: slot,
    p_name: name,
    p_payment: payment,
    p_request: request,
    p_notice: NOTICE,
    p_adult: true,
    p_expected_fee: fee,
    p_policy: policy ?? (await policyVersion(st)),
  };
  // Phase 2: online registration records date of birth and sex. A database that predates it (the upgrade harness seeds at
  // migration 018/019) still has the name-only function, so fall back to it there.
  const r = await L.rpc(client, 'hms_v5_book_self', {
    ...base,
    p_birth: birth,
    p_dob_basis: 'exact',
    p_age_years: null,
    p_sex: sex,
  });
  if (!r.ok && (r.code === 'PGRST202' || /could not find the function/i.test(r.message || '')))
    return L.rpc(client, 'hms_v4_book_self', base);
  return r;
}

async function staffCtx(client, st) {
  const r = await L.rpc(client, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  if (!r.ok || !r.data) throw new Error('staff context unavailable: ' + (r.message || 'null'));
  return { p_org: r.data.organizationId, p_branch: r.data.branchId };
}

const patientIdOf = (apptId) => L.scalar(`select patient_id from hms.appointments where id='${apptId}'`);

/** Sign in every principal once. Staff sessions are AAL2. */
async function principals(st) {
  const u = st.users;
  const out = { anon: L.anonClient() };
  const map = { pA: 'pA', pB: 'pB' };
  for (const [k, key] of Object.entries(map)) out[k] = await L.signIn(u[key]);
  const staff = {
    rec1: 'reception1',
    bill1: 'billing1',
    docA: 'doctorA',
    docB: 'doctorB',
    nurse1: 'nurse1',
    cms1: 'content1',
    admin1: 'admin1',
    deact1: 'deactivated1',
    xbranch1: 'crossbranch1',
    xorg1: 'crossorg1',
    nobody1: 'noroles1',
  };
  for (const [k, key] of Object.entries(staff)) out[k] = await L.signInAal2(u[key]);
  return out;
}

/**
 * Patient A (doctor A) and patient B (doctor B) each hold a confirmed pay-at-hospital visit.
 * Reception checks A in; doctor A starts the consultation.
 */
async function buildScenario(st, pr) {
  const sA = freeSlots(st.doctors.doctorA, 2, 0);
  const sB = freeSlots(st.doctors.doctorB, 2, 0);
  const a = await book(pr.pA, st, { slot: sA[0].id, name: 'QA Patient A' });
  const b = await book(pr.pB, st, { slot: sB[0].id, name: 'QA Patient B' });
  if (!a.ok || !b.ok) throw new Error(`scenario booking failed: A=${a.message} B=${b.message}`);
  const ctx = await staffCtx(pr.rec1, st);
  const ci = await L.rpc(pr.rec1, 'hms_change_status', { p_id: a.data.id, p_status: 'checked_in' });
  const st2 = await L.rpc(pr.docA, 'hms_change_status', { p_id: a.data.id, p_status: 'in_consultation' });
  return {
    ...ctx,
    apptA: a.data.id,
    refA: a.data.reference,
    mrnA: a.data.mrn,
    patientA: patientIdOf(a.data.id),
    apptB: b.data.id,
    refB: b.data.reference,
    mrnB: b.data.mrn,
    patientB: patientIdOf(b.data.id),
    slotA2: sA[1].id,
    slotB2: sB[1].id,
    checkIn: ci,
    consult: st2,
  };
}

/** Argument builders referenced by spec/expected-access.cjs. */
function argsFor(name, st, sc, version) {
  const base = { p_org: sc.p_org, p_branch: sc.p_branch };
  const day = tomorrow();
  const table = {
    ctxSlug: { p_slug: st.org1.slug, p_branch: 'MAIN' },
    staffDate: { ...base, p_date: day },
    staffSearch: { ...base, p_search: null },
    staffOrgBranch: { ...base },
    reportRange: { ...base, p_from: day, p_to: day },
    queueDay: { ...base, p_day: day },
    rxRegister: { ...base, p_mrn: sc.mrnA },
    timeline: { ...base, p_mrn: sc.mrnA, p_offset: 0 },
    apptA: { p_id: sc.apptA },
    apptADraftRead: { p_id: sc.apptA, p_note: null },
    apptAWrite: { p_id: sc.apptA, p_write: true },
    apptAMove: { p_id: sc.apptA, p_day: day },
    slugOnly: { p_slug: st.org1.slug },
    findA: { p_slug: st.org1.slug, p_branch: 'MAIN', p_reference: sc.refA, p_identity: 'QA Patient A' },
    patientEdit: {
      ...base,
      p_id: sc.patientA,
      p_name: 'QA Patient A',
      p_birth: '1990-01-01',
      p_gender: 'female',
    },
    contentSave: {
      ...base,
      p_id: null,
      p_kind: 'faq',
      p_slug: 'qa-' + randomUUID().slice(0, 8),
      p_title: 'QA question',
      p_summary: 'qa',
      p_body: 'QA answer body',
      p_seo_title: 'qa',
      p_seo_description: 'qa',
    },
    adminSettings: { ...base, p_booking: true, p_online: true },
    rolesNoop: { ...base, p_member: st.memberships.content1, p_roles: ['content_manager'] },
    policySet: { ...base, p_fee: 0, p_hours: 24, p_expected: version },
  };
  if (!table[name]) throw new Error('unknown arg builder ' + name);
  return table[name];
}

module.exports = {
  NOTICE,
  tomorrow,
  freeSlots,
  policyVersion,
  book,
  staffCtx,
  patientIdOf,
  principals,
  buildScenario,
  argsFor,
};
