'use strict';
// Phase 1B.4 regression suite (defect D-5): per-organisation hash chains over audit_logs and security_events, request
// context, denials that survive rollback, checkpoints. Tamper cases are run as the database owner inside transactions
// that are ALWAYS rolled back, with the triggers disabled - the strongest actor. What that actor can still do (recompute
// a whole chain) is demonstrated, together with the external checkpoint that exposes it. Synthetic identities only.
const { test, before, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const { rand } = require('./fixtures.cjs');

let st, ORG, MAIN, admin, rec;
let X, XB; // an isolated organisation + branch for chain tests

const audit = (action = 'qa.event') =>
  L.sql(`select hms_private.v3_audit('${X}','${XB}','${action}','qa',null)`);
const verdict = (kind = 'audit', org = X) =>
  JSON.parse(
    L.sql(`select hms_private.verify_stream('${kind}',${org === null ? 'null::uuid' : `'${org}'`})::text`),
  );
/** Owner-side tamper in a rolled-back transaction; returns the verification verdict seen INSIDE it. */
const tamper = (stmts, kind = 'audit') => {
  const t = kind === 'audit' ? 'audit_logs' : 'security_events';
  const out = L.script(`begin;
    alter table hms.${t} disable trigger immutable_${t};
    alter table hms.audit_chain_heads disable trigger immutable_audit_chain_heads;
    ${stmts};
    select hms_private.verify_stream('${kind}','${X}')::text;
    rollback;`);
  return JSON.parse(out.split('\n').filter(Boolean).pop());
};

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  admin = await L.signInAal2(st.users.admin1);
  rec = await L.signInAal2(st.users.reception1);
  X = randomUUID();
  XB = randomUUID();
  L.script(`insert into hms.organizations(id,slug,name) values ('${X}','qa-chain-${rand()}','QA chain (synthetic)');
    insert into hms.branches(id,organization_id,code,name) values ('${XB}','${X}','MAIN','Main');`);
});

