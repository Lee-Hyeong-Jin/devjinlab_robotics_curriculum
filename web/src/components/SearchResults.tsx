import Link from 'next/link'
import { getTranslations } from 'next-intl/server'

import type { SearchHit } from '@/lib/api/types'

import { Card } from './Card'
import { Chip } from './Chip'
import { EmptyState } from './EmptyState'

export interface SearchResultsProps {
  query: string
  hits: SearchHit[] | null
  /** The longest query the API accepts; a longer one gets a message instead of a search. */
  maxLength?: number
}

/** Result list for `/search` — lessons and resources, each linking to its lesson. */
export async function SearchResults({ query, hits, maxLength }: SearchResultsProps) {
  const t = await getTranslations('search')

  if (query.trim().length < 2) return <EmptyState title={t('tooShort')} />
  if (maxLength !== undefined && query.trim().length > maxLength) {
    return <EmptyState title={t('queryTooLong', { max: maxLength })} />
  }
  if (!hits) return <EmptyState title={t('unavailable')} />
  if (hits.length === 0) return <EmptyState title={t('noResults', { query })} />

  return (
    <>
      <p className="text-ui-muted-foreground mb-3 text-sm" role="status">
        {t('count', { count: hits.length })}
      </p>
      <ul className="flex flex-col gap-3">
        {hits.map((hit) => (
          <li key={`${hit.kind}-${hit.id}`}>
            <Card className="hover:border-border-accent transition-colors">
              <Link href={`/lessons/${encodeURIComponent(hit.lesson_id)}`} className="block">
                <span className="mb-1 flex flex-wrap items-center gap-2">
                  <Chip tone={hit.kind === 'lesson' ? 'accent' : 'neutral'}>{t(hit.kind)}</Chip>
                  <span className="text-ui-foreground font-medium">{hit.title}</span>
                </span>
                <span className="text-ui-muted-foreground block text-sm wrap-anywhere">
                  {hit.snippet}
                </span>
                <span className="text-ui-muted-foreground mt-1 block font-mono text-xs wrap-anywhere">
                  {hit.lesson_id}
                </span>
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </>
  )
}
