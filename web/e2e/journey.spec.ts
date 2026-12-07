import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

/**
 * AC-WEB.1 — the whole learner flow in a headless browser:
 * sign up → sign in → dashboard → roadmap → open a lesson → start studying →
 * mark complete → quiz → review → weekly report.
 *
 * It needs an API in server mode, which is not how the smoke suite runs it, so
 * the suite skips itself unless `E2E_AUTH=1` says accounts are available:
 *
 *   RC_AUTH_MODE=server RC_AUTH_COOKIE_SECURE=0 RC_DATA_DIR=$(mktemp -d) \
 *     uv run rc api serve --port 8000 &
 *   E2E_AUTH=1 E2E_BASE_URL=http://127.0.0.1:3000 npx playwright test journey
 */
const AUTH_ENABLED = process.env.E2E_AUTH === '1'

test.skip(!AUTH_ENABLED, 'needs an API in server mode (RC_AUTH_MODE=server); set E2E_AUTH=1')

/** Serious and critical axe violations on the current page (AC-A11Y.1). */
async function seriousViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  return results.violations
    .filter((violation) => ['serious', 'critical'].includes(violation.impact ?? ''))
    .map((violation) => `${violation.id}: ${violation.help}`)
}

/** A fresh account per run, so the journey always starts from zero progress. */
function freshAccount() {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  return { email: `journey-${stamp}@example.test`, password: 'Correct-Horse-Battery-7' }
}

/** Fields are addressed by their form `name`, which is the contract the Server
 * Action reads — unlike a label, it is unambiguous between "비밀번호" and
 * "비밀번호 확인". */
async function signUpAndIn(page: Page, account: ReturnType<typeof freshAccount>) {
  await page.goto('/signup')
  await page.locator('input[name="email"]').fill(account.email)
  await page.locator('input[name="password"]').fill(account.password)
  await page.locator('input[name="passwordConfirm"]').fill(account.password)
  await page.locator('form button[type="submit"]').click()

  await page.waitForURL(/\/login/)
  // Without SMTP the server cannot send a verification link, so sign-up says the account is
  // ready rather than telling the reader to check their inbox.
  await expect(page.getByText(/바로 로그인하세요|Your account is ready/)).toBeVisible()
  await page.locator('input[name="email"]').fill(account.email)
  await page.locator('input[name="password"]').fill(account.password)
  await page.locator('form button[type="submit"]').click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 })
}

