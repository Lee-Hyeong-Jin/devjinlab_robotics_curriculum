import type { Metadata } from 'next'
import Link from 'next/link'
import { getFormatter, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { CommunityMemberCard } from '@/components/CommunityMemberCard'
import { CommunityPagination } from '@/components/CommunityPagination'
import { Discussion } from '@/components/Discussion'
import { ProfileConnectionsDialog } from '@/components/ProfileConnectionsDialog'
import { StudyCalendar } from '@/components/StudyCalendar'
import { PageHeader } from '@/components/PageHeader'
import { apiGet } from '@/lib/api/client'
import { requireUser } from '@/lib/auth'
import { discussionPage } from '@/lib/discussion'

interface Props {
  searchParams: Promise<{
    tab?: string | string[]
    page?: string | string[]
    connections?: string | string[]
    connectionPage?: string | string[]
  }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('profile')
  return { title: t('title') }
}

export default async function ProfilePage({ searchParams }: Props) {
  const [params, t, discussion, format] = await Promise.all([
    searchParams,
    getTranslations('profile'),
    getTranslations('discussion'),
    getFormatter(),
  ])
  const tabs = [
    ['written', t('writtenPosts')],
    ['liked', t('likedPosts')],
    ['saved', t('savedPosts')],
  ] as const
  const connectionTabs = [
    ['followers', t('followers')],
    ['following', t('followingMembers')],
  ] as const
  const tab = tabs.find(([id]) => id === params.tab)?.[0] ?? 'written'
  const legacyScope = connectionTabs.find(([id]) => id === params.tab)?.[0]
  const scope = connectionTabs.find(([id]) => id === params.connections)?.[0] ?? legacyScope
  const page = discussionPage(legacyScope ? undefined : params.page)
  const connectionPage = discussionPage(
    params.connectionPage ?? (legacyScope ? params.page : undefined),
  )
  const href = `/profile?tab=${tab}`
  const activityHref = page === 1 ? (tab === 'written' ? '/profile' : href) : `${href}&page=${page}`
  const connectionHref = (id: 'followers' | 'following', number = 1) =>
    `${activityHref}${activityHref.includes('?') ? '&' : '?'}connections=${id}${number > 1 ? `&connectionPage=${number}` : ''}`
  const user = await requireUser(scope ? connectionHref(scope, connectionPage) : activityHref)
  const [member, connections, calendar] = await Promise.all([
    apiGet(`/api/v1/community/members/${user.id}` as '/api/v1/community/members/{member_id}'),
    scope ? apiGet('/api/v1/community/members', { query: { scope, page: connectionPage } }) : null,
    apiGet('/api/v1/progress/study-calendar'),
  ])
  const name = user.display_name?.trim() || discussion('memberName', { id: user.id })

  return (
    <>
      <PageHeader
        title={t('title')}
        actions={
          <ButtonLink href="/profile/settings" kind="secondary">
            {t('settings')}
          </ButtonLink>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Card className="space-y-4 self-start">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="bg-ui-accent text-ui-accent-foreground grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold"
            >
              {Array.from(name)[0]}
            </span>
            <h2 className="text-ui-foreground min-w-0 font-semibold wrap-anywhere">{name}</h2>
          </div>
          <div className="border-ui-border grid grid-cols-2 gap-2 border-t pt-3">
            {connectionTabs.map(([id, label]) => (
              <Link
                key={id}
                href={connectionHref(id)}
                id={`profile-${id}-trigger`}
                scroll={false}
                aria-haspopup="dialog"
                className="text-ui-accent-foreground hover:bg-ui-secondary flex flex-col gap-1 rounded-lg p-2 text-sm"
              >
                <span>{label}</span>
                <span className="text-ui-foreground text-lg font-semibold tabular-nums">
                  {format.number(
                    id === 'followers' ? member.follower_count : member.following_count,
                  )}
                </span>
              </Link>
            ))}
          </div>
          <Link
            href={`/community/members/${user.id}`}
            className="text-ui-accent-foreground text-sm underline underline-offset-2"
          >
            {t('communityProfile')}
          </Link>
        </Card>
        <div className="min-w-0 space-y-4">
          <StudyCalendar days={calendar.days} streak={calendar.streak_days} />
          <nav
            aria-label={t('activityNav')}
            className="border-ui-border flex flex-wrap gap-x-4 gap-y-1 border-b"
          >
            {tabs.map(([id, label]) => (
              <Link
                key={id}
                href={`/profile?tab=${id}`}
                aria-current={id === tab ? 'page' : undefined}
                className="text-ui-muted-foreground hover:text-ui-foreground aria-[current=page]:border-accent aria-[current=page]:text-ui-foreground inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm"
              >
                {label}
              </Link>
            ))}
          </nav>
          <Discussion
            target={{ kind: 'community' }}
            returnPath={href}
            postScope={tab}
            postPage={page}
          />
        </div>
      </div>
      {scope && connections ? (
        <ProfileConnectionsDialog
          title={scope === 'followers' ? t('followers') : t('followingMembers')}
          closeLabel={t('closeConnections')}
          closeHref={activityHref}
          triggerId={`profile-${scope}-trigger`}
          tabs={connectionTabs.map(([id, label]) => ({
            label,
            href: connectionHref(id),
            current: id === scope,
          }))}
        >
          {connections.items.length ? (
            <ul className="divide-ui-border divide-y">
              {connections.items.map((connection) => (
                <li key={connection.id}>
                  <CommunityMemberCard member={connection} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ui-muted-foreground text-sm">{t('noMembers')}</p>
          )}
          <CommunityPagination
            page={connections.page}
            totalPages={connections.total_pages}
            href={(number) => connectionHref(scope, number)}
            scroll={false}
          />
        </ProfileConnectionsDialog>
      ) : null}
    </>
  )
}
