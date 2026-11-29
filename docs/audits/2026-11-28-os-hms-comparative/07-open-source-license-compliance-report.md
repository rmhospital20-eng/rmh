# 7. Open-source licence compliance report

Not legal advice. Licence identification below comes from each repository's root licence file (first lines read) and, where noted, SPDX headers; texts were not exhaustively reviewed, and per-subdirectory or per-file exceptions were **not** searched for. Confirm with counsel before any code reuse.

## 7.1 Reference repositories

| Repository | Licence (root) | Type | Obligations if code were reused | Policy for RM Hospital |
|---|---|---|---|---|
| ohcnetwork/care | MIT (© 2026 Open Healthcare Network Foundation) | permissive | keep copyright + licence text | Ideas free. Code may be reused with notice, but stack differs (Python/Django) so nothing is portable |
| ohcnetwork/care_fe | MIT (© 2024 Open Healthcare Network) | permissive | as above | React UI could in principle be adapted with notice; **not recommended**: it targets a different API and design system |
| medplum/medplum | Apache-2.0 (+ `NOTICE`; SPDX headers in sampled files) | permissive, patent grant | keep notices, state changes, include NOTICE | Packages such as `@medplum/fhirtypes`/`core` could be **dependencies** for future FHIR mapping (verify each package's licence at adoption). Do not vendor server code |
| Bahmni/bahmni-core | MPL-2.0 | weak, file-level copyleft | modified MPL files stay MPL and source-available; new files may be under another licence | Ideas only. Copying a file imports MPL obligations for that file |
| Bahmni/bahmni-docker | MIT (© 2024 OpenMRS Inc.; trademark notice) | permissive | notice | Not relevant (OpenMRS deployment) |
| openemr/openemr | GPL-3.0 | strong copyleft | distributing a derivative requires GPL-3.0 for the whole work | **No code, SQL, schema text or UI copied.** Concepts only |
| openmrs/openmrs-core | MPL-2.0 with a "Healthcare Disclaimer" section (`LICENSE:368`) | weak copyleft + disclaimer | file-level, as MPL | Concepts only (Luhn is a public algorithm, void-with-reason is a pattern). Do not copy `LuhnIdentifierValidator.java` |
| openmrs/openmrs-esm-patient-management | MPL-2.0 | weak copyleft | file-level | UI/state concepts only. "OpenMRS" is a registered trademark: do not use the name or logo |
| earthians/marley | GPL-3.0 | strong copyleft | as OpenEMR | Concepts only |
| Globussoft-Technologies/medcore | **AGPL-3.0** | strong copyleft + network clause | offering a modified version over a network requires offering its source | **Do not copy or run alongside as a component.** Concepts only |
| Nirmitee-tech/EHRConnect | Apache-2.0 (+ `NOTICE`; last commit message says the text was replaced to match the standard licence) | permissive | notice | Concepts only; different stack |
| pvtltdpratik/clinicdesk | **none** | all rights reserved by default | not permitted without the author's permission | **Nothing reused**; not even snippets |
| zaidswe/hospital-management-system | **none** | all rights reserved by default | as above | **Nothing reused** |
| Owinovative/invinceible_core_hms_v2 | MIT (© 2026 Owinovative) | permissive | notice | Concepts only; contains Kenya-specific payment code |

## 7.2 What "reuse" means in this audit

Every proposal in reports 3, 8 and 9 is a **clean-room reimplementation of an idea** (a constraint, a state machine, a table shape) in SQL or TypeScript written for this schema. No reference source line, query, schema text, test, string table or asset is proposed for copying. This is deliberate: it keeps the project free of copyleft and unlicensed obligations and avoids transplanting code written for other threat models.

Ground rules for contributors (add to `CLAUDE.md` / contribution notes after approval):

1. Do not paste code from GPL, AGPL, MPL or unlicensed repositories, or from the output of tools that reproduce them verbatim.
2. Reading them for ideas is fine; write the implementation from the requirement, not from the file.
3. MIT/Apache-2.0 code may be used only with the notice added to `THIRD_PARTY_NOTICES` and after a short review of its security fit.
4. Never use another project's name, logo, or branded wording (OpenMRS, Bahmni, OpenEMR, CARE, Medplum).
5. Clinical vocabularies and datasets (ICD-10, SNOMED CT, LOINC, drug lists) carry **their own licences**; verify before bundling any.

## 7.3 Dependency licences of RM Hospital itself

From `pnpm licenses list --prod` (this machine, 2026-11-28; the list reflects the current platform's optional binaries):

| Licence | Packages | Note |
|---|---|---|
| MIT | 57 | includes Next, React, Supabase clients, zod |
| Apache-2.0 | 7 | e.g. `@swc/helpers`, `@playwright/test` appears via an optional peer |
| ISC | 5 | |
| BSD-3-Clause | 1 | |
| 0BSD | 1 | `tslib` |
| **Apache-2.0 AND LGPL-3.0-or-later** | 1 | `@img/sharp-win32-x64` (libvips bundled in a native image-processing binary used by Next). On Vercel the Linux variant applies. LGPL terms are satisfied by dynamic use of an unmodified library and by providing notices; **record it in `THIRD_PARTY_NOTICES` and do not statically re-bundle** |
| **CC-BY-4.0** | 1 | `caniuse-lite` (data): requires attribution; normally satisfied by the package's notice |

Vendored: `scripts/review-vendor/react.js`, `react-dom.js` (React 16 builds for the offline review preview, MIT, `LICENSE` present). These are not shipped in either app.

Skills and tooling: `.claude/skills/SOURCES.md` records pinned commits and licences of imported agent skills (MIT and others); none are part of the runtime.

## 7.4 RM Hospital's own licence

No `LICENSE` file exists; `package.json` files are `"private": true`. Under default copyright law the code is all rights reserved by the hospital/author. The owner should state this explicitly (proprietary notice) or choose an open licence deliberately. The brand assets (RM Hospital media package) should be listed as excluded from any open licence.

## 7.5 Required follow-ups (G21, G28)

- [ ] Owner decides proprietary vs open and adds the notice.
- [ ] Generate `THIRD_PARTY_NOTICES` from `pnpm licenses` in CI.
- [ ] CI licence allow-list: permit MIT, Apache-2.0, ISC, BSD-2/3, 0BSD, BlueOak, CC-BY-4.0 (data); flag anything else, including LGPL and any GPL/AGPL, for human review.
- [ ] Before adopting any FHIR package, re-check its licence, `NOTICE` and transitive dependencies.
