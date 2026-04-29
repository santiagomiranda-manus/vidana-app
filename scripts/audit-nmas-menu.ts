// Audit N+ menuItems against Ambit source-of-truth.
// Compares: items present, prices, modifiers (groups + options).
// Read-only.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';

const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
const db = getFirestore();

interface AmbitMod {
  group: string;
  required: boolean;
  max: number;
  options: { name: string; extra?: number }[];
}
interface AmbitItem {
  name: string;
  price: number;
  category: string;
  modifiers?: AmbitMod[];
}

const MILK = {
  group: 'Tipo de leche',
  required: true,
  max: 1,
  options: [
    { name: 'Leche entera' },
    { name: 'Leche deslactosada light' },
    { name: 'Leche de avena', extra: 12 },
    { name: 'Leche de almendra', extra: 12 },
  ],
};

const AMBIT: AmbitItem[] = [
  { name: 'Comida', price: 0, category: 'Menú Ejecutivo', modifiers: [
    { group: 'Elige Sopa', required: false, max: 1, options: [
      { name: 'Consomé de Pollo' }, { name: 'Crema de jitomate rostizado' }, { name: 'Sopa de lentejas' },
    ] },
    { group: 'Elige Entrada', required: false, max: 1, options: [
      { name: 'Ensalada de pasta' }, { name: 'Tacos de jamaica al pastor' },
    ] },
    { group: 'Elige Plato Fuerte', required: false, max: 1, options: [
      { name: 'Salmón al romero' }, { name: 'Tilapia a la plancha' }, { name: 'Filete de res a la plancha' },
      { name: 'Pollo a la plancha' }, { name: 'Tacos de jamaica al pastor' }, { name: 'Tacos de ribeye' },
      { name: 'Muslo de pollo con mole' }, { name: 'Pescado pinolli' }, { name: 'Bistec a la plancha' },
    ] },
    { group: 'Elige Postre', required: false, max: 1, options: [
      { name: 'Gelatina de cajeta con nuez' }, { name: 'Mousse de guayaba' }, { name: 'Galleta de chispas con helado' },
    ] },
  ] },
  { name: 'Americano - complemento comida ejecutiva', price: 0, category: 'Menú Ejecutivo' },
  { name: 'Coca cola sin azúcar', price: 32, category: 'Bebidas' },
  { name: 'Coca Cola', price: 32, category: 'Bebidas' },
  { name: 'Topo chico', price: 35, category: 'Bebidas' },
  { name: 'Agua embotellada', price: 25, category: 'Bebidas' },
  { name: 'Protein Shake Frutos Rojos', price: 105, category: 'Protein Shake', modifiers: [MILK] },
  { name: 'Protein Shake Choco-Cacahuate', price: 95, category: 'Protein Shake', modifiers: [MILK] },
  { name: 'Protein Shake Plátano', price: 95, category: 'Protein Shake', modifiers: [MILK] },
  { name: 'Protein Shake Café', price: 95, category: 'Protein Shake', modifiers: [MILK] },
  { name: 'Espresso', price: 45, category: 'Café' },
  { name: 'Espresso Americano', price: 50, category: 'Café' },
  { name: 'Latte', price: 65, category: 'Café', modifiers: [MILK] },
  { name: 'Latte Vainilla', price: 70, category: 'Café', modifiers: [MILK] },
  { name: 'Latte Mocha', price: 70, category: 'Café', modifiers: [MILK] },
  { name: 'Matcha Latte', price: 70, category: 'Café', modifiers: [MILK] },
  { name: 'Chai Latte', price: 70, category: 'Café', modifiers: [MILK] },
  { name: 'Golden Milk Latte', price: 70, category: 'Café' },
  { name: 'Té hierbabuena', price: 50, category: 'Café' },
  { name: 'Capuchino', price: 65, category: 'Café', modifiers: [MILK] },
  { name: 'Orejita', price: 32, category: 'Pan Dulce' },
  { name: 'Chocolatin', price: 35, category: 'Pan Dulce' },
  { name: 'Croissant', price: 35, category: 'Pan Dulce' },
  { name: 'Concha de chocolate', price: 32, category: 'Pan Dulce' },
  { name: 'Concha de vainilla', price: 32, category: 'Pan Dulce' },
  { name: 'Obleas', price: 40, category: 'Pan Dulce', modifiers: [
    { group: 'Sobor de obleas', required: true, max: 1, options: [
      { name: 'Obleas de frutos rojos' }, { name: 'Obleas de coco' }, { name: 'Obleas de matcha' },
      { name: 'Obleas de chocolate' }, { name: 'Oblea de capuchino' },
    ] },
  ] },
  { name: 'Galleta de chispas con helado', price: 40, category: 'Pan Dulce' },
  { name: 'Chapata de tres quesos con chipotle', price: 110, category: 'Entrepanes' },
  { name: 'Chapata capresse', price: 105, category: 'Entrepanes' },
  { name: 'Chapata de pavo y queso mozzarella', price: 105, category: 'Entrepanes' },
  { name: 'Churrito de amaranto chipotle', price: 28, category: 'Snacks' },
  { name: 'Churrito de amaranto natural', price: 28, category: 'Snacks' },
  { name: 'Hojuela de papa chipotle', price: 32, category: 'Snacks' },
  { name: 'Hojuela de papa natural', price: 32, category: 'Snacks' },
  { name: 'Chips de Jícama Fuego', price: 32, category: 'Snacks' },
  { name: 'Chips de Jícama Sal y Limón', price: 32, category: 'Snacks' },
  { name: 'Chips de Jícama Adobada', price: 32, category: 'Snacks' },
];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