test('a learner signs up, studies a lesson, takes its quiz and reviews', async ({ page }) => {
  const account = freshAccount()
  await signUpAndIn(page, account)

  // Dashboard.
  await expect(page.getByRole('heading', { level: 1, name: /대시보드|Dashboard/ })).toBeVisible()

  // Roadmap → first module → first lesson.
  // The link in the main navigation: a published deployment has a second one in the footer.
  await page
    .getByRole('navigation', { name: /주요 메뉴|Main navigation/ })
    .getByRole('link', { name: /로드맵|Roadmap/ })
    .click()
  await page.waitForURL(/\/roadmap$/)
  await expect(page.getByRole('heading', { level: 1, name: /로드맵|roadmap/i })).toBeVisible()

  await page.locator('a[href^="/modules/"]').first().click()
  await page.waitForURL(/\/modules\/[^/]+$/)
  const moduleId = new URL(page.url()).pathname.split('/')[2]

  await page.locator(`a[href^="/modules/${moduleId}/"]`).first().click()
  await page.waitForURL(/\/modules\/[^/]+\/[^/]+$/)
  const lessonUrl = page.url()
  await expect(page.getByRole('heading', { name: /이 단계 공부법|How to study/ })).toBeVisible()

  // Start the study timer, then stop it.
  await page.getByRole('button', { name: /학습 시작|Start studying/ }).click()
  await expect(page.getByRole('button', { name: /학습 종료|Stop studying/ })).toBeVisible()
  await page.getByRole('button', { name: /학습 종료|Stop studying/ }).click()
  await expect(page.getByRole('button', { name: /학습 시작|Start studying/ })).toBeVisible()
  // The stop button is gone with the action that it ran, so the confirmation is said in the
  // page-level status region (QA B-24).
  await expect(page.locator('[data-flash]')).toContainText(/학습 시간을 기록했습니다|recorded/i)

  // Mark the lesson complete — the AC's "완료 표시".
  await page.getByRole('button', { name: /완료로 표시|Mark complete/ }).click()
  await expect(page.getByRole('status').or(page.getByRole('alert')).first()).toBeVisible()

  // The completion propagates: the module that held the lesson is now in
  // progress on the roadmap (one of its lessons is done, not all of them).
  await page.goto('/roadmap')
  await expect(page.getByText(/진행 중|In progress/).first()).toBeVisible()

  // And the dashboard counts it.
  await page.goto('/')
  await expect(page.getByRole('progressbar').first()).toBeVisible()
  await expect(page.getByRole('region', { name: /^(학습 잔디|Study calendar)$/ })).toHaveCount(0)

  // Quiz: one answer is not a submission (QA B-06) — the form says which questions are
  // left and keeps what was chosen; with every question answered it is graded.
  await page.goto(`${lessonUrl}/quiz`)
  // Direct children only: a rendered answer can contain a list of its own.
  const questions = page.locator('form > ol > li')
  const firstChoice = page.locator('input[type="radio"], input[type="checkbox"]').first()
  if (await firstChoice.count()) {
    await firstChoice.check()
    if ((await questions.count()) > 1) {
      await page.getByRole('button', { name: /^제출$|^Submit$/ }).click()
      await expect(page.getByText(/아직 답하지 않은 문항|still unanswered/)).toBeVisible()
      await expect(page.getByRole('heading', { name: /채점 결과|Result/ })).toHaveCount(0)
      await expect(firstChoice).toBeChecked()
    }
    for (const question of await questions.all()) {
      const choice = question.locator('input[type="radio"], input[type="checkbox"]').first()
      if (await choice.count()) await choice.check()
      else await question.locator('input[type="text"]').fill('answer')
    }
    await page.getByRole('button', { name: /^제출$|^Submit$/ }).click()
    await expect(page.getByRole('heading', { name: /채점 결과|Result/ })).toBeVisible()
    // Every question was graded, not only the first.
    await expect(page.getByText(/내 답|Your answer/)).toHaveCount(await questions.count())

    // The explanation arrives as a React tree the Server Action rendered with the
    // lesson Markdown pipeline, so it lands inside `.markdown-body`. The plain-text
    // fallback does not, which is what makes this worth asserting.
    const explanation = page.locator('dd .markdown-body').first()
    if (await explanation.count()) {
      await expect(explanation).toBeVisible()
      await expect(explanation).not.toContainText('**')
    }
  }

  // Review: a wrong answer creates a card, so the deck may or may not have one.
  await page.goto('/review')
  const flip = page.getByRole('button', { name: /뒤집기|Flip/ })
  if (await flip.count()) {
    await flip.click()
    await page.getByRole('button', { name: /^보통$|^Good$/ }).click()
    await expect(page.getByRole('status').first()).toBeVisible()
  }

  // Weekly report.
  await page.goto('/reports')
  // `.first()`: the report's own Markdown repeats the title as a heading.
  await expect(
    page.getByRole('heading', { level: 1, name: /주간 리포트|Weekly report/ }).first(),
  ).toBeVisible()
  // The page keeps exactly one level-1 heading (frontend.md §6).
  await expect(page.locator('h1')).toHaveCount(1)

  // Module report: reachable from the weekly report, same Markdown + tiles shape.
  await page.locator('a[href^="/reports/modules/"]').first().click()
  await page.waitForURL(/\/reports\/modules\/[^/]+$/)
  await expect(page.getByText(/완료한 레슨|Lessons completed/)).toBeVisible()
  await expect(page.locator('h1')).toHaveCount(1)

  // Profile, then sign out.
  await page.goto('/profile')
  const calendar = page.getByRole('region', { name: /^(학습 잔디|Study calendar)$/ })
  await expect(calendar).toBeVisible()
  await expect(calendar.getByText(/1 active day|1일 학습/)).toBeVisible()
  await expect(
    calendar.getByRole('listitem').filter({ hasText: /study activities|학습 활동/ }),
  ).toHaveCount(365)
  await page.getByRole('link', { name: /계정 설정|Account settings/ }).click()
  await expect(page).toHaveURL(/\/profile\/settings$/)
  await expect(page.getByText(account.email).first()).toBeVisible()
  // This API runs without SMTP, so the verification link can never arrive: the screen must
  // not claim the address is unverified nor offer to resend (email_verification =
  // "unavailable").
  await expect(page.getByText(/인증되지 않음|Not verified/)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /인증 메일 다시 받기|Send the link again/ }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: /로그아웃|Sign out/ }).click()
  await page.waitForURL(/\/login/)
})

test('a browser whose session has ended can still use the site (QA B-01)', async ({ page }) => {
  await signUpAndIn(page, freshAccount())
  // What a browser holds after the session was ended somewhere else: a cookie the API no
  // longer honours.
  const cookies = await page.context().cookies()
  const session = cookies.find((cookie) => cookie.name === 'sid')
  expect(session).toBeDefined()
  await page.context().addCookies([{ ...session!, value: 'ended-session-id' }])

  // The login screen has to load: it used to answer 500 with every other page.
  const login = await page.goto('/login')
  expect(login?.status()).toBe(200)
  await expect(page.locator('input[name="email"]')).toBeVisible()

  // A page that needs the session sends the reader to sign in again, says why, and drops
  // the dead cookie on the way.
  await page.goto('/profile')
  await page.waitForURL(/\/login\?/)
  expect(new URL(page.url()).searchParams.get('next')).toBe('/profile')
  await expect(page.getByText(/세션이 종료됐습니다|session has ended/)).toBeVisible()
  const after = await page.context().cookies()
  expect(after.find((cookie) => cookie.name === 'sid')).toBeUndefined()

  // And a published page reads like it does for any visitor.
  const home = await page.goto('/roadmap')
  expect(home?.status()).toBe(200)
})

