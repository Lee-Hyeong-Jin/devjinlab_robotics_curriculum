'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'
import { useActionState } from 'react'

import { setDiscussionReaction } from '@/lib/actions/discussion'
import { EMPTY_ACTION_STATE, type ActionState } from '@/lib/actions/result'
import { cx } from '@/lib/cx'

import { CommunityIcon } from './CommunityIcon'
import { flash } from './Flash'

export function CommunityReactions({
  postId,
  likes,
  dislikes,
  liked,
  disliked,
  signedIn,
  returnPath,
}: {
  postId: number
  likes: number
  dislikes: number
  liked: boolean
  disliked: boolean
  signedIn: boolean
  returnPath: string
}) {
  const t = useTranslations('discussion')
  const format = useFormatter()
  const [state, action, pending] = useActionState(
    async (_previous: ActionState, form: FormData) => {
      const reaction = form.get('reaction')
      if (reaction !== 'like' && reaction !== 'dislike') return EMPTY_ACTION_STATE
      const result = await setDiscussionReaction(
        postId,
        reaction,
        reaction === 'like' ? !liked : !disliked,
      )
      if (result.message) flash(result.message)
      return result
    },
    EMPTY_ACTION_STATE,
  )

  const options = [
    { reaction: 'like', count: likes, active: liked, label: t('likeCount', { count: likes }) },
    {
      reaction: 'dislike',
      count: dislikes,
      active: disliked,
      label: t('dislikeCount', { count: dislikes }),
    },
  ] as const

  return (
    <form action={action} className="flex flex-wrap items-center gap-2" aria-label={t('reactions')}>
      {options.map(({ reaction, count, active, label }) => {
        const classes = cx(
          'inline-flex min-h-11 min-w-12 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-medium tabular-nums transition-colors disabled:opacity-50',
          active
            ? 'border-border-accent bg-ui-accent text-ui-accent-foreground'
            : 'border-ui-border text-ui-muted-foreground hover:bg-ui-secondary hover:text-ui-foreground',
        )
        const content = (
          <>
            <CommunityIcon icon={reaction} active={active} />
            <span aria-hidden="true">{format.number(count)}</span>
          </>
        )
        return signedIn ? (
          <button
            key={reaction}
            type="submit"
            name="reaction"
            value={reaction}
            aria-label={label}
            aria-pressed={active}
            title={label}
            className={classes}
            disabled={pending}
          >
            {content}
          </button>
        ) : (
          <Link
            key={reaction}
            href={`/login?next=${encodeURIComponent(returnPath)}`}
            aria-label={`${label} · ${t('signInToReact')}`}
            title={label}
            className={classes}
          >
            {content}
          </Link>
        )
      })}
      {state.error ? (
        <p role="alert" className="text-ui-destructive basis-full text-xs">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}
