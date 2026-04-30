// Rules unit tests for the users + companies tightening.
// Run via: firebase emulators:exec --only firestore "node tests/rules/test.mjs"
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { setDoc, doc, getDoc, getDocs, collection, query, where } from 'firebase/firestore';

const PROJECT_ID = 'vidana-rules-test';

function logResult(name, ok, detail) {
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(`  [${tag}] ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) process.exitCode = 1;
}

async function expectSucceed(name, p) {
  try { await assertSucceeds(p); logResult(name, true); }
  catch (e) { logResult(name, false, e.message); }
}

async function expectFail(name, p) {
  try { await assertFails(p); logResult(name, true); }
  catch (e) { logResult(name, false, `expected denied but: ${e.message}`); }
}

const env = await initializeTestEnvironment({
  projectId: PROJECT_ID,
  firestore: {
    rules: readFileSync('firestore.rules', 'utf8'),
    host: '127.0.0.1',
    port: 8080,
  },
});

// Seed user docs as admin (bypasses rules)
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users', 'admin1'),    { uid: 'admin1',    name: 'A', email: 'a@x.mx', role: 'admin' });
  await setDoc(doc(db, 'users', 'opsA'),      { uid: 'opsA',      name: 'O', email: 'o@a.mx', role: 'operations', companyId: 'compA' });
  await setDoc(doc(db, 'users', 'opsB'),      { uid: 'opsB',      name: 'P', email: 'p@b.mx', role: 'operations', companyId: 'compB' });
  await setDoc(doc(db, 'users', 'cooA'),      { uid: 'cooA',      name: 'C', email: 'c@a.mx', role: 'coo',        companyId: 'compA' });
  await setDoc(doc(db, 'users', 'finA'),      { uid: 'finA',      name: 'F', email: 'f@a.mx', role: 'finanzas',   companyId: 'compA' });
  await setDoc(doc(db, 'users', 'ceoA'),      { uid: 'ceoA',      name: 'E', email: 'e@a.mx', role: 'ceo',        companyId: 'compA' });
  await setDoc(doc(db, 'users', 'accA'),      { uid: 'accA',      name: 'S', email: 's@a.mx', role: 'accionista', companyId: 'compA' });
  await setDoc(doc(db, 'users', 'custA'),     { uid: 'custA',     name: 'X', email: 'x@a.mx', role: 'customer',   companyId: 'compA' });
  await setDoc(doc(db, 'users', 'custB'),     { uid: 'custB',     name: 'Y', email: 'y@b.mx', role: 'customer',   companyId: 'compB' });
  await setDoc(doc(db, 'companies', 'compA'), { name: 'Co A' });
  await setDoc(doc(db, 'companies', 'compB'), { name: 'Co B' });
});

const ctx = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

console.log('\n# users — get');
await expectSucceed('owner reads self',                   getDoc(doc(ctx('opsA'),  'users', 'opsA')));
await expectSucceed('admin reads any user',               getDoc(doc(ctx('admin1'),'users', 'opsB')));
await expectSucceed('coo reads any user (admin-level)',   getDoc(doc(ctx('cooA'),  'users', 'opsB')));
await expectSucceed('same-company staff reads peer',      getDoc(doc(ctx('opsA'),  'users', 'cooA')));
await expectFail   ('staff reads peer at OTHER company',  getDoc(doc(ctx('opsA'),  'users', 'opsB')));
await expectFail   ('customer reads non-self user',       getDoc(doc(ctx('custA'), 'users', 'opsA')));
await expectSucceed('customer reads self',                getDoc(doc(ctx('custA'), 'users', 'custA')));
await expectFail   ('anonymous reads any user',           getDoc(doc(anon(),       'users', 'opsA')));

console.log('\n# users — list');
await expectSucceed('staff lists users',                  getDocs(collection(ctx('opsA'),  'users')));
await expectSucceed('admin lists users',                  getDocs(collection(ctx('admin1'),'users')));
await expectFail   ('customer lists users',               getDocs(collection(ctx('custA'), 'users')));
await expectFail   ('anonymous lists users',              getDocs(collection(anon(),       'users')));

console.log('\n# companies — get');
await expectSucceed('member reads own company',           getDoc(doc(ctx('opsA'),  'companies', 'compA')));
await expectSucceed('admin reads any company',            getDoc(doc(ctx('admin1'),'companies', 'compB')));
await expectFail   ('staff reads OTHER company',          getDoc(doc(ctx('opsA'),  'companies', 'compB')));
await expectFail   ('customer reads OTHER company',       getDoc(doc(ctx('custA'), 'companies', 'compB')));
await expectSucceed('customer reads OWN company',         getDoc(doc(ctx('custA'), 'companies', 'compA')));

console.log('\n# companies — list');
await expectSucceed('staff lists companies',              getDocs(collection(ctx('opsA'),  'companies')));
await expectSucceed('admin lists companies',              getDocs(collection(ctx('admin1'),'companies')));
await expectFail   ('customer lists companies',           getDocs(collection(ctx('custA'), 'companies')));
await expectFail   ('anonymous lists companies',          getDocs(collection(anon(),       'companies')));

console.log('\n# regression — order/signup domain lookup pre-auth (was already auth-gated, no regression expected)');
await expectFail   ('anon queries companies by domain',   getDocs(query(collection(anon(), 'companies'), where('allowedCustomerDomains', 'array-contains', 'x.mx'))));

// ─── Smoke-test scenarios ────────────────────────────────────────────────────
// Map of three live-app checks that should hold post-deploy. Each scenario
// reproduces the literal query the page issues, in the auth context the user
// is in when they hit that page.

console.log('\n# smoke 1 — customer on /order portal');
// Order portal: user reads own profile + own company; cannot list either collection.
await expectSucceed('customer loads own profile (useDoc users/{uid})',
  getDoc(doc(ctx('custA'), 'users', 'custA')));
await expectSucceed('customer loads own company doc',
  getDoc(doc(ctx('custA'), 'companies', 'compA')));
await expectFail   ('customer cannot list users (DevTools Network would show permission-denied)',
  getDocs(collection(ctx('custA'), 'users')));
await expectFail   ('customer cannot list companies (DevTools Network would show permission-denied)',
  getDocs(collection(ctx('custA'), 'companies')));

console.log('\n# smoke 2 — admin on /configuracion + company switcher');
// /configuracion → Gestionar Usuarios uses query(users, orderBy('name'))
await expectSucceed('admin lists all users (UsuariosTab.tsx:26 query)',
  getDocs(query(collection(ctx('admin1'), 'users'), /* orderBy is irrelevant to rules */)));
// Company switcher uses query(companies, orderBy('name'))
await expectSucceed('admin lists all companies (compras/page.tsx:80 selector)',
  getDocs(collection(ctx('admin1'), 'companies')));
// Admin reads each company doc as they switch
await expectSucceed('admin reads company A',  getDoc(doc(ctx('admin1'), 'companies', 'compA')));
await expectSucceed('admin reads company B',  getDoc(doc(ctx('admin1'), 'companies', 'compB')));

console.log('\n# smoke 3 — operations on /compras Nueva tab');
// compras/page.tsx:137 — query(users, where companyId == X, orderBy('name'))
// for a non-admin staffer fetching their own-company peers.
await expectSucceed('operations lists own-company users (compras/page.tsx:137)',
  getDocs(query(collection(ctx('opsA'), 'users'), where('companyId', '==', 'compA'))));
// PR list: companies/{id}/purchaseRequests — left untouched by this change but
// proves staff scoping isn't accidentally regressed at the parent level.
await expectSucceed('operations reads own company doc (page bootstrap)',
  getDoc(doc(ctx('opsA'), 'companies', 'compA')));
// Cross-tenant attempt — operations at A queries B's users with same filter pattern.
// Rules can't see where-clauses, so this still succeeds at the rule layer; the
// where-filter just returns nothing because no compB users exist with companyId=='compA'.
// Documenting the residual gap noted in the rules comment.
await expectSucceed('operations CAN issue list against users (residual gap; UI prevents misuse)',
  getDocs(query(collection(ctx('opsA'), 'users'), where('companyId', '==', 'compB'))));

// ─── CRM Prospect Pipeline ───────────────────────────────────────────────
// Verify admin-level can CRUD prospects + create activities; everyone else denied.
// Verify activity update/delete denied even for admins (audit integrity).
// Verify prospect delete denied (soft-archive only).

console.log('\n# prospects — admin-level access');
const seedProspect = (db, id, extra = {}) => setDoc(doc(db, 'prospects', id), {
  companyName: 'Seed', companyNameNormalized: 'seed',
  location: { city: 'CDMX', country: 'MX' },
  stage: 'cold', source: 'manual', addedVia: 'web', archived: false,
  last_activity_at: '2026-04-29T00:00:00.000Z',
  createdAt: '2026-04-29T00:00:00.000Z', updatedAt: '2026-04-29T00:00:00.000Z',
  createdBy: 'admin1',
  ...extra,
});

// Seed one prospect for read tests using admin context
await env.withSecurityRulesDisabled(async (c) => {
  await seedProspect(c.firestore(), 'p1');
  await setDoc(doc(c.firestore(), 'prospects', 'p1', 'activities', 'a1'), {
    type: 'created', payload: {}, at: '2026-04-29T00:00:00.000Z', by: 'admin1',
  });
});

await expectSucceed('admin reads prospect',                getDoc(doc(ctx('admin1'), 'prospects', 'p1')));
await expectSucceed('coo reads prospect (admin-level)',    getDoc(doc(ctx('cooA'),   'prospects', 'p1')));
await expectSucceed('finanzas reads prospect',             getDoc(doc(ctx('finA'),   'prospects', 'p1')));
await expectSucceed('ceo reads prospect',                  getDoc(doc(ctx('ceoA'),   'prospects', 'p1')));
await expectSucceed('accionista reads prospect',           getDoc(doc(ctx('accA'),   'prospects', 'p1')));
await expectSucceed('finanzas creates prospect',           seedProspect(ctx('finA'), 'p_fin'));
await expectSucceed('ceo creates prospect',                seedProspect(ctx('ceoA'), 'p_ceo'));
await expectSucceed('accionista creates prospect',         seedProspect(ctx('accA'), 'p_acc'));
await expectSucceed('finanzas creates activity',           setDoc(doc(ctx('finA'), 'prospects', 'p1', 'activities', 'a_fin'), {
  type: 'note', payload: { text: 'finanzas note' }, at: '2026-04-29T03:00:00.000Z', by: 'finA',
}));
await expectSucceed('ceo reads emailTemplate',             getDoc(doc(ctx('ceoA'), 'emailTemplates', 't1')));
await expectSucceed('admin lists prospects',               getDocs(collection(ctx('admin1'), 'prospects')));
await expectSucceed('admin creates prospect',              seedProspect(ctx('admin1'), 'p2'));
await expectSucceed('admin updates prospect',              setDoc(doc(ctx('admin1'), 'prospects', 'p1'), {
  companyName: 'Seed Updated', companyNameNormalized: 'seed updated',
  location: { city: 'CDMX', country: 'MX' },
  stage: 'cold', source: 'manual', addedVia: 'web', archived: false,
  last_activity_at: '2026-04-29T01:00:00.000Z',
  createdAt: '2026-04-29T00:00:00.000Z', updatedAt: '2026-04-29T01:00:00.000Z',
  createdBy: 'admin1',
}));
console.log('\n# prospects — CRM close-won regression (Bug 2 guard)');
// Regression test: isAdminLevel roles (coo, ceo, finanzas, accionista) must be able
// to update a prospect to closed_won. Previously a client-side write to /companies
// inside the same transaction would roll back for these roles because /companies
// requires isUserAdmin (strict role === 'admin'). That write has been moved to the
// onProspectStageWin Cloud Function. This test ensures the prospect update itself
// is never gated on admin-only rules.
const closeWonPayload = {
  companyName: 'Seed Corp', companyNameNormalized: 'seed corp',
  location: { city: 'CDMX', country: 'MX' },
  stage: 'closed_won', stageEnteredAt: '2026-05-01T15:00:00.000Z',
  linkedCompanyId: 'compA',
  source: 'manual', addedVia: 'web', archived: false,
  last_activity_at: '2026-05-01T15:00:00.000Z', last_activity_type: 'stage_change',
  createdAt: '2026-04-29T00:00:00.000Z', updatedAt: '2026-05-01T15:00:00.000Z',
  createdBy: 'admin1',
};
await expectSucceed('coo can mark prospect closed_won',       setDoc(doc(ctx('cooA'),  'prospects', 'p1'), closeWonPayload));
await expectSucceed('ceo can mark prospect closed_won',       setDoc(doc(ctx('ceoA'),  'prospects', 'p1'), closeWonPayload));
await expectSucceed('finanzas can mark prospect closed_won',  setDoc(doc(ctx('finA'),  'prospects', 'p1'), closeWonPayload));
await expectSucceed('accionista can mark prospect closed_won',setDoc(doc(ctx('accA'),  'prospects', 'p1'), closeWonPayload));

console.log('\n# prospects — non-admin denied');
await expectFail('operations cannot read prospect',        getDoc(doc(ctx('opsA'),  'prospects', 'p1')));
await expectFail('operations cannot list prospects',       getDocs(collection(ctx('opsA'),  'prospects')));
await expectFail('operations cannot create prospect',      seedProspect(ctx('opsA'),  'p3'));
await expectFail('customer cannot read prospect',          getDoc(doc(ctx('custA'), 'prospects', 'p1')));
await expectFail('customer cannot list prospects',         getDocs(collection(ctx('custA'), 'prospects')));
await expectFail('customer cannot create prospect',        seedProspect(ctx('custA'), 'p4'));
await expectFail('anonymous cannot read prospect',         getDoc(doc(anon(), 'prospects', 'p1')));
await expectFail('anonymous cannot list prospects',        getDocs(collection(anon(), 'prospects')));

console.log('\n# prospects — delete denied even for admin (soft-archive only)');
const { deleteDoc } = await import('firebase/firestore');
await expectFail('admin cannot delete prospect',           deleteDoc(doc(ctx('admin1'), 'prospects', 'p1')));

console.log('\n# prospects/activities — admin can read+create, update/delete denied');
await expectSucceed('admin reads activity',                getDoc(doc(ctx('admin1'), 'prospects', 'p1', 'activities', 'a1')));
await expectSucceed('admin lists activities',              getDocs(collection(ctx('admin1'), 'prospects', 'p1', 'activities')));
await expectSucceed('admin creates activity',              setDoc(doc(ctx('admin1'), 'prospects', 'p1', 'activities', 'a2'), {
  type: 'note', payload: { text: 'hello' }, at: '2026-04-29T01:00:00.000Z', by: 'admin1',
}));
await expectFail   ('admin cannot update activity (audit)', setDoc(doc(ctx('admin1'), 'prospects', 'p1', 'activities', 'a1'), {
  type: 'note', payload: { text: 'tampered' }, at: '2026-04-29T02:00:00.000Z', by: 'admin1',
}));
await expectFail   ('admin cannot delete activity (audit)', deleteDoc(doc(ctx('admin1'), 'prospects', 'p1', 'activities', 'a1')));
await expectFail   ('operations cannot read activities',   getDocs(collection(ctx('opsA'),  'prospects', 'p1', 'activities')));
await expectFail   ('customer cannot read activities',     getDocs(collection(ctx('custA'), 'prospects', 'p1', 'activities')));

console.log('\n# emailTemplates — admin CRUD, others denied');
const seedTemplate = (db, id) => setDoc(doc(db, 'emailTemplates', id), {
  name: 'First touch', subject: 'Hola {{companyName}}', body: 'Cuerpo',
  createdAt: '2026-04-29T00:00:00.000Z', updatedAt: '2026-04-29T00:00:00.000Z', createdBy: 'admin1',
});
await env.withSecurityRulesDisabled(async (c) => { await seedTemplate(c.firestore(), 't1'); });

await expectSucceed('admin reads template',                getDoc(doc(ctx('admin1'), 'emailTemplates', 't1')));
await expectSucceed('admin creates template',              seedTemplate(ctx('admin1'), 't2'));
await expectSucceed('admin deletes template',              deleteDoc(doc(ctx('admin1'), 'emailTemplates', 't2')));
await expectFail   ('operations cannot read template',     getDoc(doc(ctx('opsA'),  'emailTemplates', 't1')));
await expectFail   ('customer cannot read template',       getDoc(doc(ctx('custA'), 'emailTemplates', 't1')));
await expectFail   ('anonymous cannot list templates',     getDocs(collection(anon(), 'emailTemplates')));

await env.cleanup();
console.log(process.exitCode === 1 ? '\nFAILED' : '\nALL PASSED');
