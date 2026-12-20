'use strict';
// Separation of duties for website publishing is a per-hospital security-policy setting (migration 047).
// Default: three different people. Off: one person may do more than one step; each step still needs its permission.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const L = require('./lib.cjs');
const { serviceDocuments } = require('../../scripts/data/website-content.cjs');

let st, org, branch, author, reviewerPublisher, admin, original, membership;
const slugs = [];
const setPolicy = (value) =>
  L.script(`insert into hms.security_policy(organization_id,separate_duties) values ('${org}',${value})
   on conflict (organization_id) do update set separate_duties=excluded.separate_duties, updated_at=now();`);
const call = (c, name, args) => L.rpc(c, name, { p_org: org, p_branch: branch, ...args });
const review = {
  reference: 'QA separation-of-duties test',
  editorial: true,
  translation: true,
  permissions: true,
  privacy: true,
  consent: true,
  institutional: true,
  availability: true,
  embedding: true,
  resolveProvisional: true,
};
async function draftSubmitted() {
  const doc = { ...serviceDocuments()[0], slug: 'sod-test-' + randomBytes(3).toString('hex') };
  slugs.push(doc.slug);
  const saved = await call(author, 'hms_website_content_save', { p_id: null, p_version: 0, p_document: doc });
  assert.ok(saved.ok, 'save: ' + saved.message);
  const id = saved.data.id;
  const dash = async () =>
    (await call(author, 'hms_website_dashboard', {})).data.items.find((i) => i.id === id);
  const sub = await call(author, 'hms_website_content_transition', {
    p_id: id,
    p_version: (await dash()).version,
    p_action: 'submit',
    p_review: {},
  });
  assert.ok(sub.ok, 'submit: ' + sub.message);
  return { id, dash };
}
const step = async (c, item, action, p_review = {}) =>
  call(c, 'hms_website_content_transition', {
    p_id: item.id,
    p_version: (await item.dash()).version,
    p_action: action,
    p_review,
  });

before(async () => {
  st = L.loadState();
  org = st.org1.id;
  branch = st.branches.main.id;
  author = await L.signInAal2(st.users.content1);
  reviewerPublisher = await L.signInAal2(st.users.doctorA);
  admin = await L.signInAal2(st.users.admin1);
  original = L.scalar(
    `select coalesce((select separate_duties from hms.security_policy where organization_id='${org}'),true)`,
  );
  membership = st.memberships.doctorA;
  // One person who holds BOTH the doctor (review) and super admin (publish) permissions.
  L.script(
    `insert into hms.user_roles values ('${org}','${membership}','${branch}','super_admin') on conflict do nothing;`,
  );
});
after(async () => {
  for (const slug of slugs) {
    const dash = (await call(admin, 'hms_website_dashboard', {})).data.items.filter(
      (i) => i.document.slug === slug,
    );
    for (const i of dash)
      await call(admin, 'hms_website_content_transition', {
        p_id: i.id,
        p_version: i.version,
        p_action: 'archive',
        p_review: {},
      });
  }
  L.script(
    `delete from hms.user_roles where organization_id='${org}' and membership_id='${membership}' and role_key='super_admin';`,
  );
  setPolicy(original);
});

test('default: the person who reviewed cannot also publish; a different publisher can', async () => {
  setPolicy(true);
  assert.equal(L.scalar(`select hms_private.separate_duties('${org}')`), true);
  const item = await draftSubmitted();
  const approved = await step(reviewerPublisher, item, 'approve', review);
  assert.ok(approved.ok, 'review by a doctor should work: ' + approved.message);
  const same = await step(reviewerPublisher, item, 'publish');
  assert.ok(!same.ok, 'reviewer must not publish while separation is required');
  const other = await step(admin, item, 'publish');
  assert.ok(other.ok, 'a different super admin may publish: ' + other.message);
});

test('default: the author cannot review their own submission', async () => {
  setPolicy(true);
  const item = await draftSubmitted();
  const r = await step(author, item, 'approve', review);
  assert.ok(!r.ok);
});

test('off: the same person may review and then publish, with their own permissions', async () => {
  setPolicy(false);
  const item = await draftSubmitted();
  const approved = await step(reviewerPublisher, item, 'approve', review);
  assert.ok(approved.ok, 'review: ' + approved.message);
  const published = await step(reviewerPublisher, item, 'publish');
  assert.ok(published.ok, 'publish by the same person: ' + published.message);
});

test('off: permissions are still required (a content manager cannot approve or publish)', async () => {
  setPolicy(false);
  const item = await draftSubmitted();
  const a = await step(author, item, 'approve', review);
  assert.ok(!a.ok, 'content manager lacks cms.review');
  const p = await step(author, item, 'publish');
  assert.ok(!p.ok, 'content manager lacks cms.publish');
});

test('missing policy row and organisation fail closed; changes are audited; not reachable from browser roles', async () => {
  assert.equal(L.scalar(`select hms_private.separate_duties('00000000-0000-0000-0000-000000000001')`), true);
  setPolicy(true);
  setPolicy(false);
  const n = L.scalar(
    `select count(*) from hms.security_events where event_type='policy.separate_duties_changed' and organization_id='${org}'`,
  );
  assert.ok(Number(n) >= 2, 'audit rows: ' + n);
  const r = await admin.from('security_policy').select('*');
  assert.ok(r.error || (r.data || []).length === 0);
  assert.ok(!(await L.rpc(admin, 'separate_duties', { p_org: org })).ok);
});
