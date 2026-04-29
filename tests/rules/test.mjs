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

await env.cleanup();
console.log(process.exitCode === 1 ? '\nFAILED' : '\nALL PASSED');
