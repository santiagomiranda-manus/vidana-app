// scripts/sync-nmas-from-ambit.ts
//
// Syncs the Vidana N+ menu to be an exact duplicate of
// https://vidananmas.ambit.la/ambitone
//
// Rules:
//   - Items in Ambit not in Vidana  → CREATE (with imageUrl, price, category)
//   - Items in both                 → UPDATE name casing / price / category / imageUrl
//   - Items in Vidana not in Ambit  → KEEP (operator-only items like breakfast
//                                          live in Vidana but never appear on Ambit;
//                                          deactivation is manual, never automatic)
//
// Intentional exception: the exec-lunch "Comida" item has modifier-based pricing.
// Ambit lists it at $0 (modifier driven). We preserve Vidana's current price on
// that item to avoid breaking the configured modifiers — you can update manually
// once modifier sync is implemented.
//
// Usage:
//   npx tsx scripts/sync-nmas-from-ambit.ts            # dry-run
//   npx tsx scripts/sync-nmas-from-ambit.ts --write    # requires ./service-account.json

const DRY_RUN = !process.argv.includes('--write');

// ─── Source of truth: Ambit N+ menu (scraped 2026-04-16) ───────────────────
interface AmbitItem {
  name: string;
  price: number;
  category: string;
  imageUrl?: string;
}

const IMG = (k: string) =>
  `https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IiR7a30iLCJlZGl0cyI6eyJyZXNpemUiOnsid2lkdGgiOjEyODAsImZpdCI6ImNvdmVyIiwid2l0aG91dEVubGFyZ2VtZW50Ijp0cnVlfX19`
    .replace('${k}', k);