test('private discovery asks for sign-in and preserves search and resource filters', async ({
  page,
}) => {
  test.skip(process.env.RC_PUBLIC_CONTENT === '1', 'checks a private curriculum deployment')
  for (const path of ['/search?q=robot', '/resources?kind=book&q=control']) {
    await page.goto(path)
    await expect(page).toHaveURL(
      (url) => url.pathname === '/login' && url.searchParams.get('next') === path,
    )
  }
  await page.goto('/login?next=%2Freports&next=%2Froadmap')
  await expect(page.locator('input[name="email"]')).toBeVisible()
  await expect(page.locator('input[name="next"]')).toHaveValue('/')
})

test('search reflects URL history and accepts the first repeated query value', async ({ page }) => {
  await signUpAndIn(page, freshAccount())
  await page.goto('/search?q=robot&q=math')
  const query = page.getByRole('searchbox')
  await expect(query).toHaveValue('robot')
  await query.fill('kinematics')
  await query.press('Enter')
  await expect(page).toHaveURL(/\/search\?q=kinematics$/)
  await expect(query).toHaveValue('kinematics')
  await page.goBack()
  await expect(query).toHaveValue('robot')
  await page.goForward()
  await expect(query).toHaveValue('kinematics')
})

test('the page to return to after login cannot be another site (QA B-04)', async ({ page }) => {
  const account = freshAccount()
  await signUpAndIn(page, account)
  await page.getByRole('button', { name: /로그아웃|Sign out/ }).click()
  await page.waitForURL(/\/login/)

  // A backslash, and a tab between two slashes: a browser reads both as `//evil.example`.
  for (const next of ['%2F%5Cevil.example', '%2F%09%2Fevil.example']) {
    await page.context().clearCookies()
    await page.goto(`/login?next=${next}`)
    await page.locator('input[name="email"]').fill(account.email)
    await page.locator('input[name="password"]').fill(account.password)
    await page.locator('form button[type="submit"]').click()
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 })
    expect(new URL(page.url()).host, next).toBe(new URL(page.url()).host)
    expect(new URL(page.url()).hostname, next).not.toContain('evil')
    expect(new URL(page.url()).pathname, next).toBe('/')
  }
})

test('a refused form keeps what was typed and says which field is wrong (QA B-11)', async ({
  page,
}) => {
  await page.goto('/signup')
  await page.locator('input[name="email"]').fill('not-an-email')
  await page.locator('input[name="displayName"]').fill('Journey Reader')
  await page.locator('input[name="password"]').fill('Correct-Horse-Battery-7')
  await page.locator('input[name="passwordConfirm"]').fill('Correct-Horse-Battery-7')
  await page.locator('form button[type="submit"]').click()

  const email = page.locator('input[name="email"]')
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveValue('not-an-email')
  await expect(page.locator('input[name="displayName"]')).toHaveValue('Journey Reader')
  // A password is typed again; nothing else is.
  await expect(page.locator('input[name="password"]')).toHaveValue('')
})

test('personal screens send an anonymous reader to sign in (QA B-25)', async ({ page }) => {
  for (const path of ['/review', '/reports']) {
    await page.goto(path)
    await page.waitForURL(/\/login\?/)
    expect(new URL(page.url()).searchParams.get('next')).toBe(path)
  }
})

