# How the Requirements (RGS) section works

A plain-English guide for people using RAMP every day.

---

## What this section is for

**Requirements (RGS)** is where you see every open staffing demand and **who can actually be staffed** against it.

Think of it as:

> “What seats do we need to fill, and how many people in the talent pool are a real fit for each seat under today’s matching rules?”

It is **not** a count of how many people are in the talent pool. Pool size lives on **Command center** and **Talent pool**.

---

## Where to find it

1. Open RAMP.
2. In the left sidebar, under **Fulfilment**, click **Requirements (RGS)**.

You will use two screens:

| Screen | What it is |
| --- | --- |
| **List** | All open RGS rows, with fit counts |
| **Detail** (click a row) | Full match workbench for one RGS |

The **quarter** switcher at the top of the app controls which quarter’s RGS and talent pool you are looking at.

---

## What an “RGS” means here

An **RGS** is one open demand from the Open RGS sheet — one role a customer needs filled.

Typical things you see on each RGS:

- **RGS ID** — the business ID from the sheet  
- **Role / title** — what they need  
- **Account** — which customer  
- **Location** — where the person should sit (sometimes more than one city)  
- **Experience and grade** — seniority band  
- **Need-by date** — when they need someone  
- **Priority** — P1 / P2 / P3  
- **Requirement Status** — sheet status such as Open, In Progress, Proposed  
- **Skills** — what the person must know (and what is nice to have)  
- **Staffable fits** — how many people pass the matching rules for this RGS  

---

## The list page (big picture)

At the top of the page you can:

- **Search** by RGS ID, account, or skill names  
- Filter by **Requirement Status** (default: all active open demand)  
- Filter by **Priority**  
- Filter by **Coverage** (has exact fit / no exact / no fit at all)  
- Jump to **Import RGS sheet** to load a new Open RGS file  

### What each column means

1. **RGS** — requirement ID  
2. **Account** — customer / account  
3. **Priority** — P1 / P2 / P3  
4. **Role** — functional role / title  
5. **Primary Skills** — skill name from Column C (e.g. `Core Java E2` → **Core Java**)  
6. **Secondary Skills** — from Secondary Competency  
7. **Extracted Proficiency** — band from the cell (e.g. `Core Java E2` → **E2**)  
8. **Location** — place(s)  
9. **Experience** — years range  
10. **Grade** — grade band  
11. **Need by** — required start date  
12. **Exact / Strong / Partial** — staffable fit counts  
13. **Best** — best score among stored matches  
14. **Pipeline** — people already in fulfilment for this RGS  
15. **Requirement Status** — status from the sheet  

Scroll sideways on the table to see every column. Use **Extract matches** to download a quarter matching sheet with the same filters as Command center.

Click any row to open the detail page.

---

## The most important idea: staffable fits ≠ pool size

**Staffable fits** means:

> People who pass this RGS’s skill, location, availability, and policy rules well enough to be Exact, Strong, or Partial.

So if the talent pool has ~15,000 people and an RGS shows **0 staffable fits**, that usually means:

- The pool is **not** empty  
- Nobody cleared **this** RGS’s must-have skills (and other gates) under **current** matching rules  

### When you see “No staffable fit”

On the list, that label appears in **red**, with text like:

> Unfit under current matching rules — not because the pool is empty. Open this RGS to see why.

Open the RGS. On the detail page, use **Why people were excluded** to see the top reasons (for example, missing mandatory skills).

---

## Exact, Strong, and Partial (in simple words)

These are the three “staffable” tiers you care about on the list:

| Tier | Plain meaning |
| --- | --- |
| **Exact** | Strong, complete fit — mandatory skills covered well, overall score high, experience and availability OK |
| **Strong** | Very usable fit — most mandatory skills covered; small gaps may remain |
| **Partial** | Possible fit, but incomplete — worth a look, not ideal |

There is also **Stretch** on the detail page (weaker fits). It stays hidden unless you turn **Show stretch** on.

---

## Multi-location chips

Some RGS rows ask for more than one place (for example Hyderabad and Pune, or several UK cities).

When that happens:

- The list and detail pages show **location chips** (one chip per place)  
- Matching treats those places as **OR**: a person in **any** of the listed cities can count as a location fit  

If there is only one city, you just see normal text (no chips).

---

## The detail page (one RGS workbench)

Open an RGS to see the full story.

### Header

Shows RGS ID, account, role title, priority, status, need-by date, location, experience, and grade.

Useful actions:

- **Rematch** — refresh the stored fit numbers used on the list and dashboard  
- **Export shortlist** — download the ranked people to Excel  
- **AI rationale** — short written explanation of top people (only if AI is configured)  

### Big numbers at the top

- **Staffable fits** — Exact + Strong + Partial  
- Hint text reminds you: eligible people / pool size are larger; **fits ≠ pool size**  
- Exact and Strong counts  

### Matching criteria line

Shows the live policy for this page (for example same city, grade bands, minimum proficiency, bench-only).  
You can open **Matching settings** to change the global rules.

### Ranked people

Filter by tier (All / Exact / Strong / Partial / Stretch).

Useful toggles:

- **Include allocated** — also consider people already allocated (if your process allows)  
- **Show stretch** — show weaker-than-Partial people  
- **Tune** — temporary “what if” weight changes for **this** page only (does not change company policy)  

For each person you can:

