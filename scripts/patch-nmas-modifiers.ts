// Patch N+ menu: backfill missing item, modifier options, and groups identified
// by audit-nmas-menu.ts. Idempotent — only adds what's missing.
//
// Usage:
//   npx tsx scripts/patch-nmas-modifiers.ts            # dry-run
//   npx tsx scripts/patch-nmas-modifiers.ts --write    # commit (needs ./service-account.json)

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';

const DRY = !process.argv.includes('--write');
const COMPANY_ID = 'Yzf6ucrafGkOPqbqCJpl';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const db = getFirestore();

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

interface ModOpt { id: string; name: string; group: string; priceAdjustment: number }

const COMIDA_ADDS: ModOpt[] = [
  // Elige Sopa — Consomé de Pollo already exists
  { id: 'sopa_crema_jitomate', name: 'Crema de jitomate rostizado', group: 'Elige Sopa', priceAdjustment: 0 },
  { id: 'sopa_lentejas',       name: 'Sopa de lentejas',            group: 'Elige Sopa', priceAdjustment: 0 },
  // Elige Entrada
  { id: 'entrada_ensalada_pasta',     name: 'Ensalada de pasta',          group: 'Elige Entrada', priceAdjustment: 0 },
  { id: 'entrada_tacos_jamaica',      name: 'Tacos de jamaica al pastor', group: 'Elige Entrada', priceAdjustment: 0 },
  // Elige Plato Fuerte — Filete de res a la plancha + Pollo a la plancha already exist
  { id: 'pf_salmon_romero',  name: 'Salmón al romero',          group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_tilapia_plancha',name: 'Tilapia a la plancha',      group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_tacos_jamaica',  name: 'Tacos de jamaica al pastor',group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_tacos_ribeye',   name: 'Tacos de ribeye',           group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_muslo_mole',     name: 'Muslo de pollo con mole',   group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_pescado_pinolli',name: 'Pescado pinolli',           group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  { id: 'pf_bistec_plancha', name: 'Bistec a la plancha',       group: 'Elige Plato Fuerte', priceAdjustment: 0 },
  // Elige Postre
  { id: 'postre_gelatina_cajeta', name: 'Gelatina de cajeta con nuez',  group: 'Elige Postre', priceAdjustment: 0 },
  { id: 'postre_mousse_guayaba',  name: 'Mousse de guayaba',            group: 'Elige Postre', priceAdjustment: 0 },
  { id: 'postre_galleta_helado',  name: 'Galleta de chispas con helado',group: 'Elige Postre', priceAdjustment: 0 },
];

const COMIDA_GROUPS = ['Elige Sopa', 'Elige Entrada', 'Elige Plato Fuerte', 'Elige Postre'];

const OBLEAS_MODS: ModOpt[] = [
  { id: 'obleas_frutos_rojos', name: 'Obleas de frutos rojos', group: 'Sobor de obleas', priceAdjustment: 0 },
  { id: 'obleas_coco',         name: 'Obleas de coco',         group: 'Sobor de obleas', priceAdjustment: 0 },
  { id: 'obleas_matcha',       name: 'Obleas de matcha',       group: 'Sobor de obleas', priceAdjustment: 0 },
  { id: 'obleas_chocolate',    name: 'Obleas de chocolate',    group: 'Sobor de obleas', priceAdjustment: 0 },
  { id: 'obleas_capuchino',    name: 'Oblea de capuchino',     group: 'Sobor de obleas', priceAdjustment: 0 },
];

async function main() {
  console.log(`\n🔧 N+ Modifier Patch — ${DRY ? 'DRY RUN' : '⚠️  WRITE MODE'}\n`);

  const itemsSnap = await db.collection(`companies/${COMPANY_ID}/menuItems`).get();
  const items = itemsSnap.docs.map(d => ({ id: d.id, ref: d.ref, data: d.data() as any }));
  const byNorm = new Map(items.map(i => [norm(i.data.name), i]));

  const batch = db.batch();
  let ops = 0;

  // 1. Create "Galleta de chispas con helado" if missing
  if (!byNorm.has(norm('Galleta de chispas con helado'))) {
    console.log('➕ CREATE: Galleta de chispas con helado [Pan Dulce] $40');
    if (!DRY) {
      const ref = db.collection(`companies/${COMPANY_ID}/menuItems`).doc();
      batch.set(ref, {
        name: 'Galleta de chispas con helado',
        price: 40,
        category: 'Pan Dulce',
        companyId: COMPANY_ID,
        available: true,
      });
    }
    ops++;
  } else {
    console.log('✓ Galleta de chispas con helado already exists');
  }

  // 2. Patch Comida — add missing options + ensure group meta
  const comida = byNorm.get('comida');
  if (!comida) {
    console.error('❌ Comida item not found — aborting');
    process.exit(1);
  }
  const existingComidaMods: ModOpt[] = (comida.data.modifiers || []) as ModOpt[];
  const existingComidaIds = new Set(existingComidaMods.map(m => `${norm(m.group)}::${norm(m.name)}`));
  const newComidaMods = COMIDA_ADDS.filter(m => !existingComidaIds.has(`${norm(m.group)}::${norm(m.name)}`));

  if (newComidaMods.length) {
    console.log(`\n✏️  Comida: adding ${newComidaMods.length} options`);
    for (const m of newComidaMods) console.log(`     · [${m.group}] ${m.name}`);
    const merged = [...existingComidaMods, ...newComidaMods];
    const groupMeta: Record<string, { maxSelections: number }> = { ...(comida.data.modifierGroupMeta || {}) };
    for (const g of COMIDA_GROUPS) {
      if (!groupMeta[g]) groupMeta[g] = { maxSelections: 1 };
    }
    if (!DRY) batch.update(comida.ref, { modifiers: merged, modifierGroupMeta: groupMeta });
    ops++;
  } else {
    console.log('\n✓ Comida modifiers complete');
  }

  // 3. Patch Obleas — add Sobor de obleas group
  const obleas = byNorm.get('obleas');
  if (!obleas) {
    console.error('❌ Obleas item not found — aborting');
    process.exit(1);
  }
  const existingObleasMods: ModOpt[] = (obleas.data.modifiers || []) as ModOpt[];
  const existingObleasIds = new Set(existingObleasMods.map(m => `${norm(m.group)}::${norm(m.name)}`));
  const newObleasMods = OBLEAS_MODS.filter(m => !existingObleasIds.has(`${norm(m.group)}::${norm(m.name)}`));

  if (newObleasMods.length) {
    console.log(`\n✏️  Obleas: adding group "Sobor de obleas" (${newObleasMods.length} options)`);
    for (const m of newObleasMods) console.log(`     · ${m.name}`);
    const merged = [...existingObleasMods, ...newObleasMods];
    const groupMeta = { ...(obleas.data.modifierGroupMeta || {}), 'Sobor de obleas': { maxSelections: 1 } };
    if (!DRY) batch.update(obleas.ref, { modifiers: merged, modifierGroupMeta: groupMeta });
    ops++;
  } else {
    console.log('\n✓ Obleas modifiers complete');
  }

  console.log(`\n📊 Summary: ${ops} change set(s) staged`);

  if (!DRY && ops > 0) {
    await batch.commit();
    console.log('✅ Committed.');
  } else if (DRY) {
    console.log('💡 Re-run with --write to apply.');
  }
}

main().catch(e => { console.error(e); process.exit(1); });
