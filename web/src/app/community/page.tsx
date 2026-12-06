import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Discussion } from '@/components/Discussion'
import { PageHeader } from '@/components/PageHeader'
import { requireUser } from '@/lib/auth'
import { discussionPage, postSort } from '@/lib/discussion'

interface Props {
  searchParams: Promise<{ page?: string | string[]; sort?: string | string[] }>
}

export async function generateMetadata() {
  const t = await getTranslations('discussion')
  return { title: t('title') }
}

export default async function CommunityPage({ searchParams }: Props) {
  const [t, params] = await Promise.all([getTranslations('discussion'), searchParams])
  const page = discussionPage(params.page)
  const sort = postSort(params.sort)
  await requireUser(
    params.sort || params.page ? `/community?sort=${sort}&page=${page}` : '/community',
  )
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t('title')}
        actions={<ButtonLink href="/community/write">{t('writePost')}</ButtonLink>}
      />
      <Discussion
        target={{ kind: 'community' }}
        returnPath="/community"
        postPage={page}
        sort={sort}
      />
    </div>
  )
}
