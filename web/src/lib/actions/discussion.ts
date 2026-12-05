'use server'

import { revalidatePath } from 'next/cache'
import { getTranslations } from 'next-intl/server'

import { requireUser } from '@/lib/auth'
import { renderMarkdown } from '@/lib/markdown/render'
import { apiDelete, apiPost, apiPut } from '@/lib/api/client'
import type { DiscussionEntry, PostViewCount } from '@/lib/api/types'
import {
  DISCUSSION_IMAGE_COUNT,
  DISCUSSION_IMAGE_LIMIT,
  discussionPath,
  type DiscussionActionState,
  type DiscussionTarget,
} from '@/lib/discussion'

import { toActionState } from './problem'
import type { ActionState } from './result'

// Three image references must fit in the API's 400-character attachment allowance.
const ATTACHMENT_ALT_MAX_LENGTH = 72

export async function previewDiscussion(body: string) {
  await requireUser('/community/write')
  return renderMarkdown(body.slice(0, 4000), { discussion: true }).content
}

export async function publishDiscussion(
  target: DiscussionTarget,
  returnPath: string,
  _previous: ActionState,
  form: FormData,
): Promise<DiscussionActionState> {
  const t = await getTranslations('discussion')
  const draft = String(form.get('body') ?? '').trim()
  const title = String(form.get('title') ?? '').trim()
  const files = form
    .getAll('images')
    .filter((value): value is File => value instanceof File && value.size > 0)
  if (
    files.length > DISCUSSION_IMAGE_COUNT ||
    files.some((file) => file.size > DISCUSSION_IMAGE_LIMIT)
  ) {
    return { error: t('imageLimit') }
  }
  if ((!draft && files.length === 0) || (target.kind === 'community' && !title)) {
    return { error: t('required') }
  }
  const images = await Promise.all(
    files.map(async (file) => {
      const id = crypto.randomUUID()
      const alt = file.name.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, ATTACHMENT_ALT_MAX_LENGTH)
      return {
        markdown: `![${alt}](/discussion-media/${id})`,
        upload: { id, data: Buffer.from(await file.arrayBuffer()).toString('base64') },
      }
    }),
  )
  const attachments = images.map(({ markdown }) => markdown).join('\n\n')
  // Put post attachments before the draft so an open code fence cannot consume them.
  const sections = target.kind === 'community' ? [attachments, draft] : [draft, attachments]
  const body = sections.filter(Boolean).join('\n\n')
  let entry: DiscussionEntry
  try {
    entry = await apiPost<DiscussionEntry>(discussionPath(target), {
      body,
      images: images.map(({ upload }) => upload),
      ...(target.kind === 'community' ? { title } : {}),
    })
  } catch (error) {
    return toActionState(error, t('saveFailed'))
  }
  revalidatePath(returnPath)
  if (target.kind === 'community') revalidatePath('/profile')
  return {
    message: target.kind === 'community' ? t('postPublished') : t('commentPublished'),
    nextPath:
      target.kind === 'community'
        ? `/community/${entry.id}`
        : `${returnPath}#discussion-entry-${entry.id}`,
  }
}

export async function removeDiscussion(
  entryId: number,
  returnPath: string,
  _previous: ActionState,
): Promise<DiscussionActionState> {
  const t = await getTranslations('discussion')
  try {
    await apiDelete(`/api/v1/discussion/${entryId}`)
  } catch (error) {
    return toActionState(error, t('deleteFailed'))
  }
  revalidatePath(returnPath.split('#')[0] ?? returnPath)
  return { message: t('deleted'), nextPath: returnPath }
}

export async function recordDiscussionView(postId: number): Promise<number | null> {
  try {
    const result = await apiPost<PostViewCount>(
      `/api/v1/community/posts/${postId}/views`,
      undefined,
      { redirectOnUnauthorized: false },
    )
    return result.view_count
  } catch {
    return null
  }
}

export async function setDiscussionReaction(
  postId: number,
  reaction: 'like' | 'dislike',
  active: boolean,
): Promise<ActionState> {
  const t = await getTranslations('discussion')
  if (reaction !== 'like' && reaction !== 'dislike') return { error: t('reactionFailed') }
  const route = `/api/v1/community/posts/${postId}/${reaction}`
  try {
    if (active) await apiPut(route)
    else await apiDelete(route)
  } catch (error) {
    return toActionState(error, t('reactionFailed'))
  }
  revalidatePath('/community')
  revalidatePath('/profile')
  revalidatePath(`/community/${postId}`)
  return {
    message:
      reaction === 'like'
        ? active
          ? t('liked')
          : t('unliked')
        : active
          ? t('disliked')
          : t('undisliked'),
  }
}

export async function setCommunityFollow(
  memberId: number,
  following: boolean,
): Promise<ActionState> {
  const t = await getTranslations('discussion')
  const route = `/api/v1/community/members/${memberId}/follow`
  try {
    if (following) await apiPut(route)
    else await apiDelete(route)
  } catch (error) {
    return toActionState(error, t('reactionFailed'))
  }
  revalidatePath('/profile')
  revalidatePath(`/community/members/${memberId}`)
  return { message: following ? t('followed') : t('unfollowed') }
}

export async function setDiscussionSaved(postId: number, saved: boolean): Promise<ActionState> {
  const t = await getTranslations('discussion')
  const route = `/api/v1/community/posts/${postId}/saved`
  try {
    if (saved) await apiPut(route)
    else await apiDelete(route)
  } catch (error) {
    return toActionState(error, t('reactionFailed'))
  }
  revalidatePath('/profile')
  revalidatePath('/community')
  revalidatePath(`/community/${postId}`)
  return { message: saved ? t('postSaved') : t('postUnsaved') }
}
