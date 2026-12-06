import Form from 'next/form'
import { getTranslations } from 'next-intl/server'

import { Button } from './Button'
import { SearchInput } from './SearchInput'

/** The search URL is the source of truth, including on back and forward navigation. */
export async function SearchForm({ initialQuery }: { initialQuery: string }) {
  const t = await getTranslations('search')
  return (
    <Form action="/search" role="search" className="mb-6 flex flex-wrap items-end gap-3">
      <SearchInput
        key={initialQuery}
        label={t('label')}
        placeholder={t('placeholder')}
        defaultValue={initialQuery}
      />
      <Button type="submit">{t('submit')}</Button>
    </Form>
  )
}
