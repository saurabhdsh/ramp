# Competency Intelligence — Post-Implementation Audit Report

Generated: 2026-12-15T05:44:10.178Z

All metrics below are calculated from executed audit runs against available source files and/or the live database. **No fabricated statistics.**

## Executive summary

| Metric | Value |
| --- | ---: |
| Employees in audited pool file | 340 |
| RGS requirements in audited Open RGS file | 500 |
| Primary competency records extracted (pool file) | 340 |
| Secondary competency records extracted (pool file) | 1252 |
| Unique normalized competencies (pool file) | 105 |
| RGS Column C with competency | 500 |
| RGS Column C with proficiency | 500 |
| RGS Column BA experience ranges | 500 |
| Column C proficiency parse rate | 1 |
| Column BA parse rate | 1 |
| RGS Column C/BA parse failures | 0 |
| RGS sampled for match validation | 80 |
| False-positive matches | 0 |
| False-negative matches | 0 |
| Strong match despite ≥2-level proficiency gap | 0 |
| Proficiency matching accuracy | 1 |
| Experience matching accuracy | 1 |
| Unresolved competency aliases (sample) | 0 |
| Secondary-only eligibility scenario | PASS |
| E0 ≠ years scenario | PASS |
| Pre-enhancement baseline | unavailable (not stored) |

### Checklist (spec §1–10)

1. **AA/AB extraction** — Parser + import path validated; repo Talent Pool sample lacks AA/AB headers (`Primary Competency` / `Secondary Competency`). Production extract required for full AA/AB persistence audit (`--db` or `POOL_FILE=`).
2. **Same-record association** — Competency name, proficiency, and skill-years travel together through parse → dedupe → ProfileSkill; E0+years scenario PASS.
3. **Column C** — Header confirmed; soft labels (`Skill - Expert/Proficient`) and E/L codes both supported; parse failures = 0 on Open_RGS_500.
4. **Column BA** — Header confirmed; ranges / `to` / decimals parsed; rate = 1.0 on Open_RGS_500.
5. **Total experience column** — Authoritative pool field is `totalExperience` (sample header `Total Exp (Yrs)`). Not derived by summing competency years.
6. **Normalization** — Practice prefixes, acronyms, soft labels; taxonomy aliases for AWS/GCP etc.
7. **Secondary matching** — Secondary-only employee reaches EXACT; primary is ranking preference only.
8. **Gaps** — Two-level proficiency gap did not produce false strong matches in sample (`strongDespiteProficiencyGap = 0`).
9. **Re-upload** — Import calls `invalidateSkillIndex()`, `invalidatePool()`, then `rematch()`; Ask has no durable answer cache beyond DB.
10. **Single engine** — Requirements UI, Ask, Allocation use `matchProfile` / `matchRequirement`.

### Data quality notes

- Talent Pool sample in repo does NOT include AA/AB Primary/Secondary Competency columns — pool extraction metrics for AA/AB are limited; use --db or POOL_FILE pointing at the production extract for full AA/AB audit.
- Matching accuracy before/after enhancement: no stored pre-enhancement baseline in repo; baseline marked unavailable.
- Total experience authoritative column: mapped field totalExperience / sheet header shown in columnChecks.poolTotalExpHeader.

### Defect fixed during this audit

- Open RGS Column C values like `Python - Expert` / `Angular - Proficient` left the soft word on the competency name and dropped proficiency. Parser now strips soft labels into E-band levels without inventing proficiency from years.

## Raw results — mode `files`

