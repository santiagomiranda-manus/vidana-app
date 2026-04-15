// scripts/ingest/ingest-suppliers.ts
// Parses the ~/Documents/Vidana/Precios Proveedores folder and either previews
// (default) or writes suppliers / catalogItems / supplierPrices to Firestore.
//
// Usage:
//   npx tsx scripts/ingest/ingest-suppliers.ts            # dry-run, prints summary
//   npx tsx scripts/ingest/ingest-suppliers.ts --verbose  # dry-run with per-row detail
//   npx tsx scripts/ingest/ingest-suppliers.ts --write    # requires ./service-account.json
//
// Dedupe rule: one catalogItem per (lowercased-name, canonicalUnit).
// All prices ingested in this run share a single quoteId per supplier (= this batch).

import * as XLSX from 'xlsx';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const BASE = '/Users/santiagomiranda/Documents/Vidana/Precios Proveedores';
const DRY_RUN = !process.argv.includes('--write');
const VERBOSE = process.argv.includes('--verbose');

type Unit = 'kg' | 'l' | 'pz' | 'g' | 'ml';

interface SupplierInfo {
  name?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  paymentTerms?: string;
}

interface PriceRow {
  insumo: string;
  unitRaw: string;
  unit: Unit;
  precio: number;
}

interface SupplierResult {
  folder: string;
  altaFile?: string;
  priceListFile?: string;
  info: SupplierInfo;
  rows: PriceRow[];
  warnings: string[];
}

// ---------- File scanning ----------
function walk(dir: string, maxDepth = 3): string[] {
  const out: string[] = [];
  function rec(d: string, depth: number) {
    if (depth > maxDepth) return;
    let entries: string[] = [];
    try {
      entries = readdirSync(d);
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(d, e);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) rec(full, depth + 1);
      else out.push(full);
    }
  }
  rec(dir, 0);
  return out;
}

function basename(p: string): string {
  return p.split('/').pop() ?? p;
}
const isAlta = (p: string) => {
  if (!/\.xlsx$/i.test(p)) return false;
  const n = basename(p);
  return (
    /ALTA[_\s]?DE[_\s]?PROVEEDORES/i.test(n) ||
    /ALTA[_\s]?PROYECTOS/i.test(n) ||
    /DATOS[_\s]?PARA[_\s]?FACTURAR/i.test(n)
  );
};
const isPriceListName = (p: string) =>
  /\.xlsx$/i.test(p) && /LISTA[_\s]*DE[_\s]*PRECIOS/i.test(basename(p));
const isAnyXlsxInPriceDir = (p: string) =>
  /\/LISTA DE PRECIOS\//i.test(p) && /\.xlsx$/i.test(p);

// ---------- ALTA parsing ----------
function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  return String(v).trim();
}

function readFirstSheet(path: string): string[][] {
  const wb = XLSX.readFile(path);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][];
  return rows.map((r) => r.map(cellText));
}

/**
 * Find value associated with a label cell. Strategy:
 * 1. Scan cells matching labelRegex.
 * 2. For each match, prefer the nearest non-empty cell to the right on the same row.
 * 3. If nothing on the same row after label, try the cell directly below.
 */
function findLabelValue(grid: string[][], labelRegex: RegExp): string | undefined {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      const cell = grid[r][c];
      if (!cell) continue;
      if (!labelRegex.test(cell)) continue;
      // Look right on same row
      for (let cc = c + 1; cc < grid[r].length; cc++) {
        const v = grid[r][cc];
        if (v && !labelRegex.test(v)) return v;
      }
      // Look below
      if (r + 1 < grid.length) {
        for (let cc = c; cc <= c + 3 && cc < grid[r + 1].length; cc++) {
          const v = grid[r + 1][cc];
          if (v) return v;
        }
      }
    }
  }
  return undefined;
}

