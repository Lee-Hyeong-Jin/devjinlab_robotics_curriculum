import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { CommunityMemberCard } from '@/components/CommunityMemberCard'
import { PageHeader } from '@/components/PageHeader'
import { apiGet } from '@/lib/api/client'
import { isNotFound } from '@/lib/api/errors'
import { requireUser } from '@/lib/auth'
import { discussionCursor } from '@/lib/discussion'

export default async function CommunityMemberPage({
  params,
}: {
  params: Promise<{ memberId: string }>
}) {
  const [{ memberId }, t] = await Promise.all([params, getTranslations('discussion')])
  const id = discussionCursor(memberId)
  if (id === undefined || id > 2_147_483_647) notFound()
  await requireUser(`/community/members/${id}`)
  const member = await apiGet(
    `/api/v1/community/members/${id}` as '/api/v1/community/members/{member_id}',
  ).catch((error: unknown) => {
    if (isNotFound(error)) notFound()
    throw error
  })
  return (
    <>
      <PageHeader
        title={t('memberProfile')}
        eyebrow={
          <ButtonLink href="/community/members" kind="secondary">
            {t('members')}
          </ButtonLink>
        }
      />
      <Card>
        <CommunityMemberCard member={member} />
      </Card>
    </>
  )
}