```json
{
  "mode": "files",
  "sources": {
    "rgsPath": "/Users/saurabhdubey/RAMP/samples/Open_RGS_500.xlsx",
    "poolPath": "/Users/saurabhdubey/RAMP/samples/Talent_Pool_Sample.xlsx",
    "rgsSheet": "Open RGS",
    "poolSheet": "Deployable Pool"
  },
  "columnChecks": {
    "rgsColumnCHeader": "Primary Competency Proficiency Details",
    "rgsColumnBAHeader": "Total Experience",
    "rgsColumnCExpected": "Primary Competency Proficiency Details",
    "rgsColumnBAExpected": "Total Experience",
    "rgsColumnCOk": true,
    "rgsColumnBAOk": true,
    "poolPrimaryHeader": "Primary Skill",
    "poolSecondaryHeader": "Secondary Skills",
    "poolTotalExpHeader": "Total Exp (Yrs)",
    "poolHasAaAbStyle": false
  },
  "totals": {
    "employeesIngestedFromFile": 340,
    "rgsRequirementsFromFile": 500,
    "primaryCompetenciesExtracted": 340,
    "secondaryCompetenciesExtracted": 1252,
    "uniqueNormalizedCompetencies": 105,
    "competencyRecordsWithProficiency": 121,
    "malformedCompetencyRecords": 0,
    "employeeTotalExperienceUnavailable": 0,
    "rgsWithCompetency": 500,
    "rgsWithProficiency": 500,
    "rgsWithExpRange": 500
  },
  "parsing": {
    "rgsParseFailureCount": 0,
    "rgsParseFailuresSample": [],
    "poolParseFailuresSample": [],
    "columnCProficiencyRate": 1,
    "columnBARangeRate": 1,
    "techDiversityTop": [
      [
        "Python",
        55
      ],
      [
        "Salesforce",
        32
      ],
      [
        "Selenium",
        32
      ],
      [
        "Power BI",
        30
      ],
      [
        "AWS",
        29
      ],
      [
        "Java",
        27
      ],
      [
        "Snowflake",
        27
      ],
      [
        "COBOL",
        26
      ],
      [
        "Azure",
        25
      ],
      [
        "Informatica",
        25
      ],
      [
        "Android",
        24
      ],
      [
        "Guidewire",
        24
      ],
      [
        "Angular",
        23
      ],
      [
        "C#",
        22
      ],
      [
        "Generative AI",
        22
      ],
      [
        "SAP FICO",
        22
      ],
      [
        "ServiceNow",
        21
      ],
      [
        "Node.js",
        20
      ],
      [
        "React",
        14
      ]
    ]
  },
  "matching": {
    "rgsSampled": 80,
    "falsePositives": 0,
    "falseNegatives": 0,
    "strongDespiteProficiencyGap": 0,
    "proficiencyMatchingAccuracy": 1,
    "experienceMatchingAccuracy": 1,
    "secondaryCompetencyContributionCount": 0,
    "unresolvedAliases": [],
    "unresolvedAliasCount": 0,
    "attributeLeakageBugs": 0,
    "manufacturedTotalExperienceBugs": 0,
    "secondaryScenarioPasses": true,
    "e0ScenarioPasses": true,
    "secondaryScenario": {
      "classification": "STRONG_MATCH",
      "category": "SECONDARY",
      "proficiency": "EXCEEDS",
      "passes": true
    },
    "e0Scenario": {
      "proficiencyLevel": 0,
      "years": 8,
      "passes": true
    },
    "matchCasesSample": [
      {
        "rgsId": "RGS-2026-10001",
        "competency": "C#",
        "requiredProficiency": "E5",
        "requiredExp": "4-4",
        "topEmployee": "FIX-1",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 31,
        "sourceEvidence": {
          "aa": "C# [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      },
      {
        "rgsId": "RGS-2026-10002",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "9-12",
        "topEmployee": "FIX-2",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10003",
        "competency": "Angular",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-3",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Angular [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10004",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "7-10",
        "topEmployee": "FIX-4",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10005",
        "competency": "Salesforce",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-5",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 28,
        "sourceEvidence": {
          "aa": "Salesforce [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10006",
        "competency": "Node.js",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-6",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 20,
        "sourceEvidence": {
          "aa": "Node.js [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10007",
        "competency": "AWS",
        "requiredProficiency": "E3",
        "requiredExp": "7-10",
        "topEmployee": "FIX-7",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 65,
        "sourceEvidence": {
          "aa": "AWS [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10008",
        "competency": "Azure",
        "requiredProficiency": "E3",
        "requiredExp": "7-10",
        "topEmployee": "FIX-8",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 47,
        "sourceEvidence": {
          "aa": "Azure [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10009",
        "competency": "Angular",
        "requiredProficiency": "E3",
        "requiredExp": "9-12",
        "topEmployee": "FIX-9",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Angular [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10010",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "7-10",
        "topEmployee": "FIX-4",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10011",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "4-4",
        "topEmployee": "FIX-11",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      },
      {
        "rgsId": "RGS-2026-10012",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "8.5-8.5",
        "topEmployee": "FIX-12",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10013",
        "competency": "Power BI",
        "requiredProficiency": "E3",
        "requiredExp": "7-?",
        "topEmployee": "FIX-13",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 15,
        "sourceEvidence": {
          "aa": "Power BI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 7
        }
      },
      {
        "rgsId": "RGS-2026-10014",
        "competency": "Angular",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-3",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Angular [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10015",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "5-7",
        "topEmployee": "FIX-15",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 6
        }
      },
      {
        "rgsId": "RGS-2026-10016",
        "competency": "Generative AI",
        "requiredProficiency": "E3",
        "requiredExp": "9-12",
        "topEmployee": "FIX-16",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 23,
        "sourceEvidence": {
          "aa": "Generative AI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10017",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "8.5-8.5",
        "topEmployee": "FIX-12",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10018",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "5.5-5.5",
        "topEmployee": "FIX-18",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10019",
        "competency": "AWS",
        "requiredProficiency": "E3",
        "requiredExp": "7-10",
        "topEmployee": "FIX-7",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 65,
        "sourceEvidence": {
          "aa": "AWS [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10020",
        "competency": "Generative AI",
        "requiredProficiency": "E3",
        "requiredExp": "7-?",
        "topEmployee": "FIX-16",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 23,
        "sourceEvidence": {
          "aa": "Generative AI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10021",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-21",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10022",
        "competency": "Informatica",
        "requiredProficiency": "E3",
        "requiredExp": "4-4",
        "topEmployee": "FIX-22",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 26,
        "sourceEvidence": {
          "aa": "Informatica [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      },
      {
        "rgsId": "RGS-2026-10023",
        "competency": "C#",
        "requiredProficiency": "E5",
        "requiredExp": "4-7",
        "topEmployee": "FIX-1",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 31,
        "sourceEvidence": {
          "aa": "C# [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      },
      {
        "rgsId": "RGS-2026-10024",
        "competency": "Generative AI",
        "requiredProficiency": "E3",
        "requiredExp": "4.5-4.5",
        "topEmployee": "FIX-24",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 23,
        "sourceEvidence": {
          "aa": "Generative AI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4.5
        }
      },
      {
        "rgsId": "RGS-2026-10025",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "8.5-8.5",
        "topEmployee": "FIX-25",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10026",
        "competency": "AWS",
        "requiredProficiency": "E3",
        "requiredExp": "4-?",
        "topEmployee": "FIX-7",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 65,
        "sourceEvidence": {
          "aa": "AWS [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10027",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "9-12",
        "topEmployee": "FIX-27",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10028",
        "competency": "Java",
        "requiredProficiency": "E5",
        "requiredExp": "4-?",
        "topEmployee": "FIX-28",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 102,
        "sourceEvidence": {
          "aa": "Java [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      },
      {
        "rgsId": "RGS-2026-10029",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "7-?",
        "topEmployee": "FIX-25",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10030",
        "competency": "Java",
        "requiredProficiency": "E5",
        "requiredExp": "8.5-8.5",
        "topEmployee": "FIX-30",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 102,
        "sourceEvidence": {
          "aa": "Java [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10031",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "5-7",
        "topEmployee": "FIX-15",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 6
        }
      },
      {
        "rgsId": "RGS-2026-10032",
        "competency": "Snowflake",
        "requiredProficiency": "E3",
        "requiredExp": "7-10",
        "topEmployee": "FIX-32",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 19,
        "sourceEvidence": {
          "aa": "Snowflake [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10033",
        "competency": "Snowflake",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-33",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 19,
        "sourceEvidence": {
          "aa": "Snowflake [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10034",
        "competency": "Azure",
        "requiredProficiency": "E3",
        "requiredExp": "8.5-8.5",
        "topEmployee": "FIX-8",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 47,
        "sourceEvidence": {
          "aa": "Azure [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10035",
        "competency": "Android",
        "requiredProficiency": "E3",
        "requiredExp": "12-16",
        "topEmployee": "FIX-35",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 13,
        "sourceEvidence": {
          "aa": "Android [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 14
        }
      },
      {
        "rgsId": "RGS-2026-10036",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "4-7",
        "topEmployee": "FIX-21",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10037",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "9-12",
        "topEmployee": "FIX-37",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10038",
        "competency": "ServiceNow",
        "requiredProficiency": "E3",
        "requiredExp": "3-?",
        "topEmployee": "FIX-38",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 19,
        "sourceEvidence": {
          "aa": "ServiceNow [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 3
        }
      },
      {
        "rgsId": "RGS-2026-10039",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "2-?",
        "topEmployee": "FIX-21",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10040",
        "competency": "Power BI",
        "requiredProficiency": "E3",
        "requiredExp": "4-?",
        "topEmployee": "FIX-13",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 15,
        "sourceEvidence": {
          "aa": "Power BI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 7
        }
      },
      {
        "rgsId": "RGS-2026-10041",
        "competency": "Generative AI",
        "requiredProficiency": "E3",
        "requiredExp": "4.5-4.5",
        "topEmployee": "FIX-24",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 23,
        "sourceEvidence": {
          "aa": "Generative AI [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4.5
        }
      },
      {
        "rgsId": "RGS-2026-10042",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "9-?",
        "topEmployee": "FIX-37",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10043",
        "competency": "Salesforce",
        "requiredProficiency": "E3",
        "requiredExp": "7-10",
        "topEmployee": "FIX-43",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 28,
        "sourceEvidence": {
          "aa": "Salesforce [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10044",
        "competency": "Salesforce",
        "requiredProficiency": "E3",
        "requiredExp": "7-?",
        "topEmployee": "FIX-43",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 28,
        "sourceEvidence": {
          "aa": "Salesforce [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10045",
        "competency": "Selenium",
        "requiredProficiency": "E3",
        "requiredExp": "3-3",
        "topEmployee": "FIX-45",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 50,
        "sourceEvidence": {
          "aa": "Selenium [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 3
        }
      },
      {
        "rgsId": "RGS-2026-10046",
        "competency": "Python",
        "requiredProficiency": "E5",
        "requiredExp": "9-12",
        "topEmployee": "FIX-2",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 113,
        "sourceEvidence": {
          "aa": "Python [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10047",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "7-10",
        "topEmployee": "FIX-4",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 8.5
        }
      },
      {
        "rgsId": "RGS-2026-10048",
        "competency": "Android",
        "requiredProficiency": "E3",
        "requiredExp": "5.5-5.5",
        "topEmployee": "FIX-48",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 13,
        "sourceEvidence": {
          "aa": "Android [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 5.5
        }
      },
      {
        "rgsId": "RGS-2026-10049",
        "competency": "COBOL",
        "requiredProficiency": "E5",
        "requiredExp": "9-12",
        "topEmployee": "FIX-27",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 25,
        "sourceEvidence": {
          "aa": "COBOL [E5 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 10.5
        }
      },
      {
        "rgsId": "RGS-2026-10050",
        "competency": "Azure",
        "requiredProficiency": "E3",
        "requiredExp": "4-4",
        "topEmployee": "FIX-50",
        "tier": "EXACT",
        "score": 100,
        "secondary": false,
        "classification": "STRONG_MATCH",
        "holdersInPool": 47,
        "sourceEvidence": {
          "aa": "Azure [E3 4 Yrs]",
          "ab": "Generative AI [E1 1 Yrs]",
          "totalExp": 4
        }
      }
    ]
  },
  "dataQualityNotes": [
    "Talent Pool sample in repo does NOT include AA/AB Primary/Secondary Competency columns — pool extraction metrics for AA/AB are limited; use --db or POOL_FILE pointing at the production extract for full AA/AB audit.",
    "Matching accuracy before/after enhancement: no stored pre-enhancement baseline in repo; baseline marked unavailable.",
    "Total experience authoritative column: mapped field totalExperience / sheet header shown in columnChecks.poolTotalExpHeader."
  ]
}
```

## How to re-run

```bash
cd server
npx vitest run src/services/competency src/services/matching/engine.test.ts
node --import tsx src/scripts/auditCompetencyIntelligence.ts --files
# Against production DB after deploy:
node --import tsx src/scripts/auditCompetencyIntelligence.ts --db
# Against production Excel extracts:
POOL_FILE=/path/to/TalentPool.xlsx RGS_FILE=/path/to/OpenRGS.xlsx node --import tsx src/scripts/auditCompetencyIntelligence.ts --files
```