- See score, tier, matched skills, gaps, and availability  
- **Shortlist** or **Propose** them into the pipeline  
- Expand the row to see **why this score** (skill evidence, experience, location, availability, and gaps)  

### Why people were excluded

If there are **no** staffable fits, RAMP lists the main exclusion reasons with counts, for example:

- Missing mandatory: Articulation, Unified Functional Testing, …  
- Not in the required city / country  
- Experience outside the band  
- Grade does not match the rule  
- Allocated with no roll-off date  
- Already selected on another RGS  

This is the best place to understand a red **No staffable fit** on the list.

### Skills on the RGS

You will often see:

| Card | Usually comes from the sheet column |
| --- | --- |
| **Primary skill** | Primary Competency Proficiency Details |
| **Mandatory skills** | Microskill Proficiency Dtls |
| **Desired skills** | Secondary competency / nice-to-have columns |

Important:

- Primary and mandatory often show the **same** pipe-separated string from the sheet  
- That string is usually **several skills**, not one skill  
- Example:  
  `Articulation L3 || Unified Functional Testing - UFT E2 || Life Sciences - Clinical Data Validation E2`  
  means the person needs **all three** areas (Articulation, UFT, Life Sciences / Clinical Data Validation), not just one of them  

If you have edit rights, you can edit mandatory/desired skills and **Save & re-match** that RGS.

### Intelligence panels (when present)

Some RGS rows also show interpreted “intelligence” from the sheet, such as:

- A short executive reading of the demand  
- Functional role vs recorded title  
- Lifecycle / fulfilment-style states  
- Data quality notes  

This helps you **understand** the demand. It does **not** replace the matching engine.

### Pipeline card

Shows people already moving on this RGS (shortlisted, proposed, interview, selected, and so on).  
You can change stage when you have permission.

### Details card

Account, project, unit, location, work mode, experience, grade, need-by, and which import file the row came from.  
Writers can change status or priority (that can trigger a rematch).

---

## How RGS data gets into RAMP

1. Go to **Data & control → Imports**.  
2. Choose the quarter.  
3. Upload the **Open RGS** sheet (prefer the Open RGS tab, not a full closed Basefile dump).  
4. Confirm column mapping (RGS ID is required; skill columns matter a lot).  
5. Commit the import.

What happens next:

- Rows are created or updated by **RGS ID** for that quarter  
- Skills are read from the sheet (including bands like **E2** / **L3** where present)  
- Multiple locations on one RGS can be kept and shown as chips  
- RAMP may build requirement intelligence  
- Active RGS are **automatically rematched** against the talent pool  

You usually **do not** need to reset data just to refresh Open RGS. Re-import updates existing rows.

Talent pool is a **separate** import. Matching needs both: Open RGS + talent pool.

---

## Matching settings: before or after import?

**Either works.**

- Import uses whatever matching rules are saved **at rematch time**  
- If you change **Matching settings** later and save, RAMP rematches active RGS again  
- You do **not** need to re-import only because settings changed  

Best habit:

1. Set your matching policy first (if you know it), **then** import  
2. Or import first, then tune settings and save — rematch will refresh the fits  

Re-import Open RGS when the **sheet itself** changed (new skills, locations, statuses), not when you only changed policy.

---

## Skills, proficiency, and location (simple rules of thumb)

### Mandatory vs desired

- **Mandatory** = must cover well enough, or the person is excluded / drops out of Exact–Partial  
- **Desired** = bonus; helpful but not the main gate  

### Proficiency bands (E2, L3, and similar)

The sheet often writes skill level next to the skill name:

- **E2 / E3** style bands from competency columns  
- **L3** style levels on some skills  

Matching settings can also set a **minimum proficiency floor** (for example E2+).  
Below that floor, the skill may not count.

### Location

- One city → person should match that city (depending on same-city / same-country settings)  
- Several cities → person in **any** of them can satisfy location  
- “Any location” / remote-style roles stay more open  

Offshore staffing generally follows the **RMG branch city**, not the customer’s overseas city alone.

---

## What you should expect

- Fits answer: “Who can we staff for **this** RGS under **today’s** rules?”  
- Zero fits usually means a hard skill or policy gap — open the RGS and read exclusions  
- Changing skills, import, or Matching settings changes who fits  
- List fit numbers come from the last rematch; the detail page can show a live shortlist  
- Pipeline actions move people through stages; they do not automatically mark the RGS filled  

## What you should not expect

- Staffable fits ≈ total people in the talent pool  
- “No staffable fit” = empty pool  
- Exact fit = “has any one of the skills”  
- AI rationale always available, or AI choosing who ranks first (the engine ranks; AI only explains)  
- Temporary **Tune** sliders on one RGS changing company-wide policy or list totals  

---

## A quick “how I use this every day” flow

1. Import **Talent pool** (if not already loaded).  
2. Import **Open RGS**.  
3. Open **Requirements (RGS)**.  
4. Scan for P1s and rows with Exact fits.  
5. Open an RGS with fits → shortlist / propose people.  
6. Open an RGS with **No staffable fit** → read **Why people were excluded** → decide if skills, location, or matching policy need a change.  
7. If policy changes, save **Matching settings** (rematch runs).  
8. If the sheet changes, re-import Open RGS.

---

## One sentence to remember

**Requirements shows open demand and who is staffable for each RGS under current matching rules — not how big the bench is.**
