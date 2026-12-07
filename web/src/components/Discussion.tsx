import Link from 'next/link'
import { getFormatter, getTranslations } from 'next-intl/server'

import { publishDiscussion, removeDiscussion } from '@/lib/actions/discussion'
import { apiGet } from '@/lib/api/client'
import { isUnauthorized } from '@/lib/api/errors'
import type { CommunityPostPage, DiscussionEntry, DiscussionPage } from '@/lib/api/types'
import { getMe } from '@/lib/auth'
import {
  discussionPath,
  type DiscussionTarget,
  type PostSort,
  type ProfilePostScope,
} from '@/lib/discussion'
import { discussionSummary } from '@/lib/markdown/discussion-preview'
import { renderMarkdown } from '@/lib/markdown/render'

import { ButtonLink } from './Button'
import { Card } from './Card'
import { CommunityMetric } from './CommunityIcon'
import { CommunityReactions } from './CommunityReactions'
import { CommunitySortSelect } from './CommunitySortSelect'
import { CommunityPagination } from './CommunityPagination'
import { MarkdownBody } from './MarkdownBody'
import { SaveCommunityPost } from './SaveCommunityPost'
import { DiscussionComposer, DiscussionDelete } from './DiscussionForms'

async function discussionAuthorName(entry: DiscussionEntry) {
  const t = await getTranslations('discussion')
  return (
    entry.author?.trim() ||
    (entry.author_id ? t('memberName', { id: entry.author_id }) : t('member'))
  )
}

export async function DiscussionAuthor({ entry }: { entry: DiscussionEntry }) {
  const [name, format] = await Promise.all([discussionAuthorName(entry), getFormatter()])
  return (
    <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
      {entry.author_id ? (
        <Link
          className="text-ui-foreground font-semibold hover:underline"
          href={`/community/members/${entry.author_id}`}
        >
          {name}
        </Link>
      ) : (
        <span className="text-ui-foreground font-semibold">{name}</span>
      )}
      <time className="text-ui-muted-foreground text-xs" dateTime={entry.created_at}>
        {format.dateTime(new Date(entry.created_at), { dateStyle: 'medium', timeZone: 'UTC' })}
      </time>
    </header>
  )
}

async function Comment({ entry, returnPath }: { entry: DiscussionEntry; returnPath: string }) {
  const name = await discussionAuthorName(entry)
  return (
    <article className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:gap-3">
      <span
        aria-hidden="true"
        className="bg-ui-accent text-ui-accent-foreground grid size-8 place-items-center rounded-full text-xs font-semibold sm:size-9"
      >
        {Array.from(name)[0]?.toUpperCase()}
      </span>
      <div className="min-w-0 space-y-2">
        <DiscussionAuthor entry={entry} />
        <MarkdownBody className="[&_th]:min-w-[5rem]">
          {renderMarkdown(entry.body, { discussion: true, headingOffset: 3 }).content}
        </MarkdownBody>
        {entry.can_delete ? (
          <DiscussionDelete
            action={removeDiscussion.bind(null, entry.id, `${returnPath}#discussion`)}
          />
        ) : null}
      </div>
    </article>
  )
}

export async function CommunityPostControls({
  entry,
  viewCount,
  signedIn,
  returnPath,
}: {
  entry: DiscussionEntry
  viewCount?: React.ReactNode
  signedIn: boolean
  returnPath: string
}) {
  const [t, format] = await Promise.all([getTranslations('discussion'), getFormatter()])
  const views = entry.view_count ?? 0
  const comments = entry.comment_count ?? 0
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="text-ui-muted-foreground flex items-center gap-4 text-sm tabular-nums">
        {viewCount ?? (
          <CommunityMetric
            icon="views"
            count={format.number(views)}
            label={t('viewCount', { count: views })}
          />
        )}
        <CommunityMetric
          icon="comments"
          count={format.number(comments)}
          label={t('commentCount', { count: comments })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <CommunityReactions
          postId={entry.id}
          likes={entry.like_count ?? 0}
          dislikes={entry.dislike_count ?? 0}
          liked={entry.liked ?? false}
          disliked={entry.disliked ?? false}
          signedIn={signedIn}
          returnPath={returnPath}
        />
        {signedIn ? <SaveCommunityPost postId={entry.id} saved={entry.saved ?? false} /> : null}
      </div>
    </div>
  )
}

