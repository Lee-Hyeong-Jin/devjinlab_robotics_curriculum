import type { Metadata } from 'next'
import Link from 'next/link'
import { getFormatter, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { CommunityMemberCard } from '@/components/CommunityMemberCard'
import { CommunityPagination } from '@/components/CommunityPagination'
import { Discussion } from '@/components/Discussion'
import { StudyCalendar } from '@/components/StudyCalendar'
import { PageHeader } from '@/components/PageHeader'
import { apiGet } from '@/lib/api/client'
import { requireUser } from '@/lib/auth'
import { discussionPage } from '@/lib/discussion'

interface Props {
  searchParams: Promise<{ tab?: string | string[]; page?: string | string[] }>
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
    ['followers', t('followers')],
    ['following', t('followingMembers')],
  ] as const
  const tab = tabs.find(([id]) => id === params.tab)?.[0] ?? 'written'
  const page = discussionPage(params.page)
  const href = `/profile?tab=${tab}`
  const user = await requireUser(params.tab ? `${href}&page=${page}` : '/profile')
  const [member, connections, calendar] = await Promise.all([
    apiGet(`/api/v1/community/members/${user.id}` as '/api/v1/community/members/{member_id}'),
    tab === 'followers' || tab === 'following'
      ? apiGet('/api/v1/community/members', { query: { scope: tab, page } })
      : null,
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
              className="bg-accent-light text-accent grid size-12 shrink-0 place-items-center rounded-full text-lg font-bold"
            >
              {Array.from(name)[0]}
            </span>
            <h2 className="text-primary min-w-0 font-semibold wrap-anywhere">{name}</h2>
          </div>
          <div className="border-border-default grid grid-cols-2 gap-2 border-t pt-3">
            {(
              [
                ['followers', t('followers'), member.follower_count],
                ['following', t('followingMembers'), member.following_count],
              ] as const
            ).map(([id, label, count]) => (
              <Link
                key={id}
                href={`/profile?tab=${id}#connections`}
                className="text-accent hover:bg-subtle flex flex-col gap-1 rounded-lg p-2 text-sm"
              >
                <span>{label}</span>
                <span className="text-primary text-lg font-semibold tabular-nums">
                  {format.number(count)}
                </span>
              </Link>
            ))}
          </div>
          <Link
            href={`/community/members/${user.id}`}
            className="text-accent text-sm underline underline-offset-2"
          >
            {t('communityProfile')}
          </Link>
        </Card>
        <div className="min-w-0 space-y-4">
          <StudyCalendar days={calendar.days} streak={calendar.streak_days} />
          <nav
            aria-label={t('activityNav')}
            className="border-border-default flex flex-wrap gap-x-4 gap-y-1 border-b"
          >
            {tabs.map(([id, label]) => (
              <Link
                key={id}
                href={`/profile?tab=${id}`}
                aria-current={id === tab ? 'page' : undefined}
                className="text-muted hover:text-primary aria-[current=page]:border-accent aria-[current=page]:text-primary inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm"
              >
                {label}
              </Link>
            ))}
          </nav>
          {tab === 'followers' || tab === 'following' ? (
            <Card className="space-y-3">
              <h2 id="connections" className="text-primary scroll-mt-24 font-semibold">
                {tab === 'followers' ? t('followers') : t('followingMembers')}
              </h2>
              {connections?.items.length ? (
                <ul className="divide-border-default divide-y">
                  {connections.items.map((connection) => (
                    <li key={connection.id}>
                      <CommunityMemberCard member={connection} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted text-sm">{t('noMembers')}</p>
              )}
              {connections ? (
                <CommunityPagination
                  page={connections.page}
                  totalPages={connections.total_pages}
                  href={(number) => `${href}&page=${number}`}
                />
              ) : null}
            </Card>
          ) : (
            <Discussion
              target={{ kind: 'community' }}
              returnPath={href}
              postScope={tab}
              postPage={page}
            />
          )}
        </div>
      </div>
    </>
  )
}
