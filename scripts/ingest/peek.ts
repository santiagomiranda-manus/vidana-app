import * as XLSX from 'xlsx';
const wb = XLSX.readFile(process.argv[2]);
for (const s of wb.SheetNames) {
  console.log(`\n=== SHEET: ${s} ===`);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, defval: '' }) as any[][];
  rows.slice(0, 30).forEach((r, i) => console.log(i, JSON.stringify(r)));
}
