'use client'

import { Textarea } from '@/components/ui/textarea'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type FormEvent,
} from 'react'

import { previewDiscussion } from '@/lib/actions/discussion'
import { cx } from '@/lib/cx'
import {
  DISCUSSION_IMAGE_COUNT,
  DISCUSSION_IMAGE_LIMIT,
  DISCUSSION_IMAGE_TYPES,
  type DiscussionActionState,
} from '@/lib/discussion'

import { Button } from './Button'
import { CommunityIcon } from './CommunityIcon'
import { flash } from './Flash'
import { MarkdownBody } from './MarkdownBody'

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

export function DiscussionComposer({ action, post }: { action: DiscussionAction; post: boolean }) {
  const t = useTranslations('discussion')
  const hintId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const previews = useRef(new Set<string>())
  const [body, setBody] = useState('')
  const [title, setTitle] = useState('')
  const [preview, setPreview] = useState<ReactNode>(null)
  const [previewError, setPreviewError] = useState(false)
  const [previewPending, startPreview] = useTransition()
  const [attachments, setAttachments] = useState<Array<{ file: File; url: string }>>([])
  const [imageError, setImageError] = useState(false)

  useEffect(() => {
    const urls = previews.current
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  function addImages(files: File[]) {
    if (
      files.length + attachments.length > DISCUSSION_IMAGE_COUNT ||
      files.some(
        (file) => !DISCUSSION_IMAGE_TYPES.includes(file.type) || file.size > DISCUSSION_IMAGE_LIMIT,
      )
    ) {
      setImageError(true)
      return
    }
    const added = files.map((file) => {
      const url = URL.createObjectURL(file)
      previews.current.add(url)
      return { file, url }
    })
    setAttachments((current) => [...current, ...added])
    setImageError(false)
  }

  function removeImage(url: string) {
    URL.revokeObjectURL(url)
    previews.current.delete(url)
    setAttachments((current) => current.filter((image) => image.url !== url))
    setImageError(false)
  }

  const prepare = useCallback(
    async (previous: DiscussionActionState, form: FormData) => {
      for (const { file } of attachments) form.append('images', file)
      return action(previous, form)
    },
    [action, attachments],
  )
  const [result, submit, pending] = useDiscussionForm(prepare)
  const bodyLabel = post ? t('postBody') : t('commentBody')
  const isPreview = preview !== null

  function showPreview() {
    setPreviewError(false)
    startPreview(async () => {
      try {
        const rendered = await previewDiscussion(body)
        setPreview(<MarkdownBody className="[&_th]:min-w-[5rem]">{rendered}</MarkdownBody>)
      } catch {
        setPreviewError(true)
      }
    })
  }

  return (
    <form
      action={submit}
      className="border-ui-border bg-ui-card focus-within:border-accent rounded-ui-panel min-w-0 overflow-hidden border"
    >
      {post ? (
        <div className="border-ui-border border-b px-4 pt-3 sm:px-6">
          <input
            name="title"
            aria-label={t('postTitle')}
            placeholder={t('postTitle')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            readOnly={pending}
            required
            className="text-ui-foreground placeholder:text-ui-muted-foreground min-h-12 w-full bg-transparent px-1 py-2 text-xl font-semibold sm:text-2xl"
          />
          <div className="flex gap-4">
            <button
              type="button"
              aria-pressed={!isPreview}
              className="text-ui-muted-foreground hover:text-ui-foreground aria-pressed:border-accent aria-pressed:text-ui-foreground min-h-11 border-b-2 border-transparent px-1 text-sm font-medium"
              onClick={() => setPreview(null)}
              disabled={previewPending}
            >
              {t('draftWrite')}
            </button>
            <button
              type="button"
              aria-pressed={isPreview}
              className="text-ui-muted-foreground hover:text-ui-foreground aria-pressed:border-accent aria-pressed:text-ui-foreground min-h-11 border-b-2 border-transparent px-1 text-sm font-medium disabled:opacity-60"
              onClick={showPreview}
              disabled={pending || previewPending || !body.trim() || isPreview}
            >
              {t('draftPreview')}
            </button>
          </div>
        </div>
      ) : null}
      {isPreview ? <div className="min-h-48 px-5 py-4 break-words sm:px-6">{preview}</div> : null}
      <Textarea
        name="body"
        hidden={isPreview}
        aria-label={bodyLabel}
        aria-describedby={hintId}
        placeholder={bodyLabel}
        className={cx(
          '[field-sizing:content] resize-none bg-transparent outline-none!',
          !isPreview && 'block',
          post ? 'max-h-[55dvh] min-h-48 px-5 py-4 sm:px-6' : 'max-h-60 min-h-16 px-3.5 py-3',
        )}
        value={body}
        maxLength={4000}
        readOnly={pending || previewPending}
        onChange={(event) => setBody(event.target.value)}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          if (files.length && !pending) {
            event.preventDefault()
            addImages(files)
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return
          event.preventDefault()
          if (!pending) addImages(Array.from(event.dataTransfer.files))
        }}
      />
      {attachments.length > 0 ? (
        <ul className="flex flex-wrap gap-2 px-3.5 pb-2">
          {attachments.map(({ file, url }) => (
            <li key={url} className="relative">
              {/* Object URLs are local to this draft. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={file.name}
                className="border-ui-border bg-ui-secondary h-20 w-28 rounded-xl border object-contain"
              />
              <button
                type="button"
                disabled={pending}
                aria-label={t('removeCommentImage', { name: file.name })}
                onClick={() => removeImage(url)}
                className="absolute top-0 right-0 grid size-11 place-items-center rounded-lg text-white focus-visible:outline-white"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 place-items-center rounded-full bg-black/75 text-lg"
                >
                  ×
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {imageError || result.error || previewError ? (
        <p role="alert" className="text-ui-foreground px-3.5 py-1 text-sm">
          {imageError ? t('imageLimit') : (result.error ?? t('loadFailed'))}
        </p>
      ) : null}
      <p id={hintId} className="sr-only">
        {t('markdownHint')} {t('imageLimit')}
      </p>
      <div
        className={cx(
          'flex items-center justify-between gap-2 px-2 pb-2',
          post && 'border-ui-border border-t px-3 py-2 sm:px-5',
        )}
      >
        <input
          ref={fileInput}
          type="file"
          aria-label={t('insertCommentImage')}
          accept={DISCUSSION_IMAGE_TYPES.join(',')}
          hidden
          multiple
          onChange={(event) => {
            addImages(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }}
        />
        <button
          type="button"
          aria-label={t('insertCommentImage')}
          title={t('insertCommentImage')}
          disabled={pending}
          onClick={() => fileInput.current?.click()}
          className="text-ui-muted-foreground hover:text-ui-foreground hover:bg-ui-secondary grid size-11 place-items-center rounded-full"
        >
          <CommunityIcon icon="image" />
        </button>
        {post ? (
          <span className="text-ui-muted-foreground mr-auto hidden text-xs sm:inline">
            Markdown
          </span>
        ) : null}
        <Button
          type="submit"
          disabled={
            pending ||
            previewPending ||
            (post && !title.trim()) ||
            (!body.trim() && !attachments.length)
          }
          className="rounded-full!"
        >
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
          className="text-ui-muted-foreground hover:text-ui-foreground min-h-11 rounded text-sm hover:underline disabled:opacity-50"
        >
          {t('delete')}
        </button>
      )}
      {result.error ? <p role="alert">{result.error}</p> : null}
    </form>
  )
}
