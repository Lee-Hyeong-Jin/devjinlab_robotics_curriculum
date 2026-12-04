import Link from 'next/link'
import { getFormatter, getTranslations } from 'next-intl/server'

import { publishDiscussion, removeDiscussion } from '@/lib/actions/discussion'
import { apiGet } from '@/lib/api/client'
import { isUnauthorized } from '@/lib/api/errors'
import type { DiscussionEntry, DiscussionPage } from '@/lib/api/types'
import { getMe } from '@/lib/auth'
import { discussionPath, type DiscussionTarget } from '@/lib/discussion'
import { discussionPreview } from '@/lib/markdown/discussion-preview'
import { renderMarkdown } from '@/lib/markdown/render'

import { ButtonLink } from './Button'
import { Card } from './Card'
import { MarkdownBody } from './MarkdownBody'
import { DiscussionComposer, DiscussionDelete } from './DiscussionForms'

export async function DiscussionAuthor({ entry }: { entry: DiscussionEntry }) {
  const [t, format] = await Promise.all([getTranslations('discussion'), getFormatter()])
  return (
    <p className="text-muted text-sm">
      {entry.author?.trim() || t('member')} ·{' '}
      <time dateTime={entry.created_at}>
        {format.dateTime(new Date(entry.created_at), { dateStyle: 'medium', timeZone: 'UTC' })}
      </time>
    </p>
  )
}

function CommunityPostPreview({ entry }: { entry: DiscussionEntry }) {
  const { summary, thumbnail } = discussionPreview(entry.body)
  return (
    <Link
      href={`/community/${entry.id}`}
      className="group flex min-w-0 items-center justify-between gap-3 sm:gap-5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="text-accent line-clamp-2 font-semibold group-hover:underline">
          {entry.title}
        </h3>
        {summary ? <p className="text-muted line-clamp-2 text-sm">{summary}</p> : null}
      </div>
      {thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element -- HTTPS images are loaded directly from the post's source.
        <img
          src={thumbnail.src}
          alt={thumbnail.alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          width={112}
          height={84}
          className="bg-subtle border-border-default aspect-[4/3] h-auto w-20 shrink-0 rounded-lg border object-cover sm:w-28"
        />
      ) : null}
    </Link>
  )
}

export async function Discussion({
  target,
  returnPath,
  before,
}: {
  target: DiscussionTarget
  returnPath: string
  before?: number
}) {
  const [t, user] = await Promise.all([getTranslations('discussion'), getMe()])
  const board = target.kind === 'community'
  const login = `/login?next=${encodeURIComponent(returnPath)}`
  let page: DiscussionPage | undefined
  let loginRequired = false
  try {
    page = await apiGet(discussionPath(target), {
      query: { before },
      redirectOnUnauthorized: false,
    })
  } catch (error) {
    loginRequired = isUnauthorized(error)
  }

  return (
    <Card as="section" className="flex flex-col gap-4" aria-labelledby="discussion">
      <h2 id="discussion" className="text-primary scroll-mt-24 text-lg font-semibold">
        {board ? t('posts') : t('comments')}
      </h2>
      {!page ? (
        loginRequired ? (
          <ButtonLink href={login}>{t('signInToRead')}</ButtonLink>
        ) : (
          <p className="text-muted">{t('loadFailed')}</p>
        )
      ) : page.enabled === false ? (
        <p className="text-muted">{t('serverOnly')}</p>
      ) : (
        <>
          {user ? (
            <DiscussionComposer
              key={page.items?.[0]?.id ?? 'empty'}
              post={board}
              action={publishDiscussion.bind(null, target, returnPath)}
            />
          ) : (
            <ButtonLink href={login} kind="secondary" className="self-start">
              {t('signInToWrite')}
            </ButtonLink>
          )}
          {page.items?.length ? (
            <ul className="divide-border-default divide-y">
              {page.items.map((entry) => (
                <li
                  key={entry.id}
                  id={`discussion-entry-${entry.id}`}
                  className="scroll-mt-24 space-y-2 py-4 [overflow-wrap:anywhere]"
                >
                  {board ? (
                    <CommunityPostPreview entry={entry} />
                  ) : (
                    <>
                      <DiscussionAuthor entry={entry} />
                      <MarkdownBody>
                        {renderMarkdown(entry.body, { discussion: true, headingOffset: 3 }).content}
                      </MarkdownBody>
                      {entry.can_delete ? (
                        <DiscussionDelete
                          action={removeDiscussion.bind(null, entry.id, `${returnPath}#discussion`)}
                        />
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{board ? t('emptyPosts') : t('emptyComments')}</p>
          )}
          {before || page.next_before ? (
            <div className="flex flex-wrap gap-3">
              {before ? (
                <ButtonLink href={`${returnPath}#discussion`} kind="secondary">
                  {t('latest')}
                </ButtonLink>
              ) : null}
              {page.next_before ? (
                <ButtonLink
                  href={`${returnPath}?before=${page.next_before}#discussion`}
                  kind="secondary"
                >
                  {t('older')}
                </ButtonLink>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </Card>
  )
}
