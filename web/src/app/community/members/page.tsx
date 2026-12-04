import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { CommunityMemberCard } from '@/components/CommunityMemberCard'
import { CommunityPagination } from '@/components/CommunityPagination'
import { PageHeader } from '@/components/PageHeader'
import { apiGet } from '@/lib/api/client'
import { requireUser } from '@/lib/auth'
import { discussionPage } from '@/lib/discussion'

interface Props {
  searchParams: Promise<{ page?: string | string[]; scope?: string | string[] }>
}

export default async function CommunityMembersPage({ searchParams }: Props) {
  const [t, params] = await Promise.all([getTranslations('discussion'), searchParams])
  const scope = params.scope === 'followers' || params.scope === 'following' ? params.scope : 'all'
  const href = (page: number) => `/community/members?scope=${scope}&page=${page}`
  await requireUser(href(discussionPage(params.page)))
  const members = await apiGet('/api/v1/community/members', {
    query: { page: discussionPage(params.page), scope },
  })

  return (
    <>
      <PageHeader
        title={t('members')}
        eyebrow={
          <ButtonLink href="/community" kind="secondary">
            {t('back')}
          </ButtonLink>
        }
      />
      <Card className="space-y-4">
        <nav className="flex flex-wrap gap-2" aria-label={t('members')}>
          <ButtonLink href="/community/members" kind={scope === 'all' ? 'primary' : 'secondary'}>
            {t('allMembers')}
          </ButtonLink>
          <ButtonLink
            href="/community/members?scope=followers"
            kind={scope === 'followers' ? 'primary' : 'secondary'}
          >
            {t('followers')}
          </ButtonLink>
          <ButtonLink
            href="/community/members?scope=following"
            kind={scope === 'following' ? 'primary' : 'secondary'}
          >
            {t('followingMembers')}
          </ButtonLink>
        </nav>
        {members.items.length ? (
          <ul className="divide-border-default divide-y">
            {members.items.map((member) => (
              <li key={member.id}>
                <CommunityMemberCard member={member} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t('noMembers')}</p>
        )}
        <CommunityPagination page={members.page} totalPages={members.total_pages} href={href} />
      </Card>
    </>
  )
}
