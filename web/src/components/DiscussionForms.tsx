'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useActionState, useCallback, useId, useState, type FormEvent } from 'react'

import type { DiscussionActionState } from '@/lib/discussion'

import { Button } from './Button'
import { flash } from './Flash'

type DiscussionAction = (
  previous: DiscussionActionState,
  form: FormData,
) => Promise<DiscussionActionState>

function useDiscussionForm(action: DiscussionAction) {
  const router = useRouter()
  const submit = useCallback(
    async (previous: DiscussionActionState, form: FormData) => {
      const result = await action(previous, form)
      if (result.message && !result.error) flash(result.message)
      if (result.nextPath) router.push(result.nextPath)
      return result
    },
    [action, router],
  )
  return useActionState(submit, {})
}

const FIELD = 'bg-surface border-border-default text-primary w-full rounded-lg border px-3 py-2'

export function DiscussionComposer({ action, post }: { action: DiscussionAction; post: boolean }) {
  const t = useTranslations('discussion')
  const [result, submit, pending] = useDiscussionForm(action)
  const hintId = useId()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  return (
    <form action={submit} className="flex flex-col items-start gap-3">
      {post ? (
        <label className="text-primary grid w-full gap-1 text-sm">
          {t('postTitle')}
          <input
            name="title"
            className={FIELD}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            required
          />
        </label>
      ) : null}
      <label className="text-primary grid w-full gap-1 text-sm">
        {post ? t('postBody') : t('commentBody')}
        <textarea
          name="body"
          className={FIELD}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={4000}
          aria-describedby={hintId}
          rows={post ? 5 : 3}
          required
        />
      </label>
      <p id={hintId} className="text-muted text-xs">
        {t('markdownHint')} <code>![alt](https://…)</code>
      </p>
      {result.error ? <p role="alert">{result.error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? t('saving') : post ? t('publishPost') : t('publishComment')}
      </Button>
    </form>
  )
}

export function DiscussionDelete({
  action,
  post = false,
}: {
  action: DiscussionAction
  post?: boolean
}) {
  const t = useTranslations('discussion')
  const [result, submit, pending] = useDiscussionForm(action)
  function confirmDeletion(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm(post ? t('confirmPost') : t('confirmComment'))) event.preventDefault()
  }
  return (
    <form action={submit} onSubmit={confirmDeletion}>
      <Button type="submit" kind="secondary" disabled={pending}>
        {t('delete')}
      </Button>
      {result.error ? <p role="alert">{result.error}</p> : null}
    </form>
  )
}
