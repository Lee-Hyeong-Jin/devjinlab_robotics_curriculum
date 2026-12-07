import Link from 'next/link'
import { getTranslations } from 'next-intl/server'

import { publicContentEnabled } from '@/lib/api/config'
import { communityUrl, repositoryUrl } from '@/lib/repository'

/**
 * Site footer: the same three links on every page.
 *
 * It gives every published page a link to the roadmap, the study guide and the resource
 * library, so none of them depends on the navigation bar's wording to be found. Rendered only
 * on a deployment that publishes its curriculum; a closed one has nothing to point visitors at.
 */
export async function SiteFooter() {
  if (!publicContentEnabled()) return null
  const t = await getTranslations('footer')
  const repository = repositoryUrl()
  const community = communityUrl()
  return (
    <footer className="border-ui-border bg-ui-card border-t">
      <div className="site-frame grid gap-x-8 gap-y-2 py-6 text-sm lg:grid-cols-[minmax(14rem,1fr)_auto] lg:items-center">
        <p className="text-ui-foreground font-medium">{t('tagline')}</p>
        <nav aria-label={t('label')}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {(
              [
                ['/roadmap', t('roadmap')],
                ['/tutorials', t('tutorials')],
                ['/guide', t('guide')],
                ['/about', t('about')],
                ['/resources', t('resources')],
              ] as const
            ).map(([href, label]) => (
              <li key={href}>
                <Link
                  href={href}
                  className="text-ui-accent-foreground inline-flex min-h-11 items-center underline underline-offset-2"
                >
                  {label}
                </Link>
              </li>
            ))}
            {[
              [repository, t('source')],
              [community, t('community')],
            ]
              .filter((entry): entry is [string, string] => typeof entry[0] === 'string')
              .map(([href, label]) => (
                <li key={href}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-ui-accent-foreground inline-flex min-h-11 items-center underline underline-offset-2"
                  >
                    {label}
                  </a>
                </li>
              ))}
          </ul>
        </nav>
        <p className="text-ui-muted-foreground text-xs lg:col-span-2">{t('license')}</p>
      </div>
    </footer>
  )
}
