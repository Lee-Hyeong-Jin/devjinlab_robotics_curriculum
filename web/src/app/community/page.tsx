import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Discussion } from '@/components/Discussion'
import { PageHeader } from '@/components/PageHeader'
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
  return (
    <>
      <PageHeader
        title={t('title')}
        actions={
          <ButtonLink href="/community/members" kind="secondary">
            {t('members')}
          </ButtonLink>
        }
      />
      <Discussion
        target={{ kind: 'community' }}
        returnPath="/community"
        postPage={discussionPage(params.page)}
        sort={postSort(params.sort)}
      />
    </>
  )
}