const AMBIT_ITEMS: AmbitItem[] = [
  // MENÚ EJECUTIVO
  { name: 'Comida', price: 0, category: 'Menú Ejecutivo', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjMyOWQzNjJhYjNmZmI3OTc1MDE0MzU2ZTBlYmJkZmIxLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Americano - complemento comida ejecutiva', price: 0, category: 'Menú Ejecutivo' },

  // BEBIDAS
  { name: 'Coca cola sin azúcar', price: 32, category: 'Bebidas', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImM1ZDhhMmQ0NmMzZDZjMGY0ODNjZjliMmY2ZmY4ZTExLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Coca Cola', price: 32, category: 'Bebidas', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjY4NGE5MDJhNzY0ZTlmODg5ODUxZGIwZDYyYzMxZDYyLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Topo chico', price: 35, category: 'Bebidas', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6Ijk1Mzk5OGYwNzRlODIxZGM2MmI1MjMyYjM5NTljNDFjLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Agua embotellada', price: 25, category: 'Bebidas', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjAzNzk0NzJhNDU2MTZiMWQwZDEwY2QwOWE1OTA0ZTUwLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },

  // PROTEIN SHAKE
  { name: 'Protein Shake Frutos Rojos', price: 105, category: 'Protein Shake', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImJjM2MyY2VjZmJjZDcyZjA4NGVjNDNmZGI1Y2IzOTRkLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Protein Shake Choco-Cacahuate', price: 95, category: 'Protein Shake', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjJhOWY4ZTA4MmYzNGViMDFiOTkwOGE2NmY5OWYzMzA2LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Protein Shake Plátano', price: 95, category: 'Protein Shake', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImQzNzExMzQxMTUxZDRlNmEwNDRjNDdhYzY2MzQyZTc3LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Protein Shake Café', price: 95, category: 'Protein Shake', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImIyZTYwNzk0NTI0MDMyODc4NzNlZmEyOTg0ZGE2NGNjLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },

  // CAFÉ
  { name: 'Espresso', price: 45, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6Ijk0ZTRmNjQ3YjdhMmY3MzE2ZDQyYTE0NDUxZjE4MmQzLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Espresso Americano', price: 50, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImVlMmZlZDA3M2UzYWI1N2M1Yjg0ZmMxN2RkNmRkZTEyLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Latte', price: 65, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImNhZGYyMGFkNWI2N2Y4YWZhZDliM2I1MmVjMmRjNTJkLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Latte Vainilla', price: 70, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjNkMjBmMmVkZDNkMjVhNTE5YjE4YmZkYjdhOWQ3ODljLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Latte Mocha', price: 70, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImVlNWM0ZDA5MjExYjI4YmM3YzFiMjg3MWViMjJlODY2LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Matcha Latte', price: 70, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6Ijg3YTQzMWY1YTE3YWY4ZTkyZjY4NmI5NjVlZGZiNTY4LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chai Latte', price: 70, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjYzYzliY2NjZGI0ZTBlNmY1NjliYzlhY2JiNmZjNDk5LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Golden Milk Latte', price: 70, category: 'Café', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImYxZTU1ODk5NGY2NmNkZGY5ZTM2NTU0YmU1ZDIyMzNiLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Té hierbabuena', price: 50, category: 'Café' },
  { name: 'Capuchino', price: 65, category: 'Café' },

  // PAN DULCE
  { name: 'Orejita', price: 32, category: 'Pan Dulce', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6Ijk3MTcyMGNlZDllNjNmZjEyNGZjYzQwNWE4ZGM2OTIzLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chocolatin', price: 35, category: 'Pan Dulce', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjJjMjA5ZTBiMjM5ZmY0MDM1ZGNiYTBkZGRhM2QxMjFjLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Croissant', price: 35, category: 'Pan Dulce', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjI3MzAzZDE1YTAxYjkzZmM3YmY5YmY3OTdkYTcwMWJjLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Concha de chocolate', price: 32, category: 'Pan Dulce', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjU0ODM5NTE4YTRmZDk5MjZiOTFmYWQzODc3ZjdlNTc1LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Concha de vainilla', price: 32, category: 'Pan Dulce', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImY5OTQ2MjI0Nzc3YTMyZmVhZDM2MDNhNjEyMmE5ZWRiLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Obleas', price: 40, category: 'Pan Dulce' },

  // ENTREPANES
  { name: 'Chapata de tres quesos con chipotle', price: 110, category: 'Entrepanes', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjAxYjhjZjRkMzQwY2EwOWY3NmNmM2E1OWQwNmM1NGY3LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chapata capresse', price: 105, category: 'Entrepanes', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImUyNzk5MjEwNTJmZDk4NjYxYTM5ZGYzZjZkMDJhODcwLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chapata de pavo y queso mozzarella', price: 105, category: 'Entrepanes', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImIwMDYxNjdiN2I4MDUzNTVkMTljMGM4Y2YwYWNmYTY1LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },

  // SNACKS
  { name: 'Churrito de amaranto chipotle', price: 28, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImE1MGY2NDNhNzA2Yjg0ZDA5NTM4ZjQzMzA4NThiZGNmLnBuZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Churrito de amaranto natural', price: 28, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjRhYzM3M2JmNmU4ZTcwOGYyMjI0YWZhYmE3YmUyZGVhLnBuZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Hojuela de papa chipotle', price: 32, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImZlOGI5MmNmYWFlOThjY2Q4MmQ0YjE3MjQ5MTFmNTU0LnBuZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Hojuela de papa natural', price: 32, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjAzODM0MTU3OGYxODg3MzU0ZmMzY2YzNmYxYWM3ZTk5LnBuZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chips de Jícama Fuego', price: 32, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjM4Mjc5OTkyNTg5MWRjN2I5Y2I4Y2YzNTNiMjM5MGYyLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chips de Jícama Sal y Limón', price: 32, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6IjI2Yjg0YzI2NDNmN2FjNzE3ODUxMWQ5OGE1YzQwMTkwLmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
  { name: 'Chips de Jícama Adobada', price: 32, category: 'Snacks', imageUrl: 'https://images.letseat.mx/eyJidWNrZXQiOiJsZXRzZWF0LmltYWdlcyIsImtleSI6ImMzNDQwYmZmMTAwNzIzODA0OWYyODk0MTZlMzI2OTc3LmpwZyIsImVkaXRzIjp7InJlc2l6ZSI6eyJ3aWR0aCI6MTI4MCwiZml0IjoiY292ZXIiLCJ3aXRob3V0RW5sYXJnZW1lbnQiOnRydWV9fX0=' },
];

// Item name(s) to leave alone (modifier-driven pricing we shouldn't touch)
const PRICE_LOCK = new Set(['comida']);

function normalize(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function nameMatches(a: string, b: string) {
  return normalize(a) === normalize(b);
}

async function main() {
  console.log(`\n🔄 N+ Menu Sync — ${DRY_RUN ? 'DRY RUN (read-only)' : '⚠️  WRITE MODE'}`);
  console.log(`   Source:  https://vidananmas.ambit.la/ambitone (${AMBIT_ITEMS.length} items)`);
  console.log(`   Target:  Firestore N+ company\n`);

  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { readFileSync, existsSync } = await import('fs');

  if (!existsSync('./service-account.json')) {
    console.error('❌  ./service-account.json not found.');
    console.error('   Download from Firebase Console → Project Settings → Service Accounts → Generate new private key.');
    process.exit(1);
  }

  const sa = JSON.parse(readFileSync('./service-account.json', 'utf8'));
  initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
  const db = getFirestore();

  // 1. Find the N+ company
  const companiesSnap = await db.collection('companies').get();
  const nmas = companiesSnap.docs.find(d => {
    const name: string = (d.data().name || '').toLowerCase();
    return name.includes('televisa') || name.includes('n+') || name.includes('nmas') ||
           name.includes('n mas') || name.includes('noticieros');
  });

  if (!nmas) {
    console.log('Available companies:');
    companiesSnap.docs.forEach(d => console.log(`  ${d.id}: ${d.data().name}`));
    console.error('\n❌  Could not find N+ / Televisa company.');
    process.exit(1);
  }

  const companyId = nmas.id;
  console.log(`📺  Company: ${nmas.data().name} (${companyId})\n`);

  // 2. Load current menuItems
  const itemsSnap = await db.collection(`companies/${companyId}/menuItems`).get();
  const currentItems = itemsSnap.docs.map(d => ({ id: d.id, ref: d.ref, ...(d.data() as any) }));
  console.log(`   Found ${currentItems.length} existing menuItems\n`);

  let toCreate = 0, toUpdate = 0, unchanged = 0;
  const batch = db.batch();

  // Track which Ambit items found a match in Vidana
  const matchedAmbit = new Set<string>();

  // 3. For each Vidana item, see if Ambit has it
  for (const item of currentItems) {
    const ambitMatch = AMBIT_ITEMS.find(a => nameMatches(a.name, item.name));

    if (ambitMatch) {
      matchedAmbit.add(normalize(ambitMatch.name));

      const updates: Record<string, any> = {};

      // Name — update to Ambit's casing if different
      if (item.name !== ambitMatch.name) updates.name = ambitMatch.name;

      // Price — skip modifier-driven items
      if (!PRICE_LOCK.has(normalize(item.name)) && item.price !== ambitMatch.price) {
        updates.price = ambitMatch.price;
      }

      // Category
      if (item.category !== ambitMatch.category) updates.category = ambitMatch.category;

      // imageUrl — only set if Ambit has one AND Vidana's current is missing or different
      if (ambitMatch.imageUrl && item.imageUrl !== ambitMatch.imageUrl) {
        updates.imageUrl = ambitMatch.imageUrl;
      }

      // Ensure available (clear false if previously deactivated)
      if (item.available === false) updates.available = true;

      if (Object.keys(updates).length > 0) {
        console.log(`  ✏️  UPDATE   : ${item.name}`);
        for (const [k, v] of Object.entries(updates)) {
          const before = item[k];
          const beforeStr = typeof before === 'string' && before.length > 60 ? before.slice(0, 60) + '…' : String(before);
          const afterStr = typeof v === 'string' && v.length > 60 ? (v as string).slice(0, 60) + '…' : String(v);
          console.log(`       · ${k}: ${beforeStr}  →  ${afterStr}`);
        }
        toUpdate++;
        if (!DRY_RUN) batch.update(item.ref, updates);
      } else {
        unchanged++;
      }
    } else {
      // Item exists in Vidana but not in Ambit → skip (user wants to keep breakfast/etc.)
      console.log(`  ⏭  KEEP      : ${item.name}  (not in Ambit, left untouched)`);
    }
  }

  // 4. Create items in Ambit that weren't matched
  for (const ambit of AMBIT_ITEMS) {
    if (matchedAmbit.has(normalize(ambit.name))) continue;

    console.log(`  ➕ CREATE   : ${ambit.name}  [${ambit.category}]  $${ambit.price}`);
    toCreate++;
    if (!DRY_RUN) {
      const newRef = db.collection(`companies/${companyId}/menuItems`).doc();
      batch.set(newRef, {
        name: ambit.name,
        price: ambit.price,
        category: ambit.category,
        companyId,
        ...(ambit.imageUrl ? { imageUrl: ambit.imageUrl } : {}),
        available: true,
      });
    }
  }

  // 5. Commit
  console.log(`\n📊  Summary:`);
  console.log(`       create     : ${toCreate}`);
  console.log(`       update     : ${toUpdate}`);
  console.log(`       unchanged  : ${unchanged}`);

  if (!DRY_RUN && (toCreate + toUpdate) > 0) {
    await batch.commit();
    console.log(`\n✅  Committed.`);
  } else if (DRY_RUN) {
    console.log(`\n💡  Re-run with --write to apply.`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
