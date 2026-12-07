import Link from 'next/link'
import { getTranslations } from 'next-intl/server'

import { getMe } from '@/lib/auth'
import { publicContentEnabled } from '@/lib/api/config'

import { BrandMark } from './BrandMark'
import { AccountMenu } from './AccountMenu'
import { LocaleSwitcher } from './LocaleSwitcher'
import { NavMenu } from './NavMenu'
import { NavTab } from './NavTab'
import { ThemeToggle } from './ThemeToggle'

/** Top navigation (frontend.md §4 — no standalone Figma node; see screen frames). */
export async function TopNav() {
  const [t, user] = await Promise.all([getTranslations(), getMe()])
  return (
    <header className="bg-ui-card border-ui-border sticky top-0 z-40 border-b">
      <nav
        aria-label={t('app.mainNavigation')}
        className="site-frame flex h-[var(--nav-height)] items-center gap-2 md:gap-3 xl:gap-4"
      >
        <Link
          href="/"
          className="text-ui-foreground flex min-h-11 shrink-0 items-center gap-2 font-bold whitespace-nowrap"
        >
          <BrandMark />
          <span className="hidden xl:inline">{t('app.title')}</span>
          <span className="xl:hidden">{t('app.shortTitle')}</span>
        </Link>
        <NavMenu
          labels={{ open: t('nav.openMenu'), close: t('nav.closeMenu') }}
          tabs={
            <>
              <NavTab href="/">
                {!user && publicContentEnabled() ? t('nav.home') : t('nav.dashboard')}
              </NavTab>
              <NavTab href="/roadmap" matchPrefixes={['/modules']}>
                {t('nav.roadmap')}
              </NavTab>
              <NavTab href="/resources">{t('nav.resources')}</NavTab>
              <NavTab href="/review">{t('nav.review')}</NavTab>
              <NavTab href="/reports">{t('nav.reports')}</NavTab>
              <NavTab href="/community" matchPrefixes={['/community']}>
                {t('discussion.title')}
              </NavTab>
              <NavTab href="/search">{t('nav.search')}</NavTab>
            </>
          }
          utilities={
            <>
              <AccountMenu user={user} />
              <LocaleSwitcher />
              <ThemeToggle
                groupLabel={t('nav.theme')}
                labels={{
                  system: t('nav.themeSystem'),
                  light: t('nav.themeLight'),
                  dark: t('nav.themeDark'),
                }}
              />
            </>
          }
        />
        {user ? (
          <Link
            href="/profile"
            aria-label={t('account.profile')}
            title={t('account.profile')}
            className="text-ui-foreground hover:bg-ui-secondary order-last inline-flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-medium"
          >
            <span
              aria-hidden="true"
              className="bg-ui-accent text-ui-accent-foreground grid size-7 place-items-center rounded-full font-semibold"
            >
              {Array.from(user.display_name?.trim() || user.email)[0]?.toUpperCase()}
            </span>
          </Link>
        ) : null}
      </nav>
    </header>
  )
}
