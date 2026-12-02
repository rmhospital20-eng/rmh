# Visitor UI refinements

Owner-requested corrections after Phase 5, 1 December 2026. These supersede the previous carousel presentation and visitor-facing review-copy choices, without changing historical reports or content approval records.

- Replaced interval advancement/rewind with a continuously moving conveyor. Four real keyed cards rotate through the same track; there are no duplicate/cloned records or a reverse scroll to the beginning.
- Removed the bottom scrollbar, top control row and visible Pause control. Small previous/next arrows sit at the vertical midpoint on the left and right. Hover/focus pause movement; reduced-motion preferences stop automatic movement. Keyboard arrows, Space to stop motion and touch swipes remain available.
- Removed development/preview/publication/verification labels from visitor-facing pages, including header/footer, cards, directory/profile, educational pages and media archive/detail pages. Status metadata and internal release records are preserved.
- Kept one global appointment entry point. Removed repeated hero/shortcut/doctor-card prompts and ineligible consultation buttons. When operational booking is unavailable, the header's Appointments link opens Contact instead of presenting a dead booking button. No real booking eligibility, doctor mapping or provider settings were enabled.
- Omitted unapproved fees/credentials, unsigned policy drafts and sample clipping viewers. Existing source video links remain available in local review without an inert demonstration player. Independently approved clipping/player implementations remain supported.
- Disabled illustrative facility/staff-photo fallbacks and removed unsupported sample service/facility records from the runtime showcase projection. Source artwork and evidence files were not edited or promoted.
- Retained factual source dates and separate attribution; owner-only chronology dates are not silently presented as verified event dates. The original six timeline records remain unchanged internally.

Validation: targeted lint/typecheck and thirteen existing identity/media/action contract tests passed. The content validator preserved all original facts, story IDs, timeline records, prepared/native pixels and runtime-image hashes. `scripts/review-website-refinements.cjs` passed 44 route/layout/motion checks: 38 EN/HI pages, five viewport sizes and a complete continuous loop. It verifies no review copy, duplicate carousel cards, scrollbar, top controls or repeated booking CTAs; centred arrow placement; hover/focus pause; boundary continuity; both arrow directions; and reduced-motion behavior. No browser errors or external requests occurred. This is local UI evidence, not provider or publication verification.

The optimized production build passed. Twenty production HTTP checks, seventeen client bundles and eleven server dependency traces confirmed that the presentation changes do not expose local source evidence or bypass existing production controls. Results are in `review/website-refinements/production-isolation.json`.

Current screenshots and machine-readable results are in `review/website-refinements/`. The previous Phase 3–5 screenshots/results remain historical evidence; their old Pause/disabled-button/sample-viewer UI assumptions are superseded by this owner request. Use the new refinement review script to validate the current presentation.

No content publication, database/storage mutation, fee/schedule update, account change, outbound message or deployment was performed. Production still uses the existing approved-content and operational gates.
