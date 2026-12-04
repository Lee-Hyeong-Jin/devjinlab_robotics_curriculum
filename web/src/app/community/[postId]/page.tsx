import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { CommunityViewCount } from '@/components/CommunityViewCount'
import { Discussion, DiscussionAuthor, CommunityPostCounts } from '@/components/Discussion'
import { DiscussionDelete } from '@/components/DiscussionForms'
import { MarkdownBody } from '@/components/MarkdownBody'
import { PageHeader } from '@/components/PageHeader'
import { RowAction } from '@/components/form/RowAction'
import { removeDiscussion, setDiscussionLike } from '@/lib/actions/discussion'
import { apiGet } from '@/lib/api/client'
import { getMe } from '@/lib/auth'
import { isNotFound } from '@/lib/api/errors'
import { discussionCursor } from '@/lib/discussion'
import { renderMarkdown } from '@/lib/markdown/render'

interface Props {
  params: Promise<{ postId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}

export default async function CommunityPostPage({ params, searchParams }: Props) {
  const [{ postId }, { before }, t, user] = await Promise.all([
    params,
    searchParams,
    getTranslations('discussion'),
    getMe(),
  ])
  if (discussionCursor(postId) === undefined) notFound()
  const path = `/community/${postId}`
  const post = await apiGet(
    `/api/v1/community/posts/${postId}` as '/api/v1/community/posts/{post_id}',
  ).catch((error: unknown) => {
    if (isNotFound(error)) notFound()
    throw error
  })

  return (
    <>
      <PageHeader
        title={post.title ?? t('title')}
        eyebrow={
          <ButtonLink href="/community" kind="secondary">
            {t('back')}
          </ButtonLink>
        }
      />
      <div className="flex flex-col gap-6">
        <Card as="article" className="space-y-4 [overflow-wrap:anywhere]">
          <DiscussionAuthor entry={post} />
          <CommunityPostCounts
            entry={post}
            viewCount={
              <CommunityViewCount key={post.id} postId={post.id} count={post.view_count ?? 0} />
            }
          />
          {user ? (
            <RowAction
              action={setDiscussionLike.bind(null, post.id, !post.liked)}
              hidden={{}}
              label={post.liked ? t('unlike') : t('like')}
              pendingLabel={t('saving')}
            />
          ) : (
            <ButtonLink href={`/login?next=${encodeURIComponent(path)}`} kind="secondary">
              {t('signInToLike')}
            </ButtonLink>
          )}
          <MarkdownBody>{renderMarkdown(post.body, { discussion: true }).content}</MarkdownBody>
          {post.can_delete ? (
            <DiscussionDelete post action={removeDiscussion.bind(null, post.id, '/community')} />
          ) : null}
        </Card>
        <Discussion
          target={{ kind: 'replies', postId }}
          returnPath={path}
          before={discussionCursor(before)}
        />
      </div>
    </>
  )
}