async function main() {
  // Find N+ company
  const cs = await db.collection('companies').get();
  const nmas = cs.docs.find(d => {
    const n = (d.data().name || '').toLowerCase();
    return n.includes('televisa') || n.includes('n+') || n.includes('nmas') || n.includes('n mas') || n.includes('noticieros');
  });
  if (!nmas) { console.error('N+ not found'); process.exit(1); }
  console.log(`Company: ${nmas.data().name} (${nmas.id})\n`);

  const items = (await db.collection(`companies/${nmas.id}/menuItems`).get()).docs.map(d => ({ id: d.id, ...(d.data() as any) }));
  const byNorm = new Map(items.map(i => [norm(i.name), i]));
  console.log(`Firestore: ${items.length} items\n`);

  const missing: string[] = [];
  const priceMismatch: string[] = [];
  const modGap: string[] = [];

  for (const a of AMBIT) {
    const f = byNorm.get(norm(a.name));
    if (!f) { missing.push(a.name); continue; }
    if (f.price !== a.price && norm(a.name) !== 'comida') {
      priceMismatch.push(`${a.name}: Firestore $${f.price} vs Ambit $${a.price}`);
    }
    if (a.modifiers) {
      const fmods = (f.modifiers || []) as any[];
      for (const am of a.modifiers) {
        const inGroup = fmods.filter((m: any) => norm(m.group || '') === norm(am.group));
        if (inGroup.length === 0) {
          modGap.push(`${a.name} → missing group "${am.group}" (${am.options.length} opts)`);
          continue;
        }
        const fOptNames = new Set(inGroup.map((m: any) => norm(m.name)));
        const missOpts = am.options.filter(o => !fOptNames.has(norm(o.name)));
        if (missOpts.length) {
          modGap.push(`${a.name} → group "${am.group}" missing options: ${missOpts.map(o => o.name).join(', ')}`);
        }
      }
    }
  }
  // Items in Firestore not on Ambit
  const ambitNorms = new Set(AMBIT.map(a => norm(a.name)));
  const extra = items.filter(i => !ambitNorms.has(norm(i.name)));

  console.log(`──── MISSING IN FIRESTORE (${missing.length}) ────`);
  missing.forEach(m => console.log(`  ❌ ${m}`));
  console.log(`\n──── PRICE MISMATCH (${priceMismatch.length}) ────`);
  priceMismatch.forEach(m => console.log(`  💲 ${m}`));
  console.log(`\n──── MODIFIER GAPS (${modGap.length}) ────`);
  modGap.forEach(m => console.log(`  🔧 ${m}`));
  console.log(`\n──── EXTRA IN FIRESTORE (not on Ambit) (${extra.length}) ────`);
  extra.forEach(e => console.log(`  ➕ ${e.name} [${e.category}] $${e.price} ${e.available === false ? '(unavailable)' : ''}`));

  console.log(`\n──── SUMMARY ────`);
  console.log(`  Ambit items:           ${AMBIT.length}`);
  console.log(`  Firestore items:       ${items.length}`);
  console.log(`  Missing:               ${missing.length}`);
  console.log(`  Price mismatches:      ${priceMismatch.length}`);
  console.log(`  Modifier gaps:         ${modGap.length}`);
  console.log(`  Extra (Firestore-only): ${extra.length}`);
}
main().catch(e => { console.error(e); process.exit(1); });
