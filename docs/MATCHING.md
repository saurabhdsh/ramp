# Matching model

The engine lives in `server/src/services/matching/engine.ts`, with tests in `engine.test.ts`. It is deterministic: the same inputs always give the same ranking, and every number traces back to a rule below.

## 1. Skill normalisation

`SkillIndex` (built from the `Skill` table) resolves any token through:

1. Exact key (`"spring boot"`), then compact key (`"springboot"`, `"reactjs"`)
2. Version stripped (`"Java 17"` → Java, `"Angular 16"` → Angular)
3. Unknown but plausible token → new skill flagged `needsReview` (visible in Skill taxonomy)

Cells are split on `, ; | newline • and &`. A slash splits only when the whole token isn't itself a skill, so `CI/CD` and `PL/SQL` survive. Annotations are read:

| Text | Read as |
|---|---|
| `Kafka (3 yrs)`, `5+ yrs Java` | years → proficiency (8+ → 5, 5+ → 4, 2+ → 3) |
| `Java - Expert`, `React (Advanced)` | proficiency words (expert 5, advanced 4, intermediate 3, basic 1) |
| `L4`, `4/5` | explicit level |

Prose (JD, profile summary) is scanned with word-boundary matching. Ambiguous short aliases such as "go", "r", "spring" and "lambda" are excluded from prose scanning but still work as whole cells.

## 2. Skill credit (per required skill)

| Profile holds | Kind | Credit |
|---|---|---|
| The skill itself | exact | 1.0 × proficiency factor |
| A descendant (needs AWS, has AWS Lambda) | specialization | 0.9 × factor |
| Its parent / grandparent (needs Spring Boot, has Spring / Java) | parent | 0.6 / 0.4 |
| A related skill (needs React, has Angular) | related | relation weight (0.45) |
| Nothing | missing | 0 |

Proficiency factor: if the RGS states a minimum, 1 when met, else −0.2 per level short (floor 0.4). Otherwise L3+ = 1, L2 = 0.85, L1 = 0.7.

## 3. Components and weights (defaults, editable in Matching settings)

| Component | Weight | Score |
|---|---|---|
| Mandatory skills | 45 | mean credit over mandatory skills |
| Desired skills | 10 | mean credit over desired skills |
| Experience | 15 | 1 in range · −0.25 per year short · −0.08 per year over (floor 0.5) |
| Grade | 10 | same 1 · one band 0.6 · two bands 0.25 · else 0 (ladder Y, C1, C2, C3A, C3B, C4, C5, CXO) |
| Location | 10 | same city / any / remote 1 · metro cluster 0.8 · same country 0.55 · cross-border 0.2 |
| Availability | 10 | bench 1 · releases before start 1 · releases late, decays over 2× window · allocated rolling off in window 0.55–0.8 |

`score = 100 × Σ wᵢ·cᵢ / Σ wᵢ`, summed only over components the RGS specifies. An RGS with no grade isn't penalised.

## 4. Eligibility gates

- Inactive, unavailable or on notice → excluded
- Selected for another RGS → excluded. Proposed or interviewing elsewhere → availability × 0.6, a flag, and never Exact.
- Mandatory coverage < 0.5 → excluded
- Allocated with no roll-off inside the window → excluded unless "Include allocated" is on

## 5. Tiers

| Tier | Rule |
|---|---|
| **Exact** | every mandatory skill held directly (credit ≥ 0.85) **and** score ≥ 80 **and** experience score ≥ 0.75 **and** availability ≥ 0.75 **and** not proposed elsewhere |
| **Strong** | score ≥ 68 and mandatory coverage ≥ 0.75 |
| **Partial** | score ≥ 50 |
| **Stretch** | otherwise (hidden unless "Show stretch") |

Ranking within a result: tier → score → mandatory coverage → bench before releasing before allocated.

## 6. Matching criteria and SOPs

Matching settings can add eligibility rules on top of the score. They remove a person before a tier is assigned. The default for every rule is off, which is the behaviour in the sections above.

| Rule | Effect when set |
|---|---|
| Same city | Drop anyone who is not in the RGS city. Remote roles and "any location" still pass. Bengaluru and Bangalore are the same city. |
| Same country | Drop a cross-border move. Another city in the same country still scores as today. |
| Exact grade / within N bands | Drop a grade outside that window. A missing grade is dropped too. |
| Experience in band / tolerance | Drop experience that does not overlap, or that sits further outside the band than the allowed years. |
| Mandatory skill held directly | A broader or related skill does not count toward a mandatory skill. A narrower skill still does. |
| Minimum proficiency | A skill below that E-level is not held. |
| Bench only / bench and releasing | Drop everyone outside that availability. |

An uploaded `.docx`, `.pdf`, or `.txt` SOP is read for these same rules. A later sentence overrides an earlier one. A line that does not map to a rule is kept on the page as "Read, not applied" and does not change a score. When a model is configured it may fill a rule the text parser missed. It cannot replace a rule the text already stated, and it never ranks people.

Saving the criteria, uploading an SOP that contains at least one rule, or removing an SOP re-matches every open RGS. The allocation planner and Ask RAMP use the same rules.

## 7. Tuning guidance

- Accounts strict on location: raise Location to 20–25.
- Bench burn-down drives: raise Availability. Bench people float up even with minor gaps.
- Many partials but no exacts on a skill: check Skill taxonomy for a missing alias or relation before calling it a supply gap.
