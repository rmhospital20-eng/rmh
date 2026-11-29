# Phase 0 / Deliverable 8: CI security and quality configuration report

Nothing here was pushed or enabled; the files exist in the working tree for review. **No workflow has been run on GitHub**, so every workflow is `Not Run` (syntax checked locally by Prettier; the existing `ci.yml` is unchanged).

| Control | File | Status | Notes |
|---|---|---|---|
| Real-database tests in CI | `.github/workflows/db-tests.yml` | Prepared, **Not Run on GitHub**. Same commands passed locally | Starts the disposable local Supabase stack on the runner, builds the portal, runs `pnpm test:db` (blocking) and `pnpm test:db:defects` (non-blocking `continue-on-error`, so reproductions stay visible but do not fail the PR). Fake credentials only; no repository secrets; `permissions: contents: read`. Not added to the required `ci-ok` gate until it has run green repeatedly |
| Secret scanning | `.github/workflows/security.yml` job `secret-scan` | Prepared, Not Run | gitleaks v8.30.1 downloaded on the runner and verified against the sha256 from the release's checksums file (`551f6fc8...`); scans full history with redaction. **Not run locally** (E-6) |
| Production dependency vulnerabilities | `security.yml` job `dependencies` | Prepared; the same command **Passed locally** (no known vulnerabilities) | `pnpm audit --prod --audit-level=high` blocking; full `pnpm audit` informational |
| Licence compliance | `scripts/licenses/*`, `security.yml` | **Passed locally** (211 installed + 36 platform variants checked, 0 unverified, 0 violations, 2 recorded exceptions) | allow-list in `policy.json`; exceptions need a written reason |
| Migration append-only validation | existing `scripts/check-migrations-append-only.sh`, `ci.yml` `db` job | Existing, unchanged | verified by reading; not re-run |
| Dependency update monitoring | `.github/dependabot.yml` | Prepared | weekly npm + github-actions, grouped minor/patch, PRs only. Version updates are available on all plans (per GitHub docs read this session) |
| SAST: CodeQL | `security.yml` job `codeql` | Prepared, **gated off** | runs only if repository variable `ENABLE_CODEQL=true`. Free for public repositories; on private repositories it needs GitHub Code Security (paid). Repository visibility and plan are **Unverified** |
| Dependency review on PRs | `security.yml` job `dependency-review` | Prepared, **gated off** | `ENABLE_DEPENDENCY_REVIEW=true`; same plan caveat for private repositories |
| Secret scanning and push protection (GitHub native) | n/a (settings) | Unverified | public: available; private: needs GitHub Secret Protection (paid). Owner decision |
| Least-privilege permissions | all new workflows | Implemented | top-level `contents: read`; `security-events: write` only inside the CodeQL job; `persist-credentials: false` on checkouts |
| Action pinning | all new workflows | Implemented | third-party actions pinned to full commit SHAs with the tag in a comment: checkout v4.4.0, setup-node v4.4.0, pnpm/action-setup v4.4.0, upload-artifact v4.6.2, supabase/setup-cli v3.2.0, codeql-action v4.39.5, dependency-review v4.9.0 |
| Existing workflows' action pins | `ci.yml`, `post-deploy-smoke.yml`, `promote.yml`, composite `setup` | **Not changed** (Phase 0 must not alter behaviour of the required gate) | they use movable tags (`@v4`). Recommendation: pin in a small separate PR |
| Production credentials in PRs/logs/artifacts | n/a | Verified by construction and by test | CI uses no secrets; the API suite's log artifact is redacted and the test asserts none of the test secrets appear in the server log |
| Staging scheduler | `.github/workflows/maintenance-staging.yml.disabled` | Prepared, **inactive** (suffix prevents loading) | see `SCHEDULER-DESIGN.md` |

## Cost and plan check (from official docs read this session)

- Free everywhere: Dependabot alerts and version updates, dependency graph, security policy, rulesets.
- Free on public repositories only: code scanning (CodeQL), secret scanning, push protection, dependency review. Private repositories need GitHub Code Security / Secret Protection (paid, on Team or Enterprise plans).
- No paid feature was enabled or purchased. Both CodeQL and dependency review stay off until the owner confirms visibility, plan and cost.

## Known gaps

The database workflow has not yet run on GitHub (image pull time and runner `psql` availability are assumptions; a fallback install step is included). `supabase start` in CI uses default image tags rather than the hosted project's versions. gitleaks has no repository-specific config yet; if the scan flags the synthetic `qa.example.test` fixtures or documentation examples, add a narrowly scoped allow-list rather than disabling the job.