describe('chain basics', () => {
  test('each audited row is sealed: contiguous seq, linked hashes, request context stamped, verification passes', () => {
    for (let i = 0; i < 5; i++) audit('qa.basic');
    const rows = L.rows(
      `select seq, encode(prev_hash,'hex') p, encode(row_hash,'hex') h, request_id, request_source, txid, hash_version from hms.audit_logs where organization_id='${X}' order by seq`,
    );
    assert.deepEqual(
      rows.map((r) => r.seq),
      [1, 2, 3, 4, 5],
    );
    for (let i = 1; i < rows.length; i++)
      assert.equal(rows[i].p, rows[i - 1].h, 'prev links to the previous row');
    assert.ok(
      rows.every((r) => r.request_id && r.request_source === 'generated' && r.txid && r.hash_version === 1),
    );
    const v = verdict();
    assert.deepEqual([v.ok, v.rows, v.headSeq], [true, 5, 5], JSON.stringify(v));
  });

  test('a rolled-back transaction leaves no gap and no half-written chain', () => {
    L.script(`begin; select hms_private.v3_audit('${X}','${XB}','qa.rolledback','qa',null); rollback;`);
    audit('qa.after-rollback');
    const v = verdict();
    assert.ok(v.ok, JSON.stringify(v));
    assert.equal(L.scalar(`select max(seq) from hms.audit_logs where organization_id='${X}'`), v.headSeq);
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.audit_logs where organization_id='${X}' and action='qa.rolledback'`,
        ),
      ),
      0,
    );
  });

  test('several rows in one transaction are sealed in order at commit', () => {
    L.script(
      `begin; ${[1, 2, 3].map((i) => `select hms_private.v3_audit('${X}','${XB}','qa.multi${i}','qa',null);`).join('')} commit;`,
    );
    const rows = L.rows(
      `select seq, action from hms.audit_logs where organization_id='${X}' and action like 'qa.multi%' order by seq`,
    );
    assert.deepEqual(
      rows.map((r) => r.action),
      ['qa.multi1', 'qa.multi2', 'qa.multi3'],
    );
    assert.equal(rows[2].seq - rows[0].seq, 2);
    assert.ok(verdict().ok);
  });

  test('values a writer supplies for the chain columns are discarded and the row is sealed correctly', () => {
    L.sql(`insert into hms.audit_logs(organization_id,branch_id,action,resource_type,result,seq,prev_hash,row_hash,hash_version,request_id,request_source,txid)
           values ('${X}','${XB}','qa.forged','qa','success',999,'\\x00','\\x00',9,'forged','header',1)`);
    const r = L.one(
      `select seq, hash_version, request_id from hms.audit_logs where action='qa.forged' and organization_id='${X}'`,
    );
    assert.notEqual(r.seq, 999);
    assert.equal(r.hash_version, 1);
    assert.notEqual(r.request_id, 'forged');
    assert.ok(verdict().ok);
  });

  test('a sealed row cannot be changed, even in its chain columns; the only update is the first seal', () => {
    assert.throws(
      () => L.sql(`update hms.audit_logs set row_hash='\\x00' where organization_id='${X}' and seq=1`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`update hms.audit_logs set action='x' where organization_id='${X}' and seq=1`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`update hms.audit_chain_heads set last_seq=last_seq+5 where stream='audit:${X}'`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`delete from hms.audit_chain_heads where stream='audit:${X}'`),
      /IMMUTABLE_RECORD/,
    );
  });
});

describe('concurrency', () => {
  test('50 parallel audited calls: one unbroken security chain, nothing lost, no deadlock', async () => {
    const before = Number(
      L.scalar(
        `select count(*) from hms.security_events where organization_id='${ORG}' and event_type='audit.checkpoint_exported'`,
      ),
    );
    const res = await Promise.all(
      Array.from({ length: 50 }, () =>
        L.rpc(admin, 'hms_v5_audit_checkpoint', { p_org: ORG, p_branch: MAIN }),
      ),
    );
    assert.ok(
      res.every((r) => r.ok),
      JSON.stringify(res.find((r) => !r.ok)),
    );
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.security_events where organization_id='${ORG}' and event_type='audit.checkpoint_exported'`,
        ),
      ) - before,
      50,
    );
    const v = verdict('security', ORG);
    assert.ok(v.ok, JSON.stringify(v));
    const g = verdict('security', null);
    assert.ok(g.ok, JSON.stringify(g));
  });

  test('mixed writers on both streams (audit rows from an RPC, security rows from another) never deadlock', async () => {
    const calls = [];
    for (let i = 0; i < 20; i++) {
      calls.push(L.rpc(admin, 'hms_v5_audit_checkpoint', { p_org: ORG, p_branch: MAIN })); // security stream
      calls.push(L.rpc(admin, 'hms_v5_audit_list', { p_org: ORG, p_branch: MAIN, p_limit: 5 })); // audit stream
      calls.push(L.rpc(rec, 'hms_staff_audit', { p_org: ORG, p_branch: MAIN })); // a denial: audit stream, answered 403
    }
    const res = await Promise.all(calls);
    assert.ok(!res.some((r) => /deadlock|40P01/i.test(r.message || '')), 'deadlock reported');
    assert.ok(verdict('audit', ORG).ok);
    assert.ok(verdict('security', ORG).ok);
  });
});