function parseAlta(path: string): SupplierInfo {
  try {
    const grid = readFirstSheet(path);
    const name = findLabelValue(grid, /RAZ[ÓO]N\s*SOCIAL/i);
    const contactName = findLabelValue(grid, /PERSONA\s*DE\s*CONTACTO/i);
    const phone = findLabelValue(grid, /TEL[EÉ]FONO/i);
    const emailRaw =
      findLabelValue(grid, /E-?MAIL\s*PARA\s*ENVIOS/i) ??
      findLabelValue(grid, /E-?MAIL/i);
    const email = emailRaw ? emailRaw.split(/[,;]/)[0].trim() : undefined;
    const creditoRaw = findLabelValue(grid, /CR[EÉ]DITO/i);
    // Reject values that are actually other label words the template placed nearby
    const blocklist = /^(DESCUENTOS|PENALIZACIONES|FORMA DE PAGO|METODO DE PAGO|CFDI|USO DE CFDI)$/i;
    const credito = creditoRaw && !blocklist.test(creditoRaw.trim()) ? creditoRaw.trim() : undefined;
    // Normalize things like "7", "7 dias", "7 días", "8" → "7 días neto"
    let paymentTerms: string | undefined;
    if (credito) {
      const num = credito.match(/\d+/)?.[0];
      if (num && num !== '0') paymentTerms = `${num} días`;
      else if (!num) paymentTerms = credito;
    }
    return {
      name: name?.replace(/\s+/g, ' ').trim(),
      contactName: contactName?.replace(/\s+/g, ' ').trim(),
      phone: phone?.replace(/\s+/g, ' ').trim(),
      email,
      paymentTerms,
    };
  } catch (e) {
    return {};
  }
}

// ---------- Price list parsing ----------
function normalizeUnit(raw: string): Unit {
  const u = raw.trim().toLowerCase().replace(/[.\s]/g, '');
  if (!u) return 'pz';
  if (/^(kg|kgs?|kilos?|kilogramos?)$/i.test(u)) return 'kg';
  if (/^(l|lt|lts|litros?|gal[oó]n|gal|galones?)$/i.test(u)) return 'l';
  if (/^(ml|mls|mililitros?)$/i.test(u)) return 'ml';
  if (/^(g|gs|gr|grs|gramos?)$/i.test(u)) return 'g';
  // Pieza, PZA, Caja, Unidad, Paquete, Bulto, etc. → 'pz'
  return 'pz';
}

/** Given a grid + start row + candidate columns, pick the column whose median value
 * looks most "price-like" (>= 5, not all 1s). Returns -1 if none plausible. */
function pickPriceColumn(grid: string[][], startRow: number, candidates: number[]): number {
  let bestCol = -1;
  let bestMedian = 0;
  for (const c of candidates) {
    const nums: number[] = [];
    for (let i = startRow; i < Math.min(grid.length, startRow + 200); i++) {
      const v = grid[i]?.[c];
      if (v === undefined) continue;
      const n = Number(typeof v === 'string' ? v.replace(/[^0-9.\-]/g, '') : v);
      if (Number.isFinite(n) && n > 0) nums.push(n);
    }
    if (nums.length < 3) continue;
    nums.sort((a, b) => a - b);
    const median = nums[Math.floor(nums.length / 2)];
    // Exclude columns that are overwhelmingly "1" (qty columns)
    const onesRatio = nums.filter((n) => n === 1).length / nums.length;
    if (onesRatio > 0.6) continue;
    if (median < 2) continue;
    if (median > bestMedian) {
      bestMedian = median;
      bestCol = c;
    }
  }
  return bestCol;
}

