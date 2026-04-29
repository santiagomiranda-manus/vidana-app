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

await env.cleanup();
console.log(process.exitCode === 1 ? '\nFAILED' : '\nALL PASSED');