function CommunityPostPreview({ entry }: { entry: DiscussionEntry }) {
  const summary = discussionSummary(entry.body)
  return (
    <Link href={`/community/${entry.id}`} className="group flex min-w-0 flex-col gap-1.5">
      <h3 className="text-ui-foreground group-hover:text-ui-accent-foreground line-clamp-2 text-base font-semibold tracking-tight group-hover:underline">
        {entry.title}
      </h3>
      {summary ? <p className="text-ui-muted-foreground line-clamp-2 text-sm">{summary}</p> : null}
    </Link>
  )
}

export async function Discussion({
  target,
  returnPath,
  before,
  postPage = 1,
  sort = 'latest',
  postScope,
}: {
  target: DiscussionTarget
  returnPath: string
  before?: number
  postPage?: number
  sort?: PostSort
  postScope?: ProfilePostScope
}) {
  const [t, user] = await Promise.all([getTranslations('discussion'), getMe()])
  const board = target.kind === 'community'
  const login = `/login?next=${encodeURIComponent(returnPath)}`
  let page: DiscussionPage | CommunityPostPage | undefined
  let loginRequired = false
  try {
    page = await apiGet(discussionPath(target), {
      query: board ? { page: postPage, sort, scope: postScope } : { before },
      redirectOnUnauthorized: false,
    })
  } catch (error) {
    loginRequired = isUnauthorized(error)
  }

  const sorts = [
    ['latest', t('sortLatest')],
    ['views', t('sortViews')],
    ['popular', t('sortPopular')],
    ['likes', t('sortLikes')],
    ['comments', t('sortComments')],
  ] as const
  const boardPage = page && 'total_pages' in page ? page : undefined

  return (
    <Card as="section" className="flex flex-col gap-4" aria-labelledby="discussion">
      <h2 id="discussion" className="text-ui-foreground scroll-mt-24 text-lg font-semibold">
        {board ? t('posts') : t('comments')}
      </h2>
      {!page ? (
        loginRequired ? (
          <ButtonLink href={login}>{t('signInToRead')}</ButtonLink>
        ) : (
          <p className="text-ui-muted-foreground">{t('loadFailed')}</p>
        )
      ) : page.enabled === false ? (
        <p className="text-ui-muted-foreground">{t('serverOnly')}</p>
      ) : (
        <>
          {!board &&
            (user ? (
              <DiscussionComposer
                key={page.items?.[0]?.id ?? 'empty'}
                post={false}
                action={publishDiscussion.bind(null, target, returnPath)}
              />
            ) : (
              <ButtonLink href={login} kind="secondary" className="self-start">
                {t('signInToWrite')}
              </ButtonLink>
            ))}
          {board && !postScope ? (
            <CommunitySortSelect label={t('sortPosts')} options={sorts} sort={sort} />
          ) : null}
          {page.items?.length ? (
            <ul className="divide-ui-border divide-y">
              {page.items.map((entry) => (
                <li
                  key={entry.id}
                  id={`discussion-entry-${entry.id}`}
                  className="scroll-mt-24 space-y-2 py-4 [overflow-wrap:anywhere]"
                >
                  {board ? (
                    <>
                      <CommunityPostPreview entry={entry} />
                      <CommunityPostControls
                        entry={entry}
                        signedIn={Boolean(user)}
                        returnPath={returnPath}
                      />
                    </>
                  ) : (
                    <Comment entry={entry} returnPath={returnPath} />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ui-muted-foreground">
              {board ? t('emptyPosts') : t('emptyComments')}
            </p>
          )}
          {boardPage ? (
            <CommunityPagination
              page={boardPage.page ?? 1}
              totalPages={boardPage.total_pages ?? 1}
              href={(number) =>
                postScope
                  ? `${returnPath}&page=${number}#discussion`
                  : `/community?sort=${sort}&page=${number}#discussion`
              }
            />
          ) : null}
          {!board && (before || page.next_before) ? (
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