test('a learner undoes a completion and deletes their account (#39, #32)', async ({ page }) => {
  const account = freshAccount()
  await signUpAndIn(page, account)

  // Complete a lesson, then take it back.
  await page.goto('/roadmap')
  await page.locator('a[href^="/modules/"]').first().click()
  await page.waitForURL(/\/modules\/[^/]+$/)
  const moduleId = new URL(page.url()).pathname.split('/')[2]
  await page.locator(`a[href^="/modules/${moduleId}/"]`).first().click()
  await page.waitForURL(/\/modules\/[^/]+\/[^/]+$/)
  await page.getByRole('button', { name: /완료로 표시|Mark complete/ }).click()
  const undo = page.getByRole('button', { name: /완료 취소|Undo completion/ })
  await expect(undo).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await undo.click()
  await expect(page.locator('[data-flash]')).toContainText(/완료 표시를 취소|Completion undone/)
  await expect(undo).toHaveCount(0)
  await expect(page.getByRole('button', { name: /완료로 표시|Mark complete/ })).toBeVisible()

  // Delete the account: the acknowledgement and the right password are both required.
  await page.goto('/profile/settings')
  const section = page.locator('form:has(input[name="deletePassword"])')
  await section.locator('input[name="deletePassword"]').fill(account.password)
  await section.locator('button[type="submit"]').click()
  await expect(section.locator('input[name="deleteAcknowledge"]')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  await section.locator('input[name="deletePassword"]').fill('not-the-password-123')
  await section.locator('input[name="deleteAcknowledge"]').check()
  await section.locator('button[type="submit"]').click()
  await expect(section.locator('input[name="deletePassword"]')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  await section.locator('input[name="deletePassword"]').fill(account.password)
  await section.locator('button[type="submit"]').click()
  await page.waitForURL(/\/login\?deleted=1/)
  await expect(page.getByText(/계정이 삭제됐습니다|account has been deleted/)).toBeVisible()

  // The account is gone: the same credentials no longer sign in.
  await page.locator('input[name="email"]').fill(account.email)
  await page.locator('input[name="password"]').fill(account.password)
  await page.locator('form button[type="submit"]').click()
  await expect(page.getByRole('alert').filter({ hasText: /올바르지|Invalid/ })).toBeVisible()
})

test('an admin screen refuses a learner (AC-WEB.4)', async ({ page }) => {
  await signUpAndIn(page, freshAccount())
  for (const path of ['/admin', '/admin/users']) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(403)
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(
      page.getByRole('heading', { level: 1, name: /권한이 없습니다|do not have permission/ }),
    ).toBeVisible()
    await expect(page.getByRole('table')).toHaveCount(0)
  }
})

test('a signed-in learner reaches the account controls on a phone', async ({ page }) => {
  // The signed-in bar is the widest one (name, sign-out, language, theme), so this is the
  // state in which a phone layout breaks first (frontend.md §4.2).
  await signUpAndIn(page, freshAccount())
  await page.setViewportSize({ width: 360, height: 740 })

  for (const path of ['/', '/profile', '/review', '/reports']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0)
  }

  const nav = page.getByRole('navigation', { name: /주요 메뉴|Main navigation/ })
  const signOut = nav.getByRole('button', { name: /로그아웃|Sign out/ })
  await expect(signOut).toBeHidden()
  await nav.getByRole('link', { name: /^(프로필|Profile)$/ }).click()
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByRole('link', { name: /계정 설정|Account settings/ })).toBeVisible()
  const calendar = page.getByRole('region', { name: /주별 학습 달력|Study calendar by week/ })
  await calendar.focus()
  await expect(calendar).toBeFocused()
  await calendar.press('ArrowLeft')
  await expect
    .poll(() => calendar.evaluate((element) => Math.abs(element.scrollLeft)))
    .toBeGreaterThan(0)

  await nav.getByRole('button', { name: /메뉴 열기|Open menu/ }).click()
  await expect(signOut).toBeVisible()

  await signOut.click()
  await page.waitForURL(/\/login/)
})

