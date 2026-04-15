// scripts/ingest/categorize-items.ts
// Classifies catalogItems (where category === "Sin categoría" or "Verduras") into
// one of six buckets by keyword matching on product name:
//   Pescado · Pollo · Carne · Fruta · Verdura · Abarrotes (fallback)
//
// Usage:
//   npx tsx scripts/ingest/categorize-items.ts            # dry-run, shows counts + examples
//   npx tsx scripts/ingest/categorize-items.ts --write    # commits to Firestore (needs ./service-account.json or firebase CLI ADC)
//   npx tsx scripts/ingest/categorize-items.ts --sample=5 # show more per-bucket examples

import { existsSync, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const DRY_RUN = !process.argv.includes('--write');
const SAMPLE = Number(process.argv.find((a) => a.startsWith('--sample='))?.split('=')[1] ?? 3);

type Category = 'Pescado' | 'Pollo' | 'Carne' | 'Fruta' | 'Verdura' | 'Abarrotes';

/** Pre-pass: items that contain any of these keywords are NOT food even if
 * they coincidentally match a fruit/veggie/meat pattern. Routes them straight
 * to Abarrotes. Examples: "Escobeta Mango" (brush handle), "Tisana de Piña"
 * (tea), packaging, cleaning supplies, disposables. */
const NON_FOOD_OVERRIDES: RegExp[] = [
  // Beverages / infusions — piña/limón/etc. inside a "tisana de X" is not fresh fruit
  /\b(tisana|infusi[oó]n|t[eé]\s+de\s|concentrado(?:\s+\w+)*\s+(?:fresa|lim[oó]n|pi[ñn]a|mango|naranja|fruta))\b/i,
  // Cleaning supplies, brushes & tools — "mango" here is a handle, not a fruit
  /\b(escobeta|cepillo|trapeador|jerga|detergente|desengrasante|cloro|jab[oó]n|lavalo[sz]a|limpiador|pa[ñn]o|esponja|fibra\s+(?:roja|verde|industrial)|jalador|recogedor)\b/i,
  // Disposables / packaging
  /\b(contenedor|charola|vaso|plato|tenedor|cuchara|cuchillo\s+desechable|servilleta|film|papel\s+aluminio|papel\s+encerado|bolsa\s+(?:hermetica|plastica|kraft|negra|para))\b/i,
  // PPE / kitchen supplies
  /\b(guante|cubrebocas|careta|gorro\s+industrial|mandil|delantal|cofia|bata\s+desechable)\b/i,
  // Processed foods that merely _mention_ a fruit/veg flavor — these belong in Abarrotes
  /\b(gelatina|jalea|mermelada|conserva|enlatad[oa]|palomita|hojaldre|pay|tarta|pastel|galleta|cereal|cornflakes|granola|aderezo|jarabe|jocoque|yogur[t]?|activia|l[aá]cteo|leche\s+(?:condensada|evaporada|entera|descremada|deslactosada|en\s+polvo)|helado|paleta\s+(?:helada|de\s+hielo)|nieve\s+de)\b/i,
  // Sauces & condiments that happen to reference an ingredient
  /\b(salsa\s+(?:de\s+)?(?:ostion|ostra|soya|inglesa|tomate|catsup|cátsup|mostaza|mayonesa|barbeque|bbq|chile|picante|valentina|tabasco|bufalo))\b/i,
  /\b(mayonesa|c[aá]tsup|catsup|mostaza|vinagre|aceite|miel|az[uú]car|sal\s+de\s+|harina)\b/i,
  // Beverages (juice / nectar / soft drinks) — the flavor word follows the beverage noun
  /\b(jugo|n[eé]ctar|refresco|refrescos?|bebida|smoothie|licuado|agua\s+de\s+sabor|t[eé]\s+negro|t[eé]\s+verde|chocomilk)\b/i,
  // Snacks / crisps / candy
  /\b(chips|papas\s+chips|goma\s+con|chocolate|caramelo|dulce|chicle|bombones|malvaviscos?|frituras?)\b/i,
];

/** Keyword rules, evaluated top-to-bottom. First match wins.
 * ORDER MATTERS: Carne runs BEFORE Pollo so "pierna de cordero" resolves to
 * Carne (cordero match) rather than Pollo (pierna match). */
const RULES: Array<{ category: Category; patterns: RegExp[] }> = [
  {
    category: 'Pescado',
    patterns: [
      /\b(pescad|mariscos?|filete\s+(basa|tilapia|salm[oó]n|merluza|atun|r[oó]balo|huachinango|pez))/i,
      /\b(tilapia|salm[oó]n|atun|at[uú]n|bacalao|trucha|sardina|anchoa|mojarra|huachinango|r[oó]balo|merluza|dorado|marlin|basa|caballa|jurel)\b/i,
      /\b(camar[oó]n|langostino|langosta|pulpo|calamar|almeja|mejill[oó]n|ostion|ostra|cangrejo|jaiba|abul[oó]n|caracol)\b/i,
      /\b(sushi|sashimi|surimi|kanikama)\b/i,
    ],
  },
  {
    category: 'Carne',
    patterns: [
      // Beef
      /\b(res|bistec|arrachera|rib\s?eye|t-?bone|sirloin|picanha|diezmillo|chambarete|falda|chuleta|costilla(s)?|cecina|lomo\s+de\s+res|milanesa(\s+de\s+res)?|palomilla|retazo|carne\s+molida|molida\s+de\s+res|molida\s+mixta|molida\s+especial)\b/i,
      // Pork
      /\b(cerdo|puerco|tocino|jam[oó]n|salchicha|chorizo|carnitas|chamorro|al\s+pastor|bondiola|panceta|morcilla|chicharr[oó]n|barbacoa)\b/i,
      // Lamb/goat/rabbit/venison (runs before Pollo so "pierna de cordero" wins)
      /\b(borrego|cordero|cabra|chivo|conejo|venado)\b/i,
      // Offal
      /\b(lengua|h[ií]gado|pancita|buche|tripa|moronga|rabo\s+de\s+res|cabeza\s+de\s+res)\b/i,
      // General "meat" adjectives
      /\b(carpaccio|tasajo)\b/i,
    ],
  },
  {
    category: 'Pollo',
    patterns: [
      /\b(pollo|pechuga|muslo|pierna|alita|alas?|gallina|gallinas?|codorni[sz])\b/i,
    ],
  },
  {
    category: 'Fruta',
    patterns: [
      /\b(manzana|pl[aá]tano|platano|naranja|lim[oó]n|limon|fresa|pi[ñn]a|papaya|mel[oó]n|sand[ií]a|sandia|uva|pera|durazno|cereza|ciruela|guayaba|coco|kiwi|mamey|chabacano|higo|frambuesa|zarzamora|arandano|ar[aá]ndano|blueberry|carambolo|tamarindo|lich[ií]|maracuy[aá]|granada|pitay?a|tejocote|guan[aá]bana|toronja|mandarina|d[aá]til|frutos?\s+rojos|frutos?\s+secos|berries)\b/i,
      // Mango — only when clearly a fruit (not "mango largo", "mango corto")
      /\bmango(?!\s+(?:largo|corto|de))\b/i,
    ],
  },
  {
    category: 'Verdura',
    patterns: [
      /\b(cebolla|ajo|jitomate|tomate|chile|chiles|calabaza|calabacita|zanahoria|apio|lechuga|espinaca|acelga|br[oó]col[iy]|coliflor|pepino|pimiento|betabel|r[aá]bano|nopal|champi[ñn][oó]n|hongos?|ejote|elote|ma[ií]z|alcachofa|arugula|ar[uú]gula|rucula|r[uú]cula|berenjena|col\b|coles|escarola|esp[aá]rrago|haba|habas|poro|perejil|cilantro|epazote|albahaca|hierbabuena|menta|kale|endivia|papa|papas|camote|batata|yuca|aguacate|jicama|j[ií]cama|guaje|flor\s+de\s+calabaza|cuitlacoche|huitlacoche|ch[ií]charo|chayote|hoja\s+santa|microgreen|vegetales?|vegetal)\b/i,
    ],
  },
];

// Normalize for regex matching (strip diacritics, lowercase)
function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function classify(name: string): Category {
  const norm = normalize(name);
  // Pre-pass: non-food override (e.g. "Escobeta Mango" is a brush handle, not a fruit)
  for (const re of NON_FOOD_OVERRIDES) {
    if (re.test(name) || re.test(norm)) return 'Abarrotes';
  }
  for (const rule of RULES) {
    for (const re of rule.patterns) {
      // Apply regex against both original and normalized — some rules include
      // accented forms so either can match.
      if (re.test(name) || re.test(norm)) return rule.category;
    }
  }
  return 'Abarrotes';
}

async function initFirestore() {
  const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const saPath = './service-account.json';
  if (existsSync(saPath)) {
    const sa = JSON.parse(readFileSync(saPath, 'utf8'));
    initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
    console.log('Auth: service-account.json');
  } else {
    const dir = join(homedir(), '.config/firebase');
    const files = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('application_default_credentials.json'))
      : [];
    if (files.length && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = join(dir, files[0]);
    }
    initializeApp({ credential: applicationDefault(), projectId: 'studio-2129569698-d805d' });
    console.log(`Auth: ${process.env.GOOGLE_APPLICATION_CREDENTIALS ?? 'ADC default'}`);
  }
  return getFirestore();
}

