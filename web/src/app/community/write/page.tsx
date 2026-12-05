import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { DiscussionComposer } from '@/components/DiscussionForms'
import { PageHeader } from '@/components/PageHeader'
import { publishDiscussion } from '@/lib/actions/discussion'
import { requireUser } from '@/lib/auth'

export default async function CommunityWritePage() {
  const [, t] = await Promise.all([requireUser('/community/write'), getTranslations('discussion')])
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title={t('writePost')}
        eyebrow={
          <ButtonLink href="/community" kind="secondary">
            {t('back')}
          </ButtonLink>
        }
      />
      <Card>
        <DiscussionComposer
          post
          action={publishDiscussion.bind(null, { kind: 'community' }, '/community')}
        />
      </Card>
    </div>
  )
}
