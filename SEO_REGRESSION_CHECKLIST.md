# SEO regression checklist

For every change that touches `web/src/app`, `web/src/middleware.ts`, `web/src/i18n`,
`web/src/lib/seo*`, `web/next.config.ts`, `docker-compose.yml` or the deploy scripts.
Background: `SEO_AUDIT.md` (the incident of 2026-11-29).

## Before merging

- [ ] CI is green, including **`e2e (seo)`**. That leg runs the site as production serves it
      (`RC_PUBLIC_CONTENT=1`) and then `scripts/ops/seo_audit.py`. The other legs run
      unpublished and cannot see an SEO regression.
- [ ] Locally, when the change is about routing, language or metadata:

      ```bash
      # API and web in publishing mode on ports 8102 / 3102 (see web/README.md), then:
      python3 scripts/ops/seo_audit.py --base-url http://127.0.0.1:3102
      cd web && E2E_BASE_URL=http://127.0.0.1:3102 npx playwright test seo i18n
      ```

- [ ] No page that should be found gained `noindex`; no private page lost it
      (`publishable: true` is only on pages meant for search).
- [ ] The canonical of each landing page is its own plain address; the Korean version's is the
      `?lang=ko` address. hreflang has `en`, `ko` and `x-default` on both, pointing at each
      other.
- [ ] Title, description and the single `<h1>` of `/` and `/guide` are unchanged, or the change
      is deliberate and written in the pull request.
- [ ] **No URL was renamed or removed without a permanent redirect** from the old address, and
      the redirect has a test. A canonical tag is not a redirect.
- [ ] The default language and the rule for choosing a language are unchanged, or there is an
      ADR and a migration plan. This is what the 2026-11-25 change lacked.
- [ ] Nothing serves different content to crawlers than to browsers.
- [ ] New public pages are in `ROOTS` in `web/src/app/sitemap.ts` and linked from another page.

## After deploying

- [ ] `grep "seo audit" deploy.log | tail -1` → `seo audit: ok`. On `FAILED`, read
      `seo-audit.log` in the deploy directory before doing anything else.
- [ ] Spot check:

      ```bash
      B=https://learnrobotics.devjinlab.com
      curl -s $B/robots.txt | head -3                      # Allow: /
      curl -s $B/ | grep -o '<meta name="robots"[^>]*>'    # index, follow
      curl -s $B/sitemap.xml | python3 -c "import sys,xml.dom.minidom as m; m.parse(sys.stdin); print('ok')"
      curl -sI "$B/?lang=en" | head -1                     # 308
      ```

- [ ] After a change to URLs, canonicals or the sitemap: resubmit the sitemap in Search Console
      and request indexing for the pages concerned.

## Habits

- Batch releases. Each deploy restarts the site; several a day multiply the chance that a
  crawler meets an error, and make it impossible to tell which change did what.
- One SEO-relevant change at a time, then watch Search Console for a week.
- Record what Search Console shows (date, query, page, position) in `SEO_AUDIT.md`. Rankings
  remembered from a search in a browser are personalised and cannot be compared.
