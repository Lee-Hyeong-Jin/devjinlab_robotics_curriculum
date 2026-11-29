# SEO tasks (audit loop of 2026-11-29)

Status of the work behind `SEO_AUDIT.md`. Checked items are done on branch `next`.

## Phase 1 — root cause analysis
- [x] Deploy timeline from `deploy.log` and merge history
- [x] Diff of the 11-25 and 11-28 releases for robots, canonical, hreflang, titles, `<h1>`
- [x] Localization architecture and language resolution (`web/src/i18n`, middleware)
- [x] Sitemap history (defect present since 11-12)

## Phase 2 — production audit
- [x] Raw HTML as browser, Googlebot, `Accept-Language` en and ko (`scripts/ops/seo_audit.py`)
- [x] Rendered DOM in Chromium, en-US and ko-KR profiles
- [x] Headers, redirects, robots.txt, sitemap, soft 404, private pages, internal links
- [ ] Search Console data — **not accessible to the audit; owner action** (see SEO_AUDIT.md)

## Phase 3 — implementation
- [x] Well-formed sitemap with `lastmod` (`a6eda76`, pull request #74)
- [x] Permanent redirect from `?lang=en` to the plain address
- [x] Head metadata for every client
- [x] Landing and guide leads: plain wording for beginners / self-study / free course
- [x] `/tutorials` index (deployed 11-29)

## Phase 4 — regression tests
- [x] `scripts/ops/seo_audit.py` + `tests/test_seo_audit.py`
- [x] `web/e2e/seo.spec.ts`: redirect, sitemap well-formedness, tutorials index
- [x] CI leg `e2e (seo)` in publishing mode, running the e2e suite and the audit
- [x] Audit after each deploy (`deploy_pull.sh`)

## Phase 5 — documentation
- [x] `SEO_AUDIT.md`
- [x] `SEO_REGRESSION_CHECKLIST.md`
- [x] ADR 0018 amendment, RUNBOOK, CHANGELOG

## Waiting on the owner
- [x] Merge pull request #74 and the audit commit; deploy (done 2026-11-29 13:56 KST; production audit: 0 problems)
- [ ] Search Console: steps 1–6 of "Google Search Console verification"
- [ ] Resubmit the sitemap; request indexing