function parsePriceList(path: string): { rows: PriceRow[]; warnings: string[] } {
  const wb = XLSX.readFile(path);
  const rows: PriceRow[] = [];
  const warnings: string[] = [];
  for (const sheetName of wb.SheetNames) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
      header: 1,
      defval: '',
    }) as unknown[][];
    const grid = data.map((r) => r.map(cellText));
    if (grid.length === 0) continue;

    // 1. Try to find a header row
    let headerIdx = -1;
    for (let i = 0; i < Math.min(grid.length, 30); i++) {
      const row = grid[i].map((c) => c.toLowerCase());
      const hasName = row.some((c) => /\b(insumo|insumos|inusmo|producto|descripci)/.test(c));
      const hasUnit = row.some((c) => /\bunidad/.test(c));
      const hasPrice = row.some((c) => /\bprecio|\bcantidad/.test(c)); // accept CANTIDAD as price-column label
      if (hasName && (hasPrice || hasUnit)) {
        headerIdx = i;
        break;
      }
    }

    let insumoCol = -1;
    let unidadCol = -1;
    let precioCol = -1;
    let dataStart = 0;

    if (headerIdx >= 0) {
      const header = grid[headerIdx].map((c) => c.toLowerCase());
      insumoCol = header.findIndex((c) => /\b(insumo|inusmo|producto|descripci)/.test(c));
      unidadCol = header.findIndex((c) => /\bunidad/.test(c));
      precioCol = header.findIndex((c) => /^precio$/.test(c.trim()) || /\bprecio\b/.test(c));
      if (precioCol < 0) {
        // fallback: try "CANTIDAD" column or median-heuristic
        const cantidadCol = header.findIndex((c) => /\bcantidad\b/.test(c));
        const guess = pickPriceColumn(
          grid,
          headerIdx + 1,
          Array.from({ length: grid[headerIdx].length }, (_, i) => i).filter(
            (i) => i !== insumoCol && i !== unidadCol,
          ),
        );
        precioCol = guess >= 0 ? guess : cantidadCol;
      }
      dataStart = headerIdx + 1;
    } else {
      // 2. Headerless heuristic: assume column layout.
      //    Column 0 might be a SKU, column 1 product name, column 2 unit, then price column guessed by median.
      //    Detect insumo col = first column whose median cell is a string (not numeric) AND length > 3.
      const candidateNameCols = [1, 0, 2];
      for (const c of candidateNameCols) {
        let textCount = 0;
        let sampled = 0;
        for (let i = 0; i < Math.min(20, grid.length); i++) {
          const v = grid[i]?.[c];
          if (v === undefined || v === '') continue;
          sampled++;
          if (Number.isNaN(Number(v)) && v.length > 3) textCount++;
        }
        if (sampled > 3 && textCount / sampled > 0.6) {
          insumoCol = c;
          break;
        }
      }
      if (insumoCol < 0) continue;
      // Unit col = next col that's mostly short strings (kg, pza, etc.)
      const candidateUnitCols = [insumoCol + 1, insumoCol + 2];
      for (const c of candidateUnitCols) {
        let hits = 0;
        let sampled = 0;
        for (let i = 0; i < Math.min(20, grid.length); i++) {
          const v = grid[i]?.[c];
          if (v === undefined || v === '') continue;
          sampled++;
          if (v.length <= 6 && Number.isNaN(Number(v))) hits++;
        }
        if (sampled > 3 && hits / sampled > 0.6) {
          unidadCol = c;
          break;
        }
      }
      const maxCol = Math.max(...grid.map((r) => r.length));
      const candidates = Array.from({ length: maxCol }, (_, i) => i).filter(
        (i) => i !== insumoCol && i !== unidadCol,
      );
      precioCol = pickPriceColumn(grid, 0, candidates);
      dataStart = 0;
    }

    if (insumoCol < 0 || precioCol < 0) continue;

    for (let i = dataStart; i < grid.length; i++) {
      const r = grid[i];
      const insumo = (r[insumoCol] ?? '').replace(/\s+/g, ' ').trim();
      const unitRaw = unidadCol >= 0 ? (r[unidadCol] ?? '').trim() : '';
      const precioRaw = r[precioCol] ?? '';
      if (!insumo) continue;
      // Skip rows that look like headers (cell value matches known header words)
      if (/^(insumo|producto|descripci|precio|unidad|cantidad|sku)/i.test(insumo)) continue;
      const precio = Number(
        typeof precioRaw === 'string' ? precioRaw.replace(/[^0-9.\-]/g, '') : precioRaw,
      );
      if (!Number.isFinite(precio) || precio <= 0) {
        if (VERBOSE) warnings.push(`skip "${insumo}" → invalid price ${JSON.stringify(precioRaw)}`);
        continue;
      }
      const unit = normalizeUnit(unitRaw || 'pz');
      rows.push({ insumo, unitRaw, unit, precio });
    }
  }
  return { rows, warnings };
}

