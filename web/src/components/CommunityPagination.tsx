import { getTranslations } from 'next-intl/server'

import { ButtonLink } from './Button'

export async function CommunityPagination({
  page,
  totalPages,
  href,
  scroll,
}: {
  scroll?: boolean
  page: number
  totalPages: number
  href: (page: number) => string
}) {
  if (totalPages <= 1) return null
  const t = await getTranslations('discussion')
  return (
    <nav className="flex flex-wrap items-center gap-3" aria-label={t('pagination')}>
      {page > 1 ? (
        <ButtonLink href={href(page - 1)} kind="secondary" scroll={scroll}>
          {t('previousPage')}
        </ButtonLink>
      ) : null}
      <span className="text-ui-muted-foreground text-sm">
        {t('pageNumber', { page, total: totalPages })}
      </span>
      {page < totalPages ? (
        <ButtonLink href={href(page + 1)} kind="secondary" scroll={scroll}>
          {t('nextPage')}
        </ButtonLink>
      ) : null}
    </nav>
  )
}
