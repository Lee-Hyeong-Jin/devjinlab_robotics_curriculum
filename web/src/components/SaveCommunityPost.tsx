'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'

import { setDiscussionSaved } from '@/lib/actions/discussion'
import { EMPTY_ACTION_STATE } from '@/lib/actions/result'

import { flash } from './Flash'

export function SaveCommunityPost({ postId, saved }: { postId: number; saved: boolean }) {
  const t = useTranslations('discussion')
  const [state, action, pending] = useActionState(async () => {
    const result = await setDiscussionSaved(postId, !saved)
    if (result.message) flash(result.message)
    return result
  }, EMPTY_ACTION_STATE)
  return (
    <form action={action} className="space-y-1">
      <button
        type="submit"
        aria-pressed={saved}
        aria-label={saved ? t('unsavePost') : t('savePost')}
        title={saved ? t('unsavePost') : t('savePost')}
        className="text-ui-muted-foreground hover:bg-ui-secondary aria-pressed:border-border-accent aria-pressed:bg-ui-accent aria-pressed:text-ui-accent-foreground border-ui-border inline-flex size-11 items-center justify-center rounded-full border disabled:opacity-50"
        disabled={pending}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-[18px]"
          fill={saved ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        >
          <path d="M6 4h12v16l-6-4-6 4z" />
        </svg>
      </button>
      {state.error ? (
        <p role="alert" className="text-ui-destructive text-xs">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}