// ---------- Per-supplier pipeline ----------
function pickPriceListFile(folder: string): string | undefined {
  const allXlsx = walk(folder).filter((p) => /\.xlsx$/i.test(p));
  if (!allXlsx.length) return undefined;
  // Priority 1: files named "LISTA DE PRECIOS*" anywhere in supplier folder
  const listaByName = allXlsx.filter(isPriceListName);
  if (listaByName.length) {
    return listaByName.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  }
  // Priority 2: any xlsx under /LISTA DE PRECIOS/ directory
  const inPriceDir = allXlsx.filter(isAnyXlsxInPriceDir);
  if (inPriceDir.length) {
    return inPriceDir.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  }
  // Priority 3: filenames that look like a price list (precios / cotizacion / catalogo)
  const looksLikePrice = allXlsx.filter((p) =>
    /precios|cotizaci|cat[aá]logo|productos/i.test(basename(p)) && !isAlta(p),
  );
  if (looksLikePrice.length) {
    return looksLikePrice.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  }
  return undefined;
}

/** Inspect the first sheet to determine if this xlsx is the ALTA template. */
function looksLikeAltaContent(path: string): boolean {
  try {
    const wb = XLSX.readFile(path);
    if (wb.SheetNames[0] && /ALTA\s*DE\s*PROVEEDORES/i.test(wb.SheetNames[0])) {
      return true;
    }
    const grid = readFirstSheet(path).slice(0, 10).flat().join(' ').toUpperCase();
    return /ALTA DE PROVEEDORES/.test(grid) && /RAZON\s*SOCIAL/.test(grid);
  } catch {
    return false;
  }
}

function pickAltaFile(folder: string): string | undefined {
  const allXlsx = walk(folder).filter((p) => /\.xlsx$/i.test(p));
  if (!allXlsx.length) return undefined;
  // Priority 1: filename match
  const named = allXlsx.filter(isAlta);
  if (named.length) return named.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  // Priority 2: content match (any xlsx whose first sheet matches the template)
  const byContent = allXlsx.filter(looksLikeAltaContent);
  if (byContent.length) return byContent.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  return undefined;
}

function cleanFolderName(folder: string): string {
  const base = folder.split('/').pop() || folder;
  // Strip leading "NN. " or "NN." prefix
  let cleaned = base.replace(/^\d+\.?\s*/, '').trim();
  // If there's a parenthesized brand, prefer it (e.g. "MARIA CONCEPCION (MARITE)" → "MARITE")
  const paren = cleaned.match(/\(([^)]+)\)/);
  if (paren && paren[1].length >= 3) cleaned = paren[1].trim();
  else cleaned = cleaned.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return cleaned;
}