test('an operator works through the admin console (AC-ADM.5)', async ({ page }) => {
  // The first account of a fresh server-mode stack cannot be made an admin from the browser,
  // so the suite needs one prepared for it. Without it this test has nothing to sign in as.
  const email = process.env.E2E_ADMIN_EMAIL
  const password = process.env.E2E_ADMIN_PASSWORD
  test.skip(!email || !password, 'set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD (an admin account)')

  // Somebody to look up.
  const learner = freshAccount()
  await signUpAndIn(page, learner)
  await page.getByRole('button', { name: /로그아웃|Sign out/ }).click()
  await page.waitForURL(/\/login/)

  await page.locator('input[name="email"]').fill(email ?? '')
  await page.locator('input[name="password"]').fill(password ?? '')
  await page.locator('form button[type="submit"]').click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 })

  // Overview: the numbers and the system card.
  await page.goto('/admin')
  await expect(
    page.getByRole('heading', { level: 1, name: /운영 개요|Operations overview/ }),
  ).toBeVisible()
  await expect(page.getByText(/전체 사용자|^Users$/).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: /^(시스템|System)$/ })).toBeVisible()
  expect(await seriousViolations(page), 'axe on /admin').toEqual([])

  await page.goto('/admin/users?role=unknown')
  await expect(
    page.getByRole('alert').filter({ hasText: /필터를 수정|Correct these filters/ }),
  ).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)

  // Find the learner by part of the address and open the account.
  await page.goto('/admin/users')
  await page.getByRole('searchbox').fill(learner.email.split('@')[0] ?? '')
  await page.getByRole('button', { name: /^(적용|Apply)$/ }).click()
  await page.waitForURL(/q=/)
  await expect(page.getByRole('status').filter({ hasText: /1명|1 user/ })).toBeVisible()
  expect(await seriousViolations(page), 'axe on /admin/users').toEqual([])
  await page.getByRole('link', { name: learner.email }).click()
  await page.waitForURL((url) => /^\/admin\/users\/\d+$/.test(url.pathname))
  await expect(page.getByRole('heading', { level: 1, name: learner.email })).toBeVisible()

  const sections = page.getByRole('navigation', { name: /사용자 상세 섹션|User detail sections/ })
  await expect(sections.getByRole('link', { name: /API 토큰|API tokens/ })).toHaveAttribute(
    'href',
    '#tokens-heading',
  )

  // The detail page can return to the filtered results.
  await page
    .getByRole('navigation', { name: /현재 위치|Breadcrumb/i })
    .getByRole('link', { name: /사용자|Users/i })
    .click()
  await expect(page.getByRole('searchbox')).toHaveValue(learner.email.split('@')[0] ?? '')
  await page.getByRole('link', { name: learner.email }).click()
  await expect(page.getByRole('heading', { level: 1, name: learner.email })).toBeVisible()

  const detailForScan = await page.context().newPage()
  try {
    await detailForScan.goto(page.url())
    await expect(
      detailForScan.getByRole('heading', { level: 1, name: learner.email }),
    ).toBeVisible()
    expect(await seriousViolations(detailForScan), 'axe on the user page').toEqual([])
  } finally {
    await detailForScan.close()
  }

  const access = page.locator('section[aria-labelledby="access-heading"]')
  await access.getByLabel(/역할|Role/).selectOption('author')
  await access.getByRole('button', { name: /적용|Apply/ }).click()
  await expect(access.getByRole('status')).toBeVisible()
  await expect(access.getByLabel(/역할|Role/)).toHaveValue('author')
  await access.getByLabel(/상태|Status/).selectOption('disabled')
  await access.getByRole('button', { name: /적용|Apply/ }).click()
  await expect(page.getByText(/활성 계정에만|available for active accounts/)).toBeVisible()
  await access.getByLabel(/상태|Status/).selectOption('active')
  await access.getByRole('button', { name: /적용|Apply/ }).click()
  await expect(page.getByText(/활성 계정에만|available for active accounts/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /재설정 메일|password-reset email/ })).toHaveCount(
    0,
  )
  await expect(page.getByText(/메일이 설정되지 않아|mail is not configured/).last()).toBeVisible()

  const signOut = page.getByRole('button', { name: /모든 기기|Sign out everywhere/ })
  await signOut.click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation.getByRole('button', { name: /취소|Cancel/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirmation).toBeHidden()
  await expect(signOut).toBeFocused()
  await expect(page.locator('[data-flash]')).toBeHidden()
  await signOut.click()
  await confirmation.getByRole('button', { name: /모든 기기|Sign out everywhere/ }).click()
  await expect(page.locator('[data-flash]')).toBeVisible()

  // An action asks first, runs, and says what happened.
  await page.getByRole('button', { name: /API 토큰 모두 폐기|Revoke all API tokens/ }).click()
  await confirmation
    .getByRole('button', { name: /API 토큰 모두 폐기|Revoke all API tokens/ })
    .click()
  await expect(page.getByText(/토큰 0개를 폐기했습니다|Revoked 0 tokens/)).toBeVisible()

  // Invalid input must not offer an export for a wider range.
  await page.goto('/admin/audit?actor_user_id=abc')
  await expect(
    page.getByRole('alert').filter({ hasText: /필터를 수정|Correct these filters/ }),
  ).toBeVisible()
  await expect(page.locator('input[name=actor_user_id]')).toHaveValue('abc')
  await expect(page.locator('a[href^="/admin/audit/export"]')).toHaveCount(0)
  await expect(page.getByRole('table')).toHaveCount(0)

  await page.goto('/admin/audit?from=2026-12-05&to=2026-12-04')
  await expect(page.getByRole('alert').filter({ hasText: /종료일|end date/ })).toBeVisible()
  await expect(page.locator('a[href^="/admin/audit/export"]')).toHaveCount(0)

  // The audit log shows it, with the operator named, and exports as CSV.
  await page.goto('/admin/audit?action=auth.tokens.revoked_by_admin')
  await expect(page.getByRole('table')).toContainText('auth.tokens.revoked_by_admin')
  await expect(page.getByRole('table')).toContainText(email ?? '')
  expect(await seriousViolations(page), 'axe on /admin/audit').toEqual([])
  const exported = await page.request.get('/admin/audit/export?action=auth.tokens.revoked_by_admin')
  expect(exported.ok()).toBe(true)
  expect(exported.headers()['content-type']).toContain('text/csv')
  expect((await exported.text()).split('\r\n')[0]).toContain('actor_email')

  await page.goto('/admin/monitoring?cursor=invalid')
  await expect(page.locator('section[aria-labelledby="system"]')).toBeVisible()
  await page.getByRole('link', { name: /최신 실패 요청|Show latest failed requests/ }).click()
  await expect(page).toHaveURL((url) => !url.searchParams.has('cursor'))
  const refresh = page.getByRole('button', { name: /^(새로고침|Refresh)$/ })
  const auto = page.getByRole('checkbox', { name: /30초|every 30 seconds/i })
  await refresh.click()
  await auto.check()
  await expect(auto).toBeChecked()
  await auto.uncheck()

  // Monitoring: the five areas are there, with real numbers behind them (AC-MON.6).
  await page.goto('/admin/monitoring')
  await expect(page.getByRole('heading', { level: 1, name: /모니터링|Monitoring/ })).toBeVisible()
  for (const name of [
    /핵심 지표|Key figures/,
    /시스템 자원|System resources/,
    /API 트래픽|API traffic/,
    /실패한 요청|Failed requests/,
    /^(방문|Visits)$/,
  ]) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
  }
  // This very session made API requests, so the traffic section cannot be empty.
  const traffic = page.locator('section[aria-labelledby="traffic"]')
  await expect(traffic.getByText(/^(성공률|Success rate)$/i)).toBeVisible()
  await expect(traffic.getByRole('table').first()).toContainText('/api/v1/')
  expect(await seriousViolations(page), 'axe on /admin/monitoring').toEqual([])
  await page
    .getByRole('link', { name: /^(7일|7 days)$/ })
    .first()
    .click()
  await page.waitForURL(/t=7d/)

  // None of it scrolls sideways on a phone.
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/admin')
  const menu = page.getByRole('button', { name: /^(관리자 메뉴|Admin menu)$/i })
  await menu.click()
  const sheet = page.getByRole('dialog', { name: /^(관리자 메뉴|Admin menu)$/i })
  await expect(sheet).toBeVisible()
  const firstAdminLink = sheet.getByRole('link').first()
  await firstAdminLink.focus()
  await firstAdminLink.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  for (const path of ['/admin', '/admin/monitoring', '/admin/users', '/admin/audit']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0)
  }
})