describe('tamper detection (owner, triggers disabled, always rolled back)', () => {
  test('editing a sealed row is detected at its seq', () => {
    const v = tamper(`update hms.audit_logs set action='tampered' where organization_id='${X}' and seq=3`);
    assert.deepEqual([v.ok, v.reason, v.seq], [false, 'ROW_CHANGED', 3], JSON.stringify(v));
  });
  test('deleting a row in the middle is detected', () => {
    const v = tamper(`delete from hms.audit_logs where organization_id='${X}' and seq=3`);
    assert.deepEqual([v.ok, v.reason], [false, 'SEQUENCE_GAP_OR_REORDER'], JSON.stringify(v));
  });
  test('reordering two rows is detected', () => {
    const v = tamper(`update hms.audit_logs set seq=-seq where organization_id='${X}' and seq in (2,3);
      update hms.audit_logs set seq=3 where organization_id='${X}' and seq=-2; update hms.audit_logs set seq=2 where organization_id='${X}' and seq=-3`);
    assert.equal(v.ok, false, JSON.stringify(v));
  });
  test('removing the newest rows is detected without any checkpoint (the head still points past them)', () => {
    const v = tamper(`delete from hms.audit_logs where organization_id='${X}' and seq>=8`);
    assert.deepEqual([v.ok, v.reason], [false, 'HEAD_MISMATCH_ROWS_REMOVED_OR_ADDED'], JSON.stringify(v));
  });
  test('a row added without going through the chain is detected', () => {
    const v = tamper(
      [
        'alter table hms.audit_logs disable trigger chain_context_audit_logs',
        `insert into hms.audit_logs(organization_id,branch_id,action,resource_type,result,seq,prev_hash,row_hash,hash_version,txid) values ('${X}','${XB}','qa.injected','qa','success',99,'\\x00','\\x00',1,1)`,
      ].join(';\n'),
    );
    assert.equal(v.ok, false, JSON.stringify(v));
  });

  test('security events are covered by the same checks', () => {
    L.sql(`select hms_private.sec_event('qa.chain_probe',null,null,'${X}','${XB}','success',null)`);
    L.sql(`select hms_private.sec_event('qa.chain_probe',null,null,'${X}','${XB}','success',null)`);
    const v = tamper(
      `update hms.security_events set result='denied' where organization_id='${X}' and seq=1`,
      'security',
    );
    assert.deepEqual([v.ok, v.reason, v.seq], [false, 'ROW_CHANGED', 1], JSON.stringify(v));
  });

  test('LIMIT, shown on purpose: the owner can rewrite history AND recompute the whole chain; only an external checkpoint exposes it', () => {
    const cp = JSON.parse(
      L.sql(
        `select jsonb_build_object('stream',stream,'seq',last_seq,'hash',encode(last_hash,'hex'))::text from hms.audit_chain_heads where stream='audit:${X}'`,
      ),
    );
    const script = `begin;
      alter table hms.audit_logs disable trigger immutable_audit_logs;
      alter table hms.audit_chain_heads disable trigger immutable_audit_chain_heads;
      update hms.audit_logs set action='rewritten' where organization_id='${X}' and seq=2;
      do $$ declare r record; prev bytea; h hms.audit_chain_heads%rowtype; nh bytea; begin
        select * into h from hms.audit_chain_heads where stream='audit:${X}'; prev:=h.genesis_hash;
        for r in select * from hms.audit_logs where organization_id='${X}' and seq is not null order by seq loop
          nh:=sha256(prev||convert_to(hms_private.audit_canonical('audit:${X}',r.seq,r.id,r.organization_id,r.branch_id,r.actor_user_id,r.action,r.resource_type,r.resource_id,r.result,r.request_id,r.session_id,r.txid,r.occurred_at),'UTF8'));
          update hms.audit_logs set prev_hash=prev,row_hash=nh where id=r.id; prev:=nh;
        end loop;
        update hms.audit_chain_heads set last_hash=prev where stream='audit:${X}';
      end $$;
      select hms_private.verify_stream('audit','${X}')::text;
      select hms_private.verify_checkpoints('${X}','${JSON.stringify([cp])}'::jsonb)::text;
      rollback;`;
    const lines = L.script(script).split('\n').filter(Boolean);
    const internal = JSON.parse(lines[lines.length - 2]);
    const external = JSON.parse(lines[lines.length - 1]);
    assert.equal(
      internal.ok,
      true,
      'the rewritten chain is internally consistent (this is the limit of an in-database chain)',
    );
    assert.equal(external[0].result, 'REWRITTEN', 'the externally held checkpoint exposes the rewrite');
  });

  test('truncation with the head also rewritten is exposed by the checkpoint', () => {
    const cp = JSON.parse(
      L.sql(
        `select jsonb_build_object('stream',stream,'seq',last_seq,'hash',encode(last_hash,'hex'))::text from hms.audit_chain_heads where stream='audit:${X}'`,
      ),
    );
    const lines = L.script(
      `begin;
      alter table hms.audit_logs disable trigger immutable_audit_logs;
      alter table hms.audit_chain_heads disable trigger immutable_audit_chain_heads;
      delete from hms.audit_logs where organization_id='${X}' and seq>5;
      update hms.audit_chain_heads set last_seq=5,last_hash=(select row_hash from hms.audit_logs where organization_id='${X}' and seq=5) where stream='audit:${X}';
      select hms_private.verify_stream('audit','${X}')::text;
      select hms_private.verify_checkpoints('${X}','${JSON.stringify([cp])}'::jsonb)::text;
      rollback;`,
    )
      .split('\n')
      .filter(Boolean);
    assert.equal(JSON.parse(lines[lines.length - 2]).ok, true);
    assert.equal(JSON.parse(lines[lines.length - 1])[0].result, 'TRUNCATED_OR_MISSING');
  });
});

