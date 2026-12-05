'use client'

import type Editor from '@toast-ui/editor'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'

import {
  DISCUSSION_IMAGE_COUNT,
  DISCUSSION_IMAGE_LIMIT,
  DISCUSSION_IMAGE_TYPES,
  type DiscussionActionState,
} from '@/lib/discussion'

import { cx } from '@/lib/cx'

import { Button } from './Button'
import { flash } from './Flash'
import { ToastDiscussionEditor } from './ToastDiscussionEditor'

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
  const hintId = useId()
  const editorRef = useRef<Editor | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [comment, setComment] = useState('')
  const [previews, setPreviews] = useState<Array<{ url: string; alt: string }>>([])
  const uploads = useRef(new Map<string, File>())
  const [imageError, setImageError] = useState(false)
  const [title, setTitle] = useState('')

  useEffect(() => {
    const previews = uploads.current
    return () => {
      for (const url of previews.keys()) URL.revokeObjectURL(url)
      previews.clear()
    }
  }, [])

  const insertImage = useCallback((blob: Blob, insert: (url: string, alt?: string) => void) => {
    const markdown = editorRef.current?.getMarkdown() ?? textarea.current?.value ?? ''
    for (const url of uploads.current.keys()) {
      if (markdown.includes(url)) continue
      URL.revokeObjectURL(url)
      uploads.current.delete(url)
    }
    if (
      !DISCUSSION_IMAGE_TYPES.includes(blob.type) ||
      blob.size > DISCUSSION_IMAGE_LIMIT ||
      uploads.current.size >= DISCUSSION_IMAGE_COUNT
    ) {
      setImageError(true)
      return
    }
    const file = blob instanceof File ? blob : new File([blob], 'image', { type: blob.type })
    const url = URL.createObjectURL(file)
    uploads.current.set(url, file)
    setImageError(false)
    insert(url, file.name.replace(/[\[\]\r\n]/g, ''))
  }, [])

  const prepare = useCallback(
    async (previous: DiscussionActionState, form: FormData) => {
      let markdown = editorRef.current?.getMarkdown() ?? String(form.get('body') ?? '')
      for (const [url, file] of uploads.current) {
        if (!markdown.includes(url)) continue
        const id = crypto.randomUUID()
        markdown = markdown.replaceAll(url, `/discussion-media/${id}`)
        form.append('images', file)
        form.append('imageIds', id)
      }
      form.set('body', markdown)
      return action(previous, form)
    },
    [action],
  )
  const [result, submit, pending] = useDiscussionForm(prepare)

  function insertCommentImage(file: File) {
    const field = textarea.current
    if (!field) return
    const { value, selectionStart, selectionEnd } = field
    insertImage(file, (url, alt = '') => {
      const image = `\n\n![${alt}](${url})\n\n`
      const next = value.slice(0, selectionStart) + image + value.slice(selectionEnd)
      setComment(next)
      setPreviews((existing) => [
        ...existing.filter((preview) => next.includes(preview.url)),
        { url, alt },
      ])
      requestAnimationFrame(() => {
        field.focus()
        const cursor = selectionStart + image.length
        field.setSelectionRange(cursor, cursor)
      })
    })
  }

  return (
    <form
      action={submit}
      className={cx(
        'flex min-w-0 flex-col items-start gap-3',
        !post && 'border-border-default bg-subtle rounded-xl border p-3 sm:p-4',
      )}
    >
      {post ? (
        <>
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
        </>
      ) : null}
      {post ? (
        <ToastDiscussionEditor editorRef={editorRef} onImage={insertImage} hintId={hintId} />
      ) : (
        <div className="w-full space-y-2">
          <label className="text-primary grid gap-1 text-sm font-medium">
            {t('commentBody')}
            <textarea
              ref={textarea}
              name="body"
              className={cx(FIELD, 'min-h-24 resize-y text-base')}
              value={comment}
              maxLength={4000}
              onChange={(event) => setComment(event.target.value)}
              aria-describedby={hintId}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {previews
              .filter(({ url }) => comment.includes(url))
              .map(({ url, alt }) => (
                // Object URLs are local to this draft and cannot go through the image optimizer.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt={alt}
                  className="border-border-default max-h-28 max-w-full rounded-lg border object-contain"
                />
              ))}
          </div>
        </div>
      )}
      <p id={hintId} className="text-muted text-xs">
        {t('markdownHint')} {t('imageLimit')}
      </p>
      {imageError ? <p role="alert">{t('imageLimit')}</p> : null}
      {result.error ? <p role="alert">{result.error}</p> : null}
      <div
        className={cx(
          'flex w-full flex-wrap items-end justify-between gap-3',
          !post && 'border-border-default border-t pt-3',
        )}
      >
        {!post ? (
          <>
            <input
              ref={fileInput}
              type="file"
              aria-label={t('insertCommentImage')}
              accept={DISCUSSION_IMAGE_TYPES.join(',')}
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) insertCommentImage(file)
              }}
            />
            <Button kind="secondary" onClick={() => fileInput.current?.click()} disabled={pending}>
              {t('insertCommentImage')}
            </Button>
          </>
        ) : null}
        <Button type="submit" disabled={pending} className={post ? undefined : 'ml-auto'}>
          {pending ? t('saving') : post ? t('publishPost') : t('publishComment')}
        </Button>
      </div>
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
      {post ? (
        <Button type="submit" kind="secondary" disabled={pending}>
          {t('delete')}
        </Button>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className="text-muted hover:text-primary min-h-11 rounded text-sm hover:underline disabled:opacity-50"
        >
          {t('delete')}
        </button>
      )}
      {result.error ? <p role="alert">{result.error}</p> : null}
    </form>
  )
}