async function main() {
  const db = await initFirestore();

  // Fetch all catalogItems. We classify any whose category is empty, "Sin categoría", or "Verduras" (to normalize the legacy smoke-test category to singular "Verdura").
  console.log('Fetching catalogItems...');
  const snap = await db.collection('catalogItems').get();
  console.log(`Total catalogItems: ${snap.size}`);

  const toUpdate: Array<{ id: string; name: string; from: string; to: Category }> = [];
  const byBucket = new Map<Category, string[]>();
  let alreadyCategorized = 0;

  for (const doc of snap.docs) {
    const d = doc.data();
    const name = (d.name as string) ?? '';
    const current = (d.category as string | undefined) ?? '';
    const needsUpdate =
      !current || current === 'Sin categoría' || current === 'Verduras';
    if (!needsUpdate) {
      alreadyCategorized++;
      continue;
    }
    const bucket = classify(name);
    toUpdate.push({ id: doc.id, name, from: current || '(empty)', to: bucket });
    const list = byBucket.get(bucket) ?? [];
    list.push(name);
    byBucket.set(bucket, list);
  }

  // Report
  console.log('\n────────────────────────────────────────────');
  console.log(`Already categorized (untouched): ${alreadyCategorized}`);
  console.log(`Queued for update:               ${toUpdate.length}`);
  console.log('────────────────────────────────────────────');
  for (const cat of ['Pescado', 'Pollo', 'Carne', 'Fruta', 'Verdura', 'Abarrotes'] as Category[]) {
    const items = byBucket.get(cat) ?? [];
    console.log(`\n${cat}: ${items.length}`);
    for (const n of items.slice(0, SAMPLE)) console.log(`  • ${n}`);
    if (items.length > SAMPLE) console.log(`  … (${items.length - SAMPLE} more)`);
  }
  console.log('\n────────────────────────────────────────────');

  if (DRY_RUN) {
    console.log('Dry-run only. Re-run with --write to commit.');
    return;
  }

  // Batch-write in chunks of 400 (Firestore cap is 500 ops/batch)
  const CHUNK = 400;
  let written = 0;
  for (let i = 0; i < toUpdate.length; i += CHUNK) {
    const batch = db.batch();
    for (const u of toUpdate.slice(i, i + CHUNK)) {
      batch.update(db.collection('catalogItems').doc(u.id), { category: u.to });
    }
    await batch.commit();
    written += Math.min(CHUNK, toUpdate.length - i);
    console.log(`Updated ${written} / ${toUpdate.length}`);
  }
  console.log(`\n✓ Done. ${written} catalog items recategorized.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