describe('denials: durable, answered 403, recorded with request context', () => {
  test('a forbidden direct RPC is recorded as denied, survives, and the caller still gets FORBIDDEN', async () => {
    const before = Number(
      L.scalar(`select count(*) from hms.audit_logs where organization_id='${ORG}' and result='denied'`),
    );
    const r = await L.rpc(rec, 'hms_staff_audit', { p_org: ORG, p_branch: MAIN });
    assert.ok(L.isDenied(r), JSON.stringify(r));
    assert.equal(
      Number(
        L.scalar(`select count(*) from hms.audit_logs where organization_id='${ORG}' and result='denied'`),
      ) - before,
      1,
    );
    const row = L.one(
      `select actor_user_id, action, request_id, request_source, session_id, seq from hms.audit_logs where organization_id='${ORG}' and result='denied' order by id desc limit 1`,
    );
    assert.equal(row.actor_user_id, st.users.reception1.id);
    assert.ok(row.request_id && row.session_id && row.seq > 0);
  });

  test('every audit reader answers a denial the same way (list, verify, checkpoint)', async () => {
    for (const [fn, args] of [
      ['hms_v5_audit_list', { p_org: ORG, p_branch: MAIN }],
      ['hms_v5_audit_verify', { p_org: ORG, p_branch: MAIN }],
      ['hms_v5_audit_checkpoint', { p_org: ORG, p_branch: MAIN }],
    ]) {
      const before = Number(L.scalar(`select count(*) from hms.audit_logs where result='denied'`));
      const r = await L.rpc(rec, fn, args);
      assert.ok(L.isDenied(r), fn + ' ' + JSON.stringify(r));
      assert.equal(
        Number(L.scalar(`select count(*) from hms.audit_logs where result='denied'`)) - before,
        1,
        fn,
      );
    }
  });

  test('a bogus organisation id is recorded in the security stream, never as a foreign-key failure', async () => {
    const before = Number(
      L.scalar(`select count(*) from hms.security_events where event_type='access.denied'`),
    );
    const r = await L.rpc(rec, 'hms_staff_audit', { p_org: randomUUID(), p_branch: randomUUID() });
    assert.ok(L.isDenied(r));
    assert.equal(
      Number(L.scalar(`select count(*) from hms.security_events where event_type='access.denied'`)) - before,
      1,
    );
  });

  test('the denial path is throttled per actor, so it cannot be used to flood the log', async () => {
    const actor = st.users.reception1.id;
    const before = Number(
      L.scalar(
        `select count(*) from hms.audit_logs where actor_user_id='${actor}' and result='denied' and occurred_at>now()-interval '1 minute'`,
      ),
    );
    await Promise.all(
      Array.from({ length: 40 }, () => L.rpc(rec, 'hms_staff_audit', { p_org: ORG, p_branch: MAIN })),
    );
    const after = Number(
      L.scalar(
        `select count(*) from hms.audit_logs where actor_user_id='${actor}' and result='denied' and occurred_at>now()-interval '1 minute'`,
      ),
    );
    assert.ok(
      after <= 30 && after - before < 40,
      `${after - before} rows for 40 denials (window total ${after})`,
    );
  });

  test('the portal recorder is service-only, validates input and stores no free text', async () => {
    const svc = L.serviceClient();
    const ok = await L.rpc(svc, 'hms_v5_record_denial', {
      p_actor: st.users.reception1.id,
      p_org: ORG,
      p_branch: MAIN,
      p_action: 'v2/team/invite',
      p_code: 'FORBIDDEN',
      p_correlation: randomUUID(),
    });
    assert.ok(ok.ok, ok.message);
    const ev = L.one(
      `select detail, actor_user_id, organization_id from hms.security_events where event_type='access.denied' and detail->>'action'='v2/team/invite' order by id desc limit 1`,
    );
    assert.deepEqual(ev.detail, { surface: 'portal', action: 'v2/team/invite', reason: 'FORBIDDEN' });
    for (const bad of [
      { p_action: 'has spaces and <script>' },
      { p_code: 'lower' },
      { p_action: 'x'.repeat(200) },
    ])
      assert.ok(
        !(
          await L.rpc(svc, 'hms_v5_record_denial', {
            p_actor: null,
            p_org: null,
            p_branch: null,
            p_action: 'a/b',
            p_code: 'FORBIDDEN',
            ...bad,
          })
        ).ok,
      );
    assert.ok(
      L.isDenied(
        await L.rpc(rec, 'hms_v5_record_denial', {
          p_actor: null,
          p_org: null,
          p_branch: null,
          p_action: 'a/b',
          p_code: 'FORBIDDEN',
        }),
      ),
      'a signed-in user cannot call it',
    );
  });

  test('a client-supplied x-request-id is kept only as an untrusted label', async () => {
    const e = L.stackEnv();
    const token = (await admin.auth.getSession()).data.session.access_token;
    const label = randomUUID();
    const res = await fetch(`${e.API_URL}/rest/v1/rpc/hms_v5_audit_checkpoint`, {
      method: 'POST',
      headers: {
        apikey: e.ANON_KEY,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'x-request-id': label,
      },
      body: JSON.stringify({ p_org: ORG, p_branch: MAIN }),
    });
    assert.equal(res.status, 200);
    const row = L.one(
      `select request_id, request_source from hms.security_events where event_type='audit.checkpoint_exported' order by id desc limit 1`,
    );
    assert.deepEqual([row.request_id, row.request_source], [label, 'header']);
    const bad = await fetch(`${e.API_URL}/rest/v1/rpc/hms_v5_audit_checkpoint`, {
      method: 'POST',
      headers: {
        apikey: e.ANON_KEY,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'x-request-id': "not-a-uuid'; drop table x;--",
      },
      body: JSON.stringify({ p_org: ORG, p_branch: MAIN }),
    });
    assert.equal(bad.status, 200);
    assert.equal(
      L.one(
        `select request_source from hms.security_events where event_type='audit.checkpoint_exported' order by id desc limit 1`,
      ).request_source,
      'generated',
    );
  });
});