test('a learner posts a lesson comment and starts a separate community discussion', async ({
  page,
}) => {
  const account = freshAccount()
  await signUpAndIn(page, account)
  await page.goto('/modules/m1-math-physics/m1-vectors-matrices')
  const comment = `Lesson question from ${account.email}`
  const imageUrl = 'https://example.test/discussion-image.png'
  await page.route(imageUrl, (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR1sAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  )
  const commentInput = page.getByRole('textbox', { name: /댓글 작성|Write a comment/ })
  await commentInput.fill(`**${comment}**\n\n![Robot diagram](${imageUrl})`)
  await page.getByRole('button', { name: /댓글 올리기|Post comment/ }).click()
  await expect(
    page.locator('li[id^=discussion-entry-]').getByText(comment, { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('img', { name: 'Robot diagram' })).toHaveAttribute(
    'referrerpolicy',
    'no-referrer',
  )
  await expect(page.locator('[data-flash]')).toHaveText(/댓글을 올렸습니다|Comment published/)
  await expect(commentInput).toHaveValue('')
  const attachment = {
    name: 'lesson-attachment.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR1sAAAAASUVORK5CYII=',
      'base64',
    ),
  }
  const commentUpload = page
    .locator('input[type=file]')
    .and(page.getByLabel(/이미지 삽입|Insert image/))
  const submitComment = page.getByRole('button', { name: /댓글 올리기|Post comment/ })
  await expect(submitComment).toBeDisabled()
  await commentUpload.setInputFiles({ ...attachment, name: 'removed.png' })
  await page.getByRole('button', { name: /removed\.png 제거|Remove removed\.png/ }).click()
  await expect(page.getByRole('img', { name: 'removed.png' })).toHaveCount(0)
  await expect(submitComment).toBeDisabled()
  await commentUpload.setInputFiles(attachment)
  await expect(page.getByRole('img', { name: attachment.name })).toHaveAttribute('src', /^blob:/)
  await page.getByRole('button', { name: /댓글 올리기|Post comment/ }).click()
  const lessonAttachment = page
    .locator('li[id^=discussion-entry-]')
    .getByRole('img', { name: attachment.name })
  await expect(lessonAttachment).toHaveAttribute('src', /^\/discussion-media\//)
  await expect
    .poll(() => lessonAttachment.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)

  await page.getByRole('link', { name: /커뮤니티|Community/, exact: true }).click()
  await expect(page.getByText(comment, { exact: true })).toHaveCount(0)
  await expect(page.getByLabel(/게시글 내용|Post content/)).toHaveCount(0)
  await page.getByRole('link', { name: /글쓰기|Write a post/ }).click()
  await expect(page).toHaveURL(/\/community\/write$/)
  await page.setViewportSize({ width: 320, height: 740 })
  const title = `Community topic from ${account.email}`
  await page.getByLabel(/제목|Title/, { exact: true }).fill(title)
  const editor = page.getByRole('textbox', { name: /게시글 내용|Post content/ })
  const draft = `**Which robot are you building?**\n\n![Board thumbnail](${imageUrl})`
  await editor.fill(draft)
  await commentUpload.setInputFiles({ ...attachment, name: 'robot-upload.png' })
  await expect(page.getByRole('img', { name: 'robot-upload.png' })).toHaveAttribute('src', /^blob:/)
  await page.getByRole('button', { name: /^(미리보기|Preview)$/ }).click()
  await expect(page.locator('.markdown-body strong')).toHaveText('Which robot are you building?')
  await expect(editor).toBeHidden()
  await expect(page.getByRole('img', { name: 'robot-upload.png' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: /^(작성|Write)$/ }).click()
  await expect(editor).toHaveValue(draft)
  await page.getByRole('button', { name: /^(미리보기|Preview)$/ }).click()
  await expect(editor).toBeHidden()

  await page.getByRole('button', { name: /게시글 올리기|Publish post/ }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(page.locator('article strong')).toHaveText('Which robot are you building?')
  await expect(page.getByRole('img', { name: 'Board thumbnail' })).toHaveAttribute('src', imageUrl)
  const upload = page.getByRole('img', { name: 'robot-upload.png' })
  await expect(upload).toHaveAttribute('src', /^\/discussion-media\//)
  await expect
    .poll(() => upload.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)

  await expect(page.locator('[data-flash]')).toHaveText(/게시글을 올렸습니다|Post published/)
  await page.getByRole('button', { name: /^(게시글 저장|Save post)$/ }).click()
  await expect(page.getByRole('button', { name: /게시글 저장 취소|Unsave post/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText(/^(조회|Views) 1$/)).toBeVisible()
  const reactions = page.getByRole('form', { name: /게시글 반응|Post reactions/ })
  await reactions.getByRole('button', { name: /^(좋아요|Likes) 0$/ }).click()
  await expect(reactions.getByRole('button', { name: /^(좋아요|Likes) 1$/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await reactions.getByRole('button', { name: /^(싫어요|Dislikes) 0$/ }).click()
  await expect(reactions.getByRole('button', { name: /^(싫어요|Dislikes) 1$/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(reactions.getByRole('button', { name: /^(좋아요|Likes) 0$/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await reactions.getByRole('button', { name: /^(좋아요|Likes) 0$/ }).click()
  await expect(reactions.getByRole('button', { name: /^(싫어요|Dislikes) 0$/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await commentInput.fill('A differential-drive robot.')
  await page.setViewportSize({ width: 390, height: 844 })
  await commentInput.evaluate((element, bytes) => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(
      new File([new Uint8Array(bytes)], 'reply-attachment.png', { type: 'image/png' }),
    )
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
  }, Array.from(attachment.buffer))
  await expect(page.getByRole('img', { name: 'reply-attachment.png' })).toHaveAttribute(
    'src',
    /^blob:/,
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await submitComment.click()
  await expect(
    page
      .locator('li[id^=discussion-entry-]')
      .getByText('A differential-drive robot.', { exact: true }),
  ).toBeVisible()
  await expect(
    page.locator('li[id^=discussion-entry-]').getByRole('img', { name: 'reply-attachment.png' }),
  ).toHaveAttribute('src', /^\/discussion-media\//)

  await page.setViewportSize({ width: 1280, height: 720 })
  for (const [tab, label] of [
    ['written', /내가 쓴 글|My posts/],
    ['liked', /좋아요한 글|Liked posts/],
    ['saved', /저장한 글|Saved posts/],
  ] as const) {
    await page.goto('/profile')
    await page.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('tab') === tab)
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
  }
  await page.goto('/community')
  await page.getByRole('combobox', { name: /게시글 정렬|Post order/ }).selectOption('popular')
  await expect(page).toHaveURL((url) => url.searchParams.get('sort') === 'popular')
  const preview = page.getByRole('link', { name: new RegExp(title) })
  await expect(preview.getByRole('heading')).toHaveText(title)
  await expect(preview.getByText('Which robot are you building?', { exact: true })).toBeVisible()
  await expect(preview.getByRole('img')).toHaveCount(0)
  const postRow = page.locator('li').filter({ has: preview })
  await expect(postRow.getByText(/^(댓글|Comments) 1$/)).toBeVisible()
  await expect(postRow.getByRole('button', { name: /^(좋아요|Likes) 1$/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await preview.click()

  page.once('dialog', (dialog) => dialog.accept())
  await page
    .getByRole('article')
    .filter({ has: page.getByText('Which robot are you building?', { exact: true }) })
    .getByRole('button', { name: /삭제|Delete/ })
    .click()
  await expect(page).toHaveURL((url) => url.pathname === '/community')
  await expect(preview).toHaveCount(0)
})

test('community members can follow each other and use the following list', async ({ page }) => {
  const first = freshAccount()
  const second = freshAccount()
  const api = async (url: string, data: Record<string, string>) => {
    const response = await page.request.post(
      `${process.env.RC_API_BASE_URL ?? 'http://127.0.0.1:8000'}${url}`,
      { data },
    )
    expect(response.ok()).toBeTruthy()
  }
  await api('/api/v1/auth/signup', {
    email: second.email,
    password: second.password,
    display_name: 'Followable learner',
  })
  await signUpAndIn(page, first)
  await page.goto('/community')
  await expect(page.getByRole('link', { name: /^(회원|Members)$/ })).toHaveCount(0)
  const base = process.env.RC_API_BASE_URL ?? 'http://127.0.0.1:8000'
  const secondClient = await page.context().browser()!.newContext()
  try {
    await secondClient.request.post(`${base}/api/v1/auth/login`, {
      data: { email: second.email, password: second.password },
    })
    await secondClient.request.post(`${base}/api/v1/community/posts`, {
      headers: {
        'X-CSRF-Token': (await secondClient.cookies()).find(({ name }) => name === 'csrf_token')!
          .value,
      },
      data: { title: 'Follow sample', body: 'A post by the member to follow.' },
    })
  } finally {
    await secondClient.close()
  }
  await page.goto('/community')
  await page.getByRole('link', { name: /Follow sample/ }).click()
  await page.getByRole('link', { name: 'Followable learner' }).click()
  await expect(page).toHaveURL(/\/community\/members\/\d+$/)
  await page.getByRole('button', { name: /^(팔로우|Follow)$/ }).click()
  await expect(page.getByRole('button', { name: /^(팔로우 취소|Unfollow)$/ })).toBeVisible()
  await page.goto('/profile')
  const followersLink = page.getByRole('link', { name: /^(팔로워|Followers) 0$/ })
  await followersLink.click()
  await expect(page).toHaveURL((url) => url.searchParams.get('connections') === 'followers')
  const modal = page.getByRole('dialog')
  await expect(modal).toHaveAccessibleName(/^(팔로워|Followers)$/)
  const centered = await modal.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return Math.abs(bounds.top + bounds.height / 2 - innerHeight / 2) <= 2
  })
  expect(centered).toBe(true)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(followersLink).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('link', { name: /^(팔로잉|Following) 1$/ }).click()
  await expect(modal).toHaveAccessibleName(/^(팔로잉|Following)$/)
  const bottomSheet = await modal.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    return bounds.width === innerWidth && Math.abs(bounds.bottom - innerHeight) <= 2
  })
  expect(bottomSheet).toBe(true)
  await expect(modal.getByRole('link', { name: 'Followable learner' })).toBeVisible()
  await modal.getByRole('link', { name: /^(팔로워|Followers)$/ }).click()
  await expect(modal).toHaveAccessibleName(/^(팔로워|Followers)$/)
  await modal.getByRole('link', { name: /^(팔로잉|Following)$/ }).click()
  await modal.getByRole('button', { name: /^(팔로우 취소|Unfollow)$/ }).click()
  await expect(modal.getByRole('link', { name: 'Followable learner' })).toHaveCount(0)
  await modal.getByRole('button', { name: /목록 닫기|Close list/ }).click()
  await expect(modal).toHaveCount(0)
})

test('community pagination keeps the selected sort order', async ({ page }) => {
  await signUpAndIn(page, freshAccount())
  const base = process.env.RC_API_BASE_URL ?? 'http://127.0.0.1:8000'
  const csrf = (await page.context().cookies()).find(({ name }) => name === 'csrf_token')
  expect(csrf?.value).toBeTruthy()
  for (let index = 0; index < 31; index += 1) {
    const response = await page.request.post(`${base}/api/v1/community/posts`, {
      headers: { 'X-CSRF-Token': csrf!.value },
      data: { title: `Pagination post ${index}`, body: 'A post in the paginated listing.' },
    })
    expect(response.status()).toBe(201)
  }
  await page.goto('/community?sort=views')
  const pagination = page.getByRole('navigation', { name: /페이지 이동|Pagination/ })
  await pagination.getByRole('link', { name: /다음 페이지|Next page/ }).click()
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('sort') === 'views' && url.searchParams.get('page') === '2',
  )
  await expect(pagination.getByText(/Page 2 of|2 \/ \d+ 페이지/)).toBeVisible()
  const sort = page.getByRole('combobox', { name: /게시글 정렬|Post order/ })
  await expect(sort).toHaveValue('views')
  await sort.selectOption('likes')
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('sort') === 'likes' && !url.searchParams.has('page'),
  )
  await expect(pagination.getByText(/Page 1 of|1 \/ \d+ 페이지/)).toBeVisible()
  await pagination.getByRole('link', { name: /다음 페이지|Next page/ }).click()
  await pagination.getByRole('link', { name: /이전 페이지|Previous page/ }).click()
  await expect(page).toHaveURL(
    (url) => url.searchParams.get('sort') === 'likes' && url.searchParams.get('page') === '1',
  )
})

test('community list and editor send anonymous visitors to sign in', async ({ page }) => {
  for (const path of ['/community', '/community/write']) {
    await page.goto(path)
    await expect(page).toHaveURL(
      (url) => url.pathname === '/login' && url.searchParams.get('next') === path,
    )
  }
})
