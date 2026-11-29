# SEO audit: loss of Google visibility on 2026-11-29

Site: <https://learnrobotics.devjinlab.com> · Audit date: 2026-11-29 · Branch: `next`

## Executive summary

On 2026-11-28 the site was seen on Google's first page for "learn robotics" and on the third
for "how to learn robotics". On 2026-11-29 both were gone from those positions (reported by the
owner; this audit has no access to Google Search Console and did not measure rankings itself).

The audit found **no noindex, no robots.txt block, no wrong status code and no crawler-specific
content** on production: a browser, Googlebot and requests with English or Korean
`Accept-Language` all receive the same indexable English page at `/` and `/guide`.

It found three real defects and fixed them:

1. **`sitemap.xml` was not well-formed XML** (verified, on production). An unescaped `&` in
   addresses with two query parameters makes a strict parser reject the whole file. Present
   since 2026-11-12, so it is not what changed on the 28th, but it means the sitemap may never
   have been read. Fixed in `a6eda76`.
2. **The English pages changed address on 2026-11-25 without a redirect** (verified in the
   code and on production; its effect on ranking is a hypothesis). Until then English lived at
   `/?lang=en` and `/guide?lang=en`; `/` and `/guide` were Korean. Since then `/` and `/guide`
   are English and the old addresses answer 200 with a canonical tag pointing at the new ones.
   The addresses that ranked therefore turned into duplicates of pages Google still knew as
   Korean. The Search Console statuses the owner pasted on the 29th ("Duplicate, Google chose
   different canonical than user", "Alternate page with proper canonical tag") are what this
   produces. Fixed by a permanent redirect from `?lang=en` to the plain address.
3. **Title, canonical and robots tags were outside `<head>` for clients not recognised as
   crawlers** (verified on production: a Chrome load of `/` has them in the body even after
   scripts ran). Googlebot's user agent was recognised, so this is a hazard rather than a
   proven cause. Fixed by sending head metadata to every client.

The most likely explanation of the incident is finding 2: a language-default migration whose
consequences reached Google's index three to four days after it was deployed. **This cannot be
confirmed without Search Console**, and nothing here claims the ranking has recovered. The
steps to confirm it are in "Google Search Console verification".

## Incident timeline

Times are KST. Deploy times are from `deploy.log` on the production host; commit times from git.

| When | What | Commit(s) |
|---|---|---|
| 11-12 | Curriculum published; sitemap introduced, already with the `&` defect for the second course | `b52887b` |
| 11-21 – 11-22 | Second and third SEO passes: landing page, `/guide`, per-language canonicals. English at `?lang=en`, Korean at the plain address | `4d7dc84`, `d760a14` |
| 11-25 18:06 | **English becomes the default language.** `/` and `/guide` turn English; `?lang=en` now names the plain address as canonical; Korean moves to `?lang=ko` | `16ee9f4` (PR #41) |
| 11-25 18:35 | The site opens in English whatever the browser asks for (`Accept-Language` no longer read) | `cfea1a7` (PR #42) |
| 11-28 11:25, 11:40 | FAQ gains four entries, among them "Who writes the lessons? Is AI involved?" | `c8263db` (PR #58, #65) |
| 11-28 16:26 | Large content release: `/about` ("How this course is written"), audience section on the landing page, new module, lesson changes | PR #66 (`909d759` and others) |
| 11-28 17:05 | Community links | PR #71 |
| 11-28 | Owner still sees page 1 / page 3 | — |
| 11-29 | Owner sees both positions gone; Search Console lists duplicate and alternate-canonical statuses | — |
| 11-29 08:40, 13:00 | Dependency bumps; `/tutorials` index page | PR #72, #73 |

Six deploys in two days. Each one rebuilds and restarts the web and API containers.

## Git commits associated with suspected regressions

| Commit | Change | Assessment |
|---|---|---|
| `16ee9f4` feat(i18n): make English the service's default language | Swaps which language the plain address shows; retires `?lang=en` by canonical only | **Primary suspect** (finding 2) |
| `cfea1a7` feat(i18n): open the site in English whatever the browser asks for | Removes `Accept-Language` negotiation | Good for crawling (one address, one language); not a suspect |
| `b52887b`, `4d7dc84` sitemap | `&` unescaped | Verified defect, pre-existing (finding 1) |
| `c8263db`, `909d759` FAQ and `/about` | Adds on-page statements that lessons are drafted with AI assistance | Content change close to the incident; effect unknown (hypothesis H3) |
| `next.config.ts` `htmlLimitedBots` list | Head metadata only for recognised crawlers | Hazard (finding 3) |

No commit in the period touches `robots.ts`, adds a `noindex`, or changes the home or guide
title, description or `<h1>` (`git diff 9428993 0441987 -- web/messages/en.json`).

## Verified root causes and defects

### 1. Sitemap not well-formed (critical, pre-existing)

- Evidence, production, 2026-11-29: `python3 scripts/ops/seo_audit.py --base-url
  https://learnrobotics.devjinlab.com` → `FAIL /sitemap.xml is not well-formed XML: not
  well-formed (invalid token): line 1188, column 78`. The line is
  `<loc>https://learnrobotics.devjinlab.com/roadmap?course=robotics-research&lang=ko</loc>`.
- Cause: the framework writes sitemap addresses into the XML unescaped.
- Fix: `web/src/app/sitemap.ts` escapes every address (`xmlEscape`); the e2e suite parses the
  file with an XML parser. The same change adds real `lastmod` dates (ADR 0022).
- Status: committed (`a6eda76`), in pull request #74, **not yet deployed** at the time of
  writing.

### 2. English pages moved without a redirect (high)

- Evidence, code: `16ee9f4` changes `DEFAULT_LOCALE` from `ko` to `en`; `languageAlternates`
  then gives English the plain address.
- Evidence, production, 2026-11-29: `GET /?lang=en` → 200, `<link rel="canonical"
  href="https://learnrobotics.devjinlab.com">`; `GET /guide?lang=en` → 200, canonical `/guide`.
- Why it matters: a canonical tag is a hint. Until Google recrawls and accepts it, the old
  address is dropped as a duplicate while the new one is still indexed with its old (Korean)
  content. A permanent redirect is the unambiguous form of the same statement and carries the
  old address's standing over.
- Fix: `web/src/middleware.ts` answers a page load of any address with `?lang=en` with a 308
  to the same address without it (`withoutDefaultLocalePin`). Nothing on the site links to
  `?lang=en` any more, so readers are unaffected; a reader who stored Korean and follows an
  old English link now gets their stored language.
- Status: committed locally, not pushed.

### 3. Head metadata only for recognised crawlers (medium)

- Evidence, production, 2026-11-29, Chromium via Playwright: on `/`,
  `document.head.querySelector('title')` is null after `networkidle`; title, canonical and
  robots sit in `<body>`. The same request with a Googlebot user agent has them in `<head>`.
- Why it matters: search engines ignore `rel=canonical` and the robots meta outside `<head>`.
  Any fetcher whose user agent the pattern missed would have seen neither.
- Fix: `web/next.config.ts` `htmlLimitedBots = /.*/`: one document for every client.
- Status: committed locally, not pushed.

## Evidence: what production serves (2026-11-29, before the fixes are deployed)

Raw HTML, no cookies, no scripts (`scripts/ops/seo_audit.py`):

| Request | `/` | `/guide` |
|---|---|---|
| Browser UA, `Accept-Language: en` | 200, `lang=en`, index/follow, canonical `/`, 2114 words | 200, `lang=en`, index/follow, canonical `/guide`, 1196 words |
| Googlebot UA | same; title in `<head>` | same; title in `<head>` |
| Browser UA, `Accept-Language: ko` | same English page (no negotiation, no redirect) | same |
| `?lang=ko`, Googlebot UA | 200, Korean title, canonical `/?lang=ko` | 200, Korean title, canonical `/guide?lang=ko` |

Rendered DOM (Chromium, `en-US` and `ko-KR` profiles): same title, language, canonical,
`<h1>` and hreflang set as the raw HTML; about 2100 and 1180 words. Content does not depend on
cookies, `localStorage` or client-side language switching.

Also verified on production:

- `robots.txt`: `Allow: /`, disallows only account, admin, search, review, report and quiz
  paths, names the sitemap.
- No `X-Robots-Tag` header. No redirect on any landing page. `http://` → `https://` is one 301.
- hreflang on every landing page: `en` and `x-default` → plain address, `ko` → `?lang=ko`; the
  Korean page points back (reciprocal).
- A missing module answers 404 (no soft 404); `/login`, `/signup`, `/profile`, `/search`,
  `/review`, `/reports` are `noindex`.
- 210 internal links collected from the four landing pages all resolve.
- Response headers: served through Cloudflare (`server: cloudflare`, `cf-cache-status:
  DYNAMIC`), `cache-control: private, no-store`. HTML is deliberately not edge-cached
  (ADR 0019).
- Structured data parses on every landing page.

## Unverified hypotheses

| # | Hypothesis | Why it cannot be verified here | How to check |
|---|---|---|---|
| H1 | The ranking loss is Google re-evaluating `/` after the language migration (finding 2) | Needs Google's view of each URL | Search Console → URL inspection of `/`, `/?lang=en`, `/guide`: "Google-selected canonical", last crawl date, and the language of the crawled page |
| H2 | Googlebot hit errors during one of six deploys in two days | The reverse proxy keeps no status log we can read | Search Console → Settings → Crawl stats → by response; Cloudflare analytics for 5xx |
| H3 | The content release of 11-28 (AI-assistance statements, new sections) changed how the page is assessed | Ranking systems are not observable | Search Console → Performance, compare 11-27/28 with 11-29 onwards per query and page |
| H4 | Cloudflare's bot protection challenges the real Googlebot | Requests from this audit are not from Google's network | Search Console → URL inspection → "Test live URL"; Cloudflare → Security → Events, filter verified bots |
| H5 | Normal volatility of a three-week-old site with almost no external links | — | Watch positions for one to two weeks |

## Before and after

| Item | Before (production on 11-29) | After (this branch, local stack in publishing mode) |
|---|---|---|
| `sitemap.xml` parses as XML | No | Yes, 396 entries |
| `lastmod` in sitemap | None | 392 of 396 entries, from git history |
| `GET /?lang=en` | 200, canonical → `/` | 308 → `/` |
| `GET /guide?lang=en` | 200, canonical → `/guide` | 308 → `/guide` |
| Title/canonical/robots in `<head>` for a browser on `/` | No | Yes |
| Lessons linked from one page | No page | `/tutorials` links all 163 (deployed 11-29 13:00) |
| SEO checks in CI on the published configuration | Skipped (CI ran unpublished) | New `e2e (seo)` leg plus the crawler audit |
| Crawler audit after a deploy | None | `deploy_pull.sh` logs `seo audit: ok / FAILED` |
| `seo_audit.py` on the stack | 1 problem (production) | 0 problems (local) |

Copy: the landing lead and the guide lead now say in plain words that this is a free robotics
course for a beginner learning from scratch, and a learning roadmap for self-study. Titles,
descriptions, `<h1>` and URLs are unchanged.

## Modified files

In `a6eda76` (pull request #74): `web/src/app/sitemap.ts`, `web/src/lib/seo.ts`,
`scripts/ops/content_dates.py`, `src/robotics_curriculum/content/dates.py`, API endpoint
`/content/lastmod`, tests, ADR 0022.

In this audit's commit:

- `web/src/middleware.ts`, `web/src/i18n/locales.ts` (+ test): redirect from `?lang=en`.
- `web/next.config.ts`: head metadata for every client.
- `web/messages/en.json`: two lead paragraphs.
- `web/e2e/seo.spec.ts`: redirect test; title test no longer relies on `?lang=en`.
- `scripts/ops/seo_audit.py`, `tests/test_seo_audit.py`: the crawler audit and its tests.
- `scripts/ops/deploy_pull.sh`: audit after each deploy.
- `.github/workflows/ci.yml`: `e2e (seo)` leg in publishing mode, plus the audit.
- `docs/adr/0018-english-service-default.md` (amendment), `docs/architecture/frontend.md`,
  `docs/operations/RUNBOOK.md`, `CHANGELOG.md`.
- `SEO_AUDIT.md`, `SEO_REGRESSION_CHECKLIST.md`, `SEO_TASKS.md`.

## Test results

See "Test results (final run)" at the end of this file, filled in from the last run.

## Remaining risks

- The fixes are not deployed. Findings 1–3 remain on production until the branch is merged.
- A redirect helps Google consolidate; it does not make it faster than its own recrawl, and it
  does not guarantee the earlier positions return.
- Six deploys in two days restart the containers each time. There is no zero-downtime deploy;
  a crawler arriving during a restart gets an error from the proxy. Batch releases where
  possible.
- The site has almost no external links (a search for the domain finds only its own GitHub
  repository), so positions for competitive queries will stay volatile.
- Korean pages live at `?lang=ko`. That is valid, but a query parameter is a weaker language
  signal than a path. Changing it would be another migration; not recommended now.
- No search engine ownership tag is present in the page source. If the properties were
  verified by DNS this is fine; otherwise Search Console and Naver are not set up.

## Google Search Console verification

1. **Sitemaps**: after deploying, open the `sitemap.xml` entry. If it shows "Couldn't fetch"
   or "has errors", remove and resubmit it. Expect about 396 discovered URLs.
2. **URL inspection**, for each of `https://learnrobotics.devjinlab.com/`, `/guide`,
   `/?lang=en`, `/guide?lang=en`, `/?lang=ko`:
   - "User-declared canonical" and "Google-selected canonical" (they should match, and for
     `?lang=en` both should be the plain address);
   - "Last crawl" (is it before or after 11-25?);
   - "View crawled page": is the HTML English?
   - "Test live URL": does the live fetch succeed (rules out H4)?
   Then "Request indexing" for `/`, `/guide`, `/tutorials`, `/?lang=ko`.
3. **Pages** report: open "Duplicate, Google chose different canonical than user" and
   "Duplicate without user-selected canonical" and note which addresses are listed. After the
   redirect is live, `?lang=en` addresses should move to "Page with redirect".
4. **Performance**: filter by query "learn robotics" and "how to learn robotics", compare
   11-22…11-28 with 11-29 onwards, and note **which page** received the impressions before the
   drop. If it was `/?lang=en`, H1 is confirmed.
5. **Settings → Crawl stats**: responses by status for 11-25…11-29 (H2).
6. **Security & Manual actions → Manual actions**: confirm "No issues detected".

## Post-deployment monitoring checklist

- [ ] `grep "seo audit" deploy.log | tail -1` says `ok`.
- [ ] `curl -sI "https://learnrobotics.devjinlab.com/?lang=en" | head -3` shows `308` and
      `location: /`.
- [ ] `curl -s https://learnrobotics.devjinlab.com/sitemap.xml | python3 -c "import
      sys,xml.dom.minidom as m; m.parse(sys.stdin); print('ok')"` prints `ok`.
- [ ] Sitemap resubmitted in Search Console (and Naver Search Advisor, if used).
- [ ] Indexing requested for `/`, `/guide`, `/tutorials`.
- [ ] Day 3, 7, 14: Performance report for the two queries; Pages report for the duplicate
      statuses. Record the numbers in this file rather than from memory.
- [ ] No further change to URL structure, canonical rules or the default language while
      Google is re-evaluating.

## Test results (final run)

Run on 2026-11-29 on branch `next` with the changes of this audit.

| Check | Result |
|---|---|
| `bash scripts/harness/check.sh` (ruff, mypy, pytest with coverage gate, web lint, format, typecheck, unit tests, build, `rc validate`, strict site build) | ALL CHECKS PASSED — pytest 1113 passed, 6 skipped; web 298 passed |
| `tests/test_seo_audit.py` (each regression is reported: noindex, wrong canonical, missing title, 0 or 2 `<h1>`, wrong language, thin HTML, Korean on the English address, broken hreflang, Korean alternate not Korean) | 12 passed |
| `scripts/ops/seo_audit.py` against a local stack in publishing mode (`RC_PUBLIC_CONTENT=1`) | 0 problems |
| Playwright `seo i18n`, publishing mode | 23 passed |
| Playwright `smoke seo i18n`, local mode (as the CI smoke leg) | 83 passed, 3 skipped |
| `scripts/ops/seo_audit.py` against production (before deploy) | 1 problem: sitemap not well-formed |

Not run: the Playwright `journey` and `mail` suites (they need accounts and a mail sink and do
not touch the changed code paths; CI runs them), and the new `e2e (seo)` CI leg itself, which
runs only once the branch is pushed.

## Deployment status (added 2026-11-29 14:00 KST)

The fixes described above were deployed to production on 2026-11-29: the sitemap fix at 13:45
(`0888825`, pull request #74) and the redirect, head metadata and audit tooling at 13:56
(`675b01b`, pull request #75). Where earlier sections say "not yet deployed", that was the
state when they were written.

Checked on production after the deploy:

| Check | Result |
|---|---|
| `python3 scripts/ops/seo_audit.py --base-url https://learnrobotics.devjinlab.com` | 0 problems (1 before) |
| `GET /?lang=en`, `GET /guide?lang=en` | 308 → `/`, 308 → `/guide` |
| `sitemap.xml` | well-formed, 396 entries, 392 with `lastmod` |
| Title and canonical inside `<head>` for a browser user agent on `/` | yes |
| CI on `675b01b`, including the new `e2e (seo)` leg | 13 of 13 checks passed |

The deploy of 13:56 was run by the script version that predates the audit step, so
`deploy.log` has no `seo audit:` line for it; the audit was run by hand. From the next deploy
on the line is written automatically.

Still open, and only the owner can do them: the Search Console steps above (resubmit the
sitemap, URL inspection, Performance comparison). Nothing here is evidence that the search
positions have returned.

## Search Console evidence supplied by the owner (added 2026-11-29, afternoon)

The audit itself has no Search Console access. The owner pasted the following from URL
inspection; it is recorded as given.

| | `/?lang=ko` | `/` |
|---|---|---|
| Last crawl | 2026-11-29 14:06:27 | 2026-11-29 12:36:12 |
| Crawled as | Googlebot smartphone | Googlebot smartphone |
| Crawl allowed / page fetch / indexing allowed | yes / successful / yes | yes / successful / yes |
| User-declared canonical | `https://learnrobotics.devjinlab.com/?lang=ko` | `https://learnrobotics.devjinlab.com/` |
| Google-selected canonical | the inspected URL | the inspected URL |
| Discovered through | `sitemap.xml`; referring page `/` | `sitemap.xml`; referring pages on okky.kr and instagram.com |

The owner also reported that, before this, addresses with `?lang=` (both `en` and `ko`) were
not indexed. The headline status of the two inspections ("URL is on Google" or not) was not
included.

What this changes:

- **Hypothesis H1 as written above is not supported.** It assumed the page that ranked was
  `/?lang=en`. If that address was never indexed, it cannot have held the positions. The page
  that ranked was the plain address, whose language changed from Korean to English on 11-25.
  The redirect from `?lang=en` is harmless tidying; it should not be expected to restore
  anything.
- **H4 (Cloudflare blocking Googlebot) is ruled out**: both fetches succeeded today.
- **Crawling, indexing permission and canonical selection are healthy today** for both
  language versions of the home page: Google selects each as its own canonical, so the two are
  not being folded into one. Whether `?lang=ko` was folded before today cannot be told from
  this.
- **The sitemap is being read**: it is named as the discovery source, after the fix.
- The loss of the two positions is therefore **not explained by a crawl, index or canonical
  defect visible today**. What remains is how Google ranks the page: re-evaluation after the
  language of the plain address changed (11-25), the content release of 11-28 (H3), or the
  volatility of a new site (H5). None can be verified from outside Google.

Recommendation: make no further change to URLs, language handling, canonicals, titles or the
landing copy for at least two weeks, and read Search Console → Performance for the two queries
(positions by day, and which page was shown).
