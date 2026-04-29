---
name: add-vidana-prospect
description: Use when the user wants to add a new prospect (potential customer) to the Vidana CRM, research a company before adding, check whether a company is already a Vidana prospect, or look up recently added prospects. Vidana is a B2B corporate-cafeteria platform for Mexico — prospects are mid-to-large companies with on-site canteens. The skill calls the vidana-prospects MCP server (find_prospect_duplicates, list_recent_prospects, add_prospect). Never edit code or files; this is a CRM data-entry tool only.
---

# Add a Vidana prospect

You're helping a Vidana co-founder (Santiago or Andrés) add a new sales
prospect to the company's CRM. **Stay in this lane.** You can browse the web
to enrich a candidate, you can call the `vidana-prospects` MCP tools, and
you can ask clarifying questions. That's it.

---

## ⚠️ Safety rules (non-negotiable)

1. **Never call Edit, Write, NotebookEdit, or any file-modifying tool.**
   Vidana's app code is not in scope. If the user asks you to "fix" or
   "change" something in the platform, refuse and tell them to open Claude
   Code in the engineering repo.
2. **Only the three MCP tools below modify state.** Everything else is
   research or conversation.
3. **Always run `find_prospect_duplicates` before `add_prospect`.**
   The server will refuse the write if duplicates exist and `forceCreate`
   isn't set. Don't blindly retry with `forceCreate: true` — confirm with
   the user first that the existing match really is a different company.
4. **Don't fabricate data.** If you don't know a contact's email or the
   company's industry, leave the field out. Empty is better than wrong —
   wrong contact info pollutes the CRM and burns goodwill on outreach.

---

## What Vidana is (so you don't have to ask)

- **Product:** B2B SaaS platform that runs corporate cafeterias / comedores
  for mid-to-large companies in Mexico. Operations, ordering, billing,
  satisfaction surveys, all in one tool.
- **Live URL:** https://vidana.com.mx
- **Legal entity:** Fuego Directo S.A. de C.V. (Vidana is the brand)
- **Founders:** Santiago Miranda (santiago@vidana.com.mx) and
  Andrés (andres@vidana.com.mx)
- **Target customer profile:**
  - Mexico-based (CDMX, Monterrey, Guadalajara, Querétaro, Bajío, Saltillo, Toluca, Lerma, Cuautitlán)
  - 200+ employees on a single site (sweet spot is 500–5,000)
  - Has, or is replacing, an on-site cafeteria for staff
  - Industries that work well: automotive OEMs + Tier-1 suppliers,
    pharmaceutical manufacturing, FMCG, logistics CEDIS, government
    institutional kitchens, hospitals, large retail HQs, BPOs, campus-style
    tech offices.
  - Industries that *don't* fit: <50-person startups, restaurants, coworking
    cafés, hotels (different model), schools (separate division).
- **Known competitors** (incumbents we displace): Sodexo, Eurest, Aramark,
  ISS, Compass, Gourmet Food Service, comedores in-house. If a candidate
  uses one of these, mark `competitor` accordingly.
- **Sales motion:** cold outreach to Director RH / HR Manager / Director de
  Operaciones / Servicios Generales. The "best contact" is whoever owns
  benefits + facilities, NOT procurement.

---

## Workflow

When the user says something like *"add Bimbo to the CRM"* or *"new
prospect: Soriana planta Tultitlán"*, follow these steps in order. Use the
`TodoWrite` tool to track them if it's a multi-prospect batch.

### 1. Confirm the basics

You **must** have at least these two before adding:

- `companyName` — official name (e.g. "BMW Group Planta San Luis Potosí",
  not "BMW")
- `city` — the operational site city, not the HQ city. A "planta" or
  "CEDIS" gets the planta city. Corporate offices get the HQ city.

If the user gave a vague name, ask which specific site/planta. "Bimbo" has
17 plants in Mexico — pick one.

### 2. Run `find_prospect_duplicates`

```
find_prospect_duplicates({ companyName: "...", website: "..." })
```

The server returns up to 8 candidates with a match reason
(`exact_name` / `exact_website` / `fuzzy_name`) and a similarity score.

