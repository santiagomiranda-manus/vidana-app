# Vidana Prospect Enrichment — 2026-04-29

Second pass on top of the [initial 28-prospect load](./vidana-prospect-load-2026-04-29.md).
Four parallel research agents (each with WebSearch + WebFetch) gathered
decision-maker names, direct contacts, addresses, refined size buckets,
and discovered new prospects. Output applied to live Firestore in one
update pass.

## Numbers

| | Count |
|---|---|
| Existing prospects enriched (contacts merged + summary refreshed) | 28 |
| New prospects added | 11 |
| **CRM total active prospects** | **39** |
| Errors | 0 |
| Duplicates skipped | 0 |

Each enriched prospect got an `Enriquecimiento automático` note activity
in its timeline, so the audit log shows exactly when this batch ran.

## Strongest signal — actionable intel

**VW Puebla — new VP RH announced 2 days ago.** Stephan Meier joined
the executive board on 2026-04-27. Net-new contact, ideal moment to
reach out before he settles into existing supplier relationships.
[Source](https://24horaspuebla.com/2026/04/volkswagen-mexico-integra-a-stephan-meier-al-consejo-ejecutivo-en-puebla/).

**Audi Puebla — full executive reshuffle effective 2026-04-01.**
André Richter (CEO) + Selene Nascimento (first woman on board, VP RH).
Both new to role within the last month. Same fresh-relationship window
as VW. [Source](https://www.lajornadadeoriente.com.mx/puebla/audi-mexico-cambios-alta-direccion-andre-richter-selene-nascimento-2026/).

**Safran Querétaro — biggest aerospace target in Mexico.**
3,300+ employees across 4 sites + 500 new jobs by 2030. Aerospace
hub. Worth a dedicated visit when traveling to Querétaro.
[Source](https://www.safran-group.com/countries/mexico).

**BD Cuautitlán Plant — plant director identified.** Gerardo Díaz.
2,700 direct employees, 24/7 shifts, produces 52% of BD's global
prefilled-syringe capacity. Pair with Carlos Torres / Manuel Álvarez
at BD HQ for a unified pitch.

**Genomma HRBP Industrial Lerma — Grisel Amaro.** Direct decision-maker
for the Lerma plant. Pair with the Santa Fe HQ on a dual-site pitch.

## Tender status

**SECIHTI** — `LA-38-520-038520001-N-1-2026` (note: the load file
listed `-N-2-2026`; the active convocatoria is `-N-1-2026`). Convocatoria
published Feb 2026, contract runs through 31-Dec-2026. **Exact proposal
deadline + meal volume aren't extractable from public webpages — the
PDF is at:**
`https://secihti.mx/wp-content/uploads/2026/02/Convocatoria_LA-38-520-038520001-N-1-2026.pdf`
**Download manually + read the bases técnicas to confirm bid window.**

**Alimentación para el Bienestar (Puebla)** — `IA-08-VSS-008VSS006-N-2-2026`.
Confirmed as *Invitación a 3 Personas* for Utopías + Casas de las 3R
comedores CDMX 2026. Yuriko Heredia is the contact:
`yheredia@alimentacionbienestar.gob.mx` / 55-5229-0700 ext 71136.

## Size flags worth knowing

The research surfaced three prospects that may not fit Vidana's
50+ employee floor:

- **BYRSA** — not findable in any directory. Razón social may be
  different. Notes flagged on the prospect doc; recommend confirming
  before further investment.
- **RODAJ** — confirmed but only ~37 employees. **Below Vidana's
  minimum viable size** for a built-kitchen model. Consider archiving
  unless catering is acceptable.
- **Brenntag Querétaro** — likely sucursal de distribución, not a
  manufacturing plant; ~50-200. Smaller than the assumption.
- **Citizen de México** — ~50-100 employees per the agent's research,
  borderline.
- **Howo México** — Edomex footprint is showroom + servicio en Coacalco,
  not heavy manufacturing. Main assembly is in Veracruz. Size
  confidence reduced.

## New prospects added this pass (11)

### CDMX corporate-tower segment (3)
| Company | Notable |
|---|---|
| **BBVA México (Torre BBVA Bancomer)** | ~4,500 employees in one tower (Reforma corridor); prestige dining angle |
| **América Móvil / Telcel (Plaza Carso)** | Carlos Slim's HQ campus; multi-thousand-employee corporate complex |
| **CEMEX México (Oficina CDMX)** | Mexico City corporate office (HQ is Monterrey); B2B credibility |

### Edomex industrial (3)
| Company | Notable |
|---|---|
| **Bayer de México — Planta Lerma** | 1000+ employees; pharma/agro chemicals; pairs with Genomma narrative |
| **Nestlé México — Complejo Toluca** (Cafés y Culinarios + Chocolates) | Multi-plant Toluca campus; 1000+ employees |
| **Ecolab Planta Lerma** | 200-500 employees; cleaning chemicals manufacturer |

### Federal government (3)
| Entity | Notable |
|---|---|
| **PEMEX — Dir. Corporativa de Administración y Servicios** | Massive federal employer; multiple sites with comedores |
| **CFE — Dir. Corporativa de Administración** | Same scale; many service centers |
| **ISSFAM — Inst. de Seguridad Social Fuerzas Armadas Mexicanas** | Military-family service org; comedores in clinic + admin facilities |

### Bajío auto cluster (2)
| Company | Notable |
|---|---|
| **BMW Group Planta San Luis Potosí** | Director RH confirmed: **Víctor Puente**; 1000+ employees |
| **Mazda de México (Planta Salamanca, Guanajuato)** | Vehicle operation; 1000+ employees |

## Recommended action sequence

1. **TODAY (urgent):** Download the SECIHTI PDF, read bases técnicas,
   confirm proposal-submission deadline. Same with Alimentación p/Bienestar.
2. **This week:** Contact Stephan Meier at VW Puebla (LinkedIn + intro
   email) — fresh-VP timing window won't last.
3. **This week:** Contact Selene Nascimento at Audi Puebla for the
   same reason.
4. **This week:** Cold outreach to BD Cuautitlán via Gerardo Díaz +
   simultaneous BD HQ via Carlos Torres / Manuel Álvarez (unified pitch).
5. **This week:** Genomma Lerma via Grisel Amaro.
6. **Later:** BBVA / Telcel / CEMEX corporate towers (longer sales
   cycles for prestige dining; relationship-driven).

## Coverage gaps still open

- **Specific decision-maker names not found yet** for: Gelita, Dart,
  Citizen, Howo, Brenntag, JAFRA, Saint-Gobain, Lear (only conmutador).
  Worth a targeted LinkedIn pass — public profiles for Mexico-based HR
  Directors / Plant Managers at these companies usually appear.
- **CDMX corporate towers segment is partial** — BBVA / Telcel / CEMEX
  added; still missing FEMSA, Walmart México, Coppel, Liverpool, Banorte,
  Grupo México, Grupo Salinas, Mercado Libre, Microsoft, IBM, Google.
- **Other Edomex industrial corridors** still unsurveyed: Tultitlán,
  Ecatepec, Naucalpan parks.
- **Bajío auto cluster is partial** — BMW SLP + Mazda Salamanca added;
  still missing Toyota, Honda Celaya, Nissan Aguascalientes, GM Silao,
  Mercedes-Benz Aguascalientes, Continental, Mabe Querétaro, Tetra Pak.
- **Active CompraNet sweep** for new comedor/alimentación tenders
  beyond the two already captured.

Tell me which gap to close next and I'll dispatch another research pass.
