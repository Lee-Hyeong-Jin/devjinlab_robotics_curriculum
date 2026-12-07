import Link from 'next/link'
import { getTranslations } from 'next-intl/server'

import { setCommunityFollow } from '@/lib/actions/discussion'
import type { CommunityMember } from '@/lib/api/types'

import { RowAction } from './form/RowAction'

export async function CommunityMemberCard({ member }: { member: CommunityMember }) {
  const t = await getTranslations('discussion')
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0 break-words">
        <Link
          href={`/community/members/${member.id}`}
          className="text-ui-accent-foreground font-semibold underline underline-offset-2"
        >
          {member.display_name?.trim() || t('memberName', { id: member.id })}
        </Link>
        <p className="text-ui-muted-foreground mt-1 text-sm">
          {t('followersCount', { count: member.follower_count })} ·{' '}
          {t('followingCount', { count: member.following_count })}
        </p>
      </div>
      {member.can_follow ? (
        <RowAction
          action={setCommunityFollow.bind(null, member.id, !member.following)}
          hidden={{}}
          label={member.following ? t('unfollow') : t('follow')}
          pendingLabel={t('saving')}
        />
      ) : null}
    </div>
  )
}
