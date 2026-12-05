'use client'

import type Editor from '@toast-ui/editor'
import DOMPurify from 'dompurify'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'

import '@toast-ui/editor/toastui-editor.css'
import '@toast-ui/editor/toastui-editor-dark.css'

type InsertImage = (image: Blob, insert: (url: string, alt?: string) => void) => void

export function ToastDiscussionEditor({
  editorRef,
  onImage,
  post,
  hintId,
}: {
  editorRef: RefObject<Editor | null>
  onImage: InsertImage
  post: boolean
  hintId: string
}) {
  const t = useTranslations('discussion')
  const locale = useLocale()
  const labelId = useId()
  const host = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const label = post ? t('postBody') : t('commentBody')

  useEffect(() => {
    const container = host.current
    let canceled = false

    function insertFile(data: DataTransfer) {
      const image = Array.from(data.files).find((file) => file.type.startsWith('image/'))
      if (image) {
        onImage(image, (url, altText) =>
          editorRef.current?.exec('addImage', { imageUrl: url, altText }),
        )
        return true
      }
      return false
    }

    // Handle rich clipboard and drop data before the editor's legacy HTML import path.
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData
      if (!data?.types.includes('text/html')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!insertFile(data)) editorRef.current?.replaceSelection(data.getData('text/plain'))
    }

    function drop(event: DragEvent) {
      const data = event.dataTransfer
      if (!data?.types.includes('text/html')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      insertFile(data)
    }

    container?.addEventListener('paste', paste, true)
    container?.addEventListener('drop', drop, true)
    void import('@toast-ui/editor')
      .then(async ({ default: ToastEditor }) => {
        if (locale === 'ko') await import('@toast-ui/editor/dist/i18n/ko-kr')
        if (canceled || !host.current) return
        const theme = document.documentElement.dataset.theme
        const dark =
          theme === 'dark' || (!theme && matchMedia('(prefers-color-scheme: dark)').matches)
        editorRef.current = new ToastEditor({
          el: host.current,
          height: post ? '420px' : '220px',
          initialEditType: post ? 'markdown' : 'wysiwyg',
          previewStyle: 'tab',
          language: locale === 'ko' ? 'ko-KR' : 'en-US',
          usageStatistics: false,
          theme: dark ? 'dark' : 'light',
          autofocus: false,
          customHTMLSanitizer: (html) =>
            DOMPurify.sanitize(html, {
              USE_PROFILES: { html: true },
              ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
            }),
          toolbarItems: post
            ? [
                ['heading', 'bold', 'italic', 'strike'],
                ['quote', 'ul', 'ol'],
                ['link', 'image', 'code', 'codeblock'],
              ]
            : [
                ['bold', 'italic'],
                ['ul', 'ol'],
                ['link', 'image', 'code'],
              ],
          hooks: { addImageBlobHook: onImage },
        })
        for (const element of host.current.querySelectorAll('[contenteditable="true"]')) {
          element.setAttribute('role', 'textbox')
          element.setAttribute('aria-labelledby', labelId)
          element.setAttribute('aria-describedby', hintId)
          element.setAttribute('aria-multiline', 'true')
        }
      })
      .catch(() => {
        if (!canceled) setFailed(true)
      })
    return () => {
      canceled = true
      container?.removeEventListener('paste', paste, true)
      container?.removeEventListener('drop', drop, true)
      editorRef.current?.destroy()
      editorRef.current = null
    }
  }, [editorRef, hintId, labelId, locale, onImage, post])

  return (
    <div className="w-full min-w-0 space-y-1">
      <div id={labelId} className="text-primary text-sm font-medium">
        {label}
      </div>
      {failed ? (
        <textarea
          aria-labelledby={labelId}
          name="body"
          className="bg-surface border-border-default w-full rounded-lg border p-3"
          aria-describedby={hintId}
          rows={post ? 8 : 4}
        />
      ) : (
        <div ref={host} className="w-full min-w-0 overflow-x-auto" />
      )}
    </div>
  )
}