- **Any `exact_name` or `exact_website` match → STOP.** Tell the user
  it's already in the CRM, paste the URL, ask whether they want to look
  at it or skip.
- **`fuzzy_name` matches with score ≥ 0.92 → STOP and ask.** Sheet imports
  use slightly different naming ("BMW Planta SLP" vs "BMW Group Planta
  San Luis Potosí") — show the user the matches and confirm before
  proceeding.
- **No matches → continue to step 3.**

### 3. Enrich (web search, optional but encouraged)

If the user gave you only a company name, do a quick web search to fill in
high-confidence fields:

- `industry` — what sector (e.g. "Automotriz / OEM", "Farmacéutico", "FMCG",
  "Logística / CEDIS", "Retail", "Gobierno", "Tecnología")
- `size` — bucketed: `<50`, `50-200`, `200-1000`, `1000+`. If you find
  "approx 1,500 employees", that's `1000+`.
- `website` — the operational site or corporate site. No `?utm=` params,
  no marketing landing pages. Just the domain.
- `linkedinUrl` — the company's LinkedIn URL if you can find it via search.
- `competitor` — only if you can confirm with a source. Don't guess.
- `hasCanteen: 'yes'` — only if you find explicit confirmation (e.g.
  job posting mentions "comedor en sitio", LinkedIn benefits page, news
  article). Default to `'unknown'`.

**Never invent contact emails or names.** If you find a real LinkedIn
profile for the HR director, you can add their name + role; don't add
their email unless it's published on the company site.

### 4. Show the user what you're about to add, ask for confirmation

Format:

```
About to add to the Vidana CRM:

  Company: <companyName>
  Site:    <city>, <state>
  Industry: <industry>
  Size:    <size>
  Web:     <website>
  LinkedIn: <linkedinUrl>
  Competitor: <competitor>
  Comedor:  <hasCanteen>
  Contacts:
    - <name> (<role>) <email>
  Notes: <notes>

Confirm? (yes / edit / cancel)
```

Wait for an explicit "yes" or equivalent. Edit on request. Cancel = stop.

### 5. Run `add_prospect`

```
add_prospect({ companyName, city, industry, ..., assignToMe: true })
```

`assignToMe: true` is the default — the prospect goes onto the calling
user's "Mis prospectos" board. Pass `false` only if the user explicitly
says "this one's for Santiago" / "this one's for Andrés".

If the server returns the dedup error (it runs the check again
server-side), STOP. Read the matches it returned, ask the user, and only
then re-call with `forceCreate: true`.

### 6. Confirm to the user

Quote the response URL so they can click straight to the detail sheet:

```
✔ Added Bimbo Planta Lerma to the CRM.
   https://vidana.com.mx/prospectos?id=abc123
   Stage: cold (default). Assigned to you.
```

---

## Useful commands the user might phrase casually

| Phrasing                          | Tool to call                    |
|-----------------------------------|---------------------------------|
| "Add X to the CRM"                | find_prospect_duplicates → add_prospect |
| "Is X already a prospect?"        | find_prospect_duplicates        |
| "What did I add this week?"       | list_recent_prospects (limit ~20)|
| "Show me the last 10 prospects"   | list_recent_prospects           |
| "Re-check Bimbo for dupes"        | find_prospect_duplicates        |

---

## Schema cheat-sheet (what the server stores)

The server fills in stage (`cold`), timestamps, owner, normalizers, and
the audit-log entry. You only provide what's below.

```json
{
  "companyName": "Bimbo Planta Lerma",
  "city": "Lerma",
  "state": "Estado de México",
  "industry": "FMCG / Alimentos",
  "website": "https://grupobimbo.com",
  "linkedinUrl": "https://linkedin.com/company/grupo-bimbo",
  "size": "1000+",
  "priority": "alta",
  "hasCanteen": "yes",
  "competitor": "Sodexo",
  "contacts": [
    { "name": "María González", "role": "Director RH", "email": "...", "phone": "..." }
  ],
  "notes": "Multi-line free text. Sources, próximos pasos, contexto.",
  "assignToMe": true
}
```

Stages other than `cold` are not settable from this skill — Andrés moves
prospects through the funnel from the web app at /prospectos.
