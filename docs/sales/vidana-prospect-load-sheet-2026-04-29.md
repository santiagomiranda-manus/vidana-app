# Vidana Prospect Load — Sheet Import (Prioridad Alta) — 2026-04-29

Loaded the **287 Prioridad Alta** rows from Santiago's master prospect sheet
(Google Sheets doc `1NkMdzocJEFATc0edzjmFWs7O7Ep9aDMa`) into the live CRM.

## Numbers

| | Count |
|---|---|
| Sheet rows (Alta total) | 287 |
| Within-sheet duplicates skipped | 62 |
| Created new in CRM | **225** |
| Merged into existing prospect | 0 (none caught by exact-match dedup) |
| Errors | 0 |
| **CRM total active after load** | **265** |

(40 pre-existing + 225 new = 265.)

## Per-row mapping

For each Alta row, the loader populated:

- `companyName` ← sheet's *Empresa* column
- `location.city` / `location.state` ← parsed from *Estado / Región* (best-effort; "CDMX (oficinas)" → city `CDMX`, state `CDMX`)
- `industry` ← *Sector*
- `size` ← bucketed from *Empleados Estimados* (e.g., "1,500+" → `1000+`, "Más de 500" → `200-1000`)
- `contacts[0]` ← *Contacto Sugerido* + *Email Formato* (real emails only; templated "(formato: ...)" placeholders dropped)
- `notes` ← rich block with Tipo, Sector, Grupo/Dueño, Empleados, Comedor confirmed yes/no, Competidor probable, Próximo Paso, and Comentarios — all preserved verbatim from the sheet
- `stage` = `cold`, `source` = `manual`, `addedVia` = `claude_code`, `archived` = `false`

## Known gaps

**Cross-list dedup found 0 matches.** This is because the sheet uses
different naming conventions than the existing 40 prospects:

- Existing CRM: "BMW Group Planta San Luis Potosí"
- Sheet: "BMW Planta San Luis Potosí"
- Existing: "Ford Cuautitlán Stamping & Assembly"
- Sheet: "Ford Cuautitlán" (likely)
- Existing: "Becton Dickinson Cuautitlán Plant"
- Sheet: "Becton Dickinson Cuautitlán" (probably)

So there are real duplicates between the original 40 and the 225 new rows.
**An attempted fuzzy-merge pass produced too many false positives** —
shared boilerplate suffixes like "Operación logística" or
"Distribución (CEDIS)" inflated similarity above the threshold and
flagged Honda vs Kia (and similar) as dupes. Auto-merge was abandoned;
operator-driven triage is the safer path.

**To find and archive duplicates manually:**

1. Open `/prospectos` → Lista tab
2. Use the search bar (it's accent- + role-word-insensitive) — type a brand stem like "BMW" or "Ford" and you'll see all rows containing that string
3. Decide which prospect to keep (usually the older / richer one with more contacts)
4. Open the duplicate's detail sheet → "Archivar" button (top-right)
5. Optionally copy any unique notes from the duplicate before archiving

Estimated cleanup: ~10-15 obvious dupes, ~5-10 minutes of triage.

## Notes preserved on each loaded prospect

Every newly-loaded prospect's notes field has the structured spreadsheet
context, e.g.:

```
Importado de hoja de prospectos (Prioridad alta).
Hoja: Industrial
Tipo: Manufactura automotriz
Sector: Automotriz / OEM
Grupo/Dueño: ...
Empleados: 1,500+
Comedor en sitio: Sí
Competidor probable: Sodexo
Próximo paso (de la hoja): Identificar Director RH planta
Comentarios: ...
```

This means the operator never loses the spreadsheet's intel even though
the CRM doesn't have dedicated columns for "Competidor" or
"Razón Prioridad". When you open any sheet-imported prospect's detail,
the Resumen tab's notes editor shows the full context.

## Pending Prioridad Media

The sheet also has **242 Prioridad Media** rows. NOT loaded — Santiago
chose Option A (Alta only) for this pass. To load them later: re-run
the same loader pattern, filtering for `priority: 'media'` instead of
`'alta'`. Within-batch + cross-CRM dedup will catch the new dupes.

## File reference

Source sheet:
`https://docs.google.com/spreadsheets/d/1NkMdzocJEFATc0edzjmFWs7O7Ep9aDMa/edit?gid=977025240`

Parsed structured JSON (preserved at):
`/tmp/sheet-prospects.json` — 533 rows total, ~470 unique after within-sheet dedup,
schema documented in the parser subagent's output.
