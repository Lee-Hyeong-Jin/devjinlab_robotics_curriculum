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

import { Button } from './Button'
import { CommunityIcon } from './CommunityIcon'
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
  return post ? <PostComposer action={action} /> : <CommentComposer action={action} />
}

function CommentComposer({ action }: { action: DiscussionAction }) {
  const t = useTranslations('discussion')
  const hintId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const previews = useRef(new Set<string>())
  const [body, setBody] = useState('')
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

  return (
    <form
      action={submit}
      className="border-border-default bg-surface focus-within:border-accent min-w-0 overflow-hidden rounded-2xl border"
    >
      <textarea
        name="body"
        aria-label={t('commentBody')}
        aria-describedby={hintId}
        placeholder={t('commentBody')}
        className="text-primary placeholder:text-muted block [field-sizing:content] max-h-60 min-h-16 w-full resize-none bg-transparent px-3.5 py-3 text-base outline-none"
        value={body}
        maxLength={4000}
        readOnly={pending}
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
                className="border-border-default bg-subtle h-20 w-28 rounded-xl border object-contain"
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
      {imageError || result.error ? (
        <p role="alert" className="text-primary px-3.5 py-1 text-sm">
          {imageError ? t('imageLimit') : result.error}
        </p>
      ) : null}
      <p id={hintId} className="sr-only">
        {t('markdownHint')} {t('imageLimit')}
      </p>
      <div className="flex items-center justify-between gap-2 px-2 pb-2">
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
          className="text-muted hover:text-primary hover:bg-subtle grid size-11 place-items-center rounded-full"
        >
          <CommunityIcon icon="image" />
        </button>
        <Button
          type="submit"
          disabled={pending || (!body.trim() && !attachments.length)}
          className="rounded-full!"
        >
          {pending ? t('saving') : t('publishComment')}
        </Button>
      </div>
    </form>
  )
}

function PostComposer({ action }: { action: DiscussionAction }) {
  const t = useTranslations('discussion')
  const hintId = useId()
  const editorRef = useRef<Editor | null>(null)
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
    const markdown = editorRef.current?.getMarkdown() ?? ''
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

  return (
    <form action={submit} className="flex min-w-0 flex-col items-start gap-3">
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
      <ToastDiscussionEditor editorRef={editorRef} onImage={insertImage} hintId={hintId} />
      <p id={hintId} className="text-muted text-xs">
        {t('markdownHint')} {t('imageLimit')}
      </p>
      {imageError ? <p role="alert">{t('imageLimit')}</p> : null}
      {result.error ? <p role="alert">{result.error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? t('saving') : t('publishPost')}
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