function processSupplier(folder: string): SupplierResult {
  const warnings: string[] = [];
  const altaFile = pickAltaFile(folder);
  const priceListFile = pickPriceListFile(folder);
  const info = altaFile ? parseAlta(altaFile) : {};
  if (!altaFile) warnings.push('No ALTA xlsx found');
  if (!priceListFile) warnings.push('No price list xlsx found');
  let rows: PriceRow[] = [];
  if (priceListFile) {
    const parsed = parsePriceList(priceListFile);
    rows = parsed.rows;
    warnings.push(...parsed.warnings);
    if (!rows.length) warnings.push('Price list had 0 valid rows');
  }
  // Stub: if we have prices but no extracted name, use folder name so supplier + prices still land
  if (!info.name && rows.length > 0) {
    info.name = cleanFolderName(folder);
    warnings.push(`Using folder-derived name "${info.name}" (no ALTA xlsx present — please fill in contact info manually)`);
  }
  return { folder, altaFile, priceListFile, info, rows, warnings };
}

// ---------- Dedupe catalog items ----------
function catalogKey(name: string, unit: Unit): string {
  return `${name.trim().toLowerCase().replace(/\s+/g, ' ')}||${unit}`;
}

// ---------- Main ----------
async function main() {
  const supplierFolders = readdirSync(BASE)
    .filter((n) => {
      try {
        return statSync(join(BASE, n)).isDirectory();
      } catch {
        return false;
      }
    })
    .sort()
    .map((n) => join(BASE, n));

  const results: SupplierResult[] = [];
  for (const folder of supplierFolders) {
    results.push(processSupplier(folder));
  }

  // Dedupe catalog items across all suppliers
  const catalog = new Map<string, { name: string; unit: Unit }>();
  let totalPrices = 0;
  for (const r of results) {
    for (const row of r.rows) {
      const key = catalogKey(row.insumo, row.unit);
      if (!catalog.has(key)) {
        catalog.set(key, { name: row.insumo.replace(/\s+/g, ' ').trim(), unit: row.unit });
      }
      totalPrices++;
    }
  }

  // ---------- Report ----------
  console.log('\n╔══════════════════════════════════════════════════╗');
  console.log('║  PRECIOS PROVEEDORES — ingestion preview        ║');
  console.log('╚══════════════════════════════════════════════════╝\n');
  for (const r of results) {
    const folderShort = r.folder.split('/').pop();
    console.log(`▸ ${folderShort}`);
    console.log(`  name:      ${r.info.name ?? '—'}`);
    console.log(`  contact:   ${r.info.contactName ?? '—'}`);
    console.log(`  email:     ${r.info.email ?? '—'}`);
    console.log(`  phone:     ${r.info.phone ?? '—'}`);
    console.log(`  payment:   ${r.info.paymentTerms ?? '—'}`);
    console.log(
      `  ALTA:      ${r.altaFile ? r.altaFile.split('/').pop() : '✗ missing'}`,
    );
    console.log(
      `  priceList: ${r.priceListFile ? r.priceListFile.split('/').pop() : '✗ missing'}  (${r.rows.length} rows)`,
    );
    if (r.warnings.length && VERBOSE) {
      for (const w of r.warnings) console.log(`    ⚠ ${w}`);
    } else if (r.warnings.length) {
      console.log(`    ⚠ ${r.warnings.length} warning(s) — run with --verbose to see`);
    }
    console.log();
  }
  console.log('────────────────────────────────────────────────────');
  const withName = results.filter((r) => r.info.name).length;
  const withEmail = results.filter((r) => r.info.email).length;
  const withPrices = results.filter((r) => r.rows.length > 0).length;
  console.log(
    `Suppliers:        ${results.length} folders | ${withName} with razón social | ${withEmail} with email`,
  );
  console.log(`Suppliers priced: ${withPrices}`);
  console.log(`Catalog items:    ${catalog.size} unique (${totalPrices} prices total)`);
  console.log('────────────────────────────────────────────────────\n');

  if (DRY_RUN) {
    console.log('Dry-run only. Re-run with --write (and ./service-account.json) to commit.\n');
    return;
  }

  // ---------- WRITE ----------
  const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const saPath = './service-account.json';
  if (existsSync(saPath)) {
    const sa = JSON.parse(readFileSync(saPath, 'utf8'));
    initializeApp({ credential: cert(sa), projectId: 'studio-2129569698-d805d' });
    console.log('Auth: service-account.json');
  } else {
    // Fall back to firebase CLI's Application Default Credentials
    const firebaseAdcDir = join(homedir(), '.config/firebase');
    const adcFiles = existsSync(firebaseAdcDir)
      ? readdirSync(firebaseAdcDir).filter((f) => f.endsWith('application_default_credentials.json'))
      : [];
    if (adcFiles.length && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = join(firebaseAdcDir, adcFiles[0]);
    }
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      console.error(
        'No credentials found. Either place service-account.json at repo root, or run `firebase login --reauth`.',
      );
      process.exit(1);
    }
    initializeApp({ credential: applicationDefault(), projectId: 'studio-2129569698-d805d' });
    console.log(`Auth: ${process.env.GOOGLE_APPLICATION_CREDENTIALS}`);
  }
  const db = getFirestore();

  const nowIso = new Date().toISOString();
  const enteredBy = 'ingest-script';

  // 1. Suppliers
  const supplierIdByFolder = new Map<string, { id: string; name: string }>();
  for (const r of results) {
    if (!r.info.name) {
      console.log(`skip supplier (no name): ${r.folder.split('/').pop()}`);
      continue;
    }
    const ref = db.collection('suppliers').doc();
    await ref.set({
      name: r.info.name,
      contactName: r.info.contactName ?? null,
      phone: r.info.phone ?? null,
      email: r.info.email ?? null,
      paymentTerms: r.info.paymentTerms ?? null,
      active: true,
      createdAt: nowIso,
      createdBy: enteredBy,
    });
    supplierIdByFolder.set(r.folder, { id: ref.id, name: r.info.name });
    console.log(`✓ supplier ${ref.id} ${r.info.name}`);
  }

  // 2. Catalog items (dedupe)
  const catalogIdByKey = new Map<string, { id: string; name: string }>();
  const catalogDocs = Array.from(catalog.entries());
  console.log(`\nWriting ${catalogDocs.length} catalog items...`);
  for (const [key, { name, unit }] of catalogDocs) {
    const ref = db.collection('catalogItems').doc();
    await ref.set({
      name,
      category: 'Sin categoría',
      canonicalUnit: unit,
      active: true,
      createdAt: nowIso,
    });
    catalogIdByKey.set(key, { id: ref.id, name });
  }
  console.log(`✓ ${catalogDocs.length} catalog items written`);

  // 3. Supplier prices — one quoteId per supplier for this batch
  console.log(`\nWriting supplier prices...`);
  let totalWritten = 0;
  for (const r of results) {
    const supplier = supplierIdByFolder.get(r.folder);
    if (!supplier) continue;
    const quoteId = `ingest-${Date.now()}-${supplier.id.slice(0, 6)}`;
    // Firestore batches are capped at 500 ops; chunk if needed
    const CHUNK = 400;
    for (let i = 0; i < r.rows.length; i += CHUNK) {
      const batch = db.batch();
      const slice = r.rows.slice(i, i + CHUNK);
      for (const row of slice) {
        const key = catalogKey(row.insumo, row.unit);
        const cat = catalogIdByKey.get(key);
        if (!cat) continue;
        const ref = db.collection('supplierPrices').doc();
        batch.set(ref, {
          supplierId: supplier.id,
          supplierName: supplier.name,
          catalogItemId: cat.id,
          catalogItemName: cat.name,
          pricePerUnit: row.precio,
          unit: row.unit,
          quoteId,
          notes: row.unitRaw && row.unitRaw.toLowerCase() !== row.unit ? `unit: ${row.unitRaw}` : null,
          enteredAt: nowIso,
          enteredBy,
        });
      }
      await batch.commit();
      totalWritten += slice.length;
    }
    console.log(`  ${supplier.name}: ${r.rows.length} prices`);
  }
  console.log(`\n✓ Done. ${totalWritten} supplier prices written.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
