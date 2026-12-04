import { getTranslations } from 'next-intl/server'

import { Discussion } from '@/components/Discussion'
import { PageHeader } from '@/components/PageHeader'
import { discussionCursor } from '@/lib/discussion'

interface Props {
  searchParams: Promise<{ before?: string | string[] }>
}

export async function generateMetadata() {
  const t = await getTranslations('discussion')
  return { title: t('title') }
}

export default async function CommunityPage({ searchParams }: Props) {
  const [t, { before }] = await Promise.all([getTranslations('discussion'), searchParams])
  return (
    <>
      <PageHeader title={t('title')} />
      <Discussion
        target={{ kind: 'community' }}
        returnPath="/community"
        before={discussionCursor(before)}
      />
    </>
  )
}