describe('reading and checkpoints', () => {
  test('the administrator reads a paged list with actor names, including organisation-level rows without a branch', async () => {
    L.sql(`select hms_private.v3_audit('${ORG}',null,'qa.org-level','qa',null)`);
    const r = await L.rpc(admin, 'hms_v5_audit_list', { p_org: ORG, p_branch: MAIN, p_limit: 10 });
    assert.ok(r.ok, r.message);
    assert.ok(r.data.rows.length > 0 && r.data.rows.length <= 10);
    assert.ok(r.data.rows.every((x) => typeof x.actor === 'string' && x.occurredAt && x.action));
    assert.ok(r.data.rows.some((x) => x.action === 'qa.org-level' && x.branchId === null));
    const next = await L.rpc(admin, 'hms_v5_audit_list', {
      p_org: ORG,
      p_branch: MAIN,
      p_limit: 10,
      p_before_id: r.data.rows[r.data.rows.length - 1].id,
    });
    assert.ok(next.data.rows.every((x) => x.id < r.data.rows[r.data.rows.length - 1].id));
    assert.ok(
      !JSON.stringify(r.data).match(/note|prescription|diagnos|body/i),
      'no clinical text in audit rows',
    );
  });

  test('checkpoint then verify: the chain passes, still passes after more rows, and a forged checkpoint is flagged', async () => {
    const cp = await L.rpc(admin, 'hms_v5_audit_checkpoint', { p_org: ORG, p_branch: MAIN });
    assert.ok(cp.ok, cp.message);
    L.sql(`select hms_private.v3_audit('${ORG}','${MAIN}','qa.after-checkpoint','qa',null)`);
    const ok = await L.rpc(admin, 'hms_v5_audit_verify', {
      p_org: ORG,
      p_branch: MAIN,
      p_checkpoints: cp.data.streams,
    });
    assert.ok(ok.ok && ok.data.ok, JSON.stringify(ok.data));
    const forged = cp.data.streams.map((s) => ({ ...s, hash: '00'.repeat(32) }));
    const bad = await L.rpc(admin, 'hms_v5_audit_verify', {
      p_org: ORG,
      p_branch: MAIN,
      p_checkpoints: forged,
    });
    assert.equal(bad.data.ok, false);
    assert.ok(bad.data.checkpoints.some((c) => c.result === 'REWRITTEN' || c.result === 'GENESIS_CHANGED'));
  });

  test('chain heads and the chain helpers are not reachable from any API role', () => {
    const rows =
      L.rows(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='hms_private'
      and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))`);
    assert.deepEqual(rows, []);
    assert.deepEqual(
      L.rows(
        `select 1 from information_schema.role_table_grants where table_schema='hms' and table_name='audit_chain_heads' and grantee in ('anon','authenticated','service_role')`,
      ),
      [],
    );
  });
});
