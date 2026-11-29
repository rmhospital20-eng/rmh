# Phase 0 / Deliverable 9: Dependency licence and notices report

Not legal advice; the owner and counsel decide. Direction stated by the owner: **private, proprietary RM Hospital software**, subject to confirming copyright ownership (still an open item).

## Inventory (generated, reproducible)

`node scripts/licenses/generate-notices.cjs <out.md> --registry` writes [license/THIRD_PARTY_NOTICES.md](license/THIRD_PARTY_NOTICES.md): licence summary, obligations needing a decision, production packages with homepage, development tooling, platform-specific packages from the lockfile (licence read from the npm registry), and the licence text each installed production package ships (truncated at 6,000 characters each).

| Measure | Value |
|---|---|
| Installed packages on this machine (win32-x64) | 211 (75 production, 136 development) |
| Platform-specific optional packages in the lockfile not installed here | 36, **all licences verified via the registry, 0 unverified** |
| Licences present | MIT 156, Apache-2.0 19, ISC 11, BSD-2-Clause 6, BSD-3-Clause 2, BlueOak-1.0.0 2, 0BSD 1, Python-2.0 1, CC-BY-4.0 1, Apache-2.0 AND LGPL-3.0-or-later 1 |
| GPL / AGPL / SSPL / unlicensed | **none** |
| Production packages with no licence file found on disk | 5 (licence taken from package metadata; listed in the notices file) |
| Policy check (`scripts/licenses/check-licenses.cjs --registry`) | **Passed**: 0 denied, 0 unreviewed, 2 recorded exceptions |

## Obligations to flag (accurate scope)

1. **LGPL-3.0-or-later: `@img/sharp-*` / `@img/sharp-libvips-*`.** Next.js image optimisation depends on `sharp`, which ships prebuilt native binaries. The licence differs by platform and package:
   - `@img/sharp-libvips-<platform>` (all 10 platform variants, e.g. `linux-x64`, `linuxmusl-x64`, `darwin-*`, `win32-*`) is **LGPL-3.0-or-later** (libvips and its bundled libraries).
   - `@img/sharp-<platform>` is **Apache-2.0**, except the three `win32-*` variants which the registry lists as **Apache-2.0 AND LGPL-3.0-or-later** (libvips bundled inside).
   - Which one is installed depends on the OS. On this Windows machine it is `@img/sharp-win32-x64` (combined). A Vercel deployment on Linux x64 would install `@img/sharp-linux-x64` (Apache-2.0) plus `@img/sharp-libvips-linux-x64` (LGPL).
   - Use is as an unmodified, separately loaded native library by a hosted service, which is the ordinary case; obligations are to keep the notice and not to modify or statically re-bundle it. **Because the app is delivered as a hosted service rather than distributed binaries, LGPL obligations are normally light, but this is a legal judgement for counsel.** Recorded as a conditional exception in `scripts/licenses/policy.json`.
2. **CC-BY-4.0: `caniuse-lite` (data).** Requires attribution (the package's own notice). Recorded as allow-with-attribution.
3. **Python-2.0: `argparse` (1 package, dev tooling).** Permissive; no action.
4. **MIT/Apache/BSD/ISC (the rest):** notice retention. Client bundles shipped to browsers contain React/Next code: keep the notices file available (for example publish it at a `/legal/third-party` page or include it in the repository for the owner's records). Not done in Phase 0 (no behaviour change).
5. **Apache-2.0 NOTICE files** must be preserved where a package ships one; Section D of the notices file reproduces them where found.

## Reference-repository licences (unchanged from the original audit)

GPL-3.0 (OpenEMR, Marley), AGPL-3.0 (MedCore), MPL-2.0 (Bahmni core, OpenMRS core, OpenMRS ESM), no licence (ClinicDesk, zaidswe) are **concept-only**; MIT/Apache-2.0 references (CARE, Medplum, EHRConnect, Owinovative, bahmni-docker) are also treated as concept-only unless a later, approved, security-reviewed adoption says otherwise. No reference code, SQL, tests, designs, assets or documentation text was copied in Phase 0; the new tests and scripts were written from the audit requirements.

## What remains for the owner

- Confirm copyright ownership and add a proprietary notice or `LICENSE` ("All rights reserved", brand assets reserved); Phase 0 added none (needs the owner's wording).
- Decide where the notices file is published (repository root `THIRD_PARTY_NOTICES.md`, a website page, or both). Phase 0 stored it under the audit folder only.
- Regenerate the notices on a Linux build (CI) so the installed-platform section matches production.
- Counsel review of the LGPL point above.
