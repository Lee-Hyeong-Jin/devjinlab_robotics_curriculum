'use server'

import { revalidatePath } from 'next/cache'
import { getTranslations } from 'next-intl/server'

import { apiDelete, apiPost, apiPut } from '@/lib/api/client'
import type { DiscussionEntry, PostViewCount } from '@/lib/api/types'
import {
  DISCUSSION_IMAGE_COUNT,
  DISCUSSION_IMAGE_ID,
  DISCUSSION_IMAGE_LIMIT,
  discussionPath,
  type DiscussionActionState,
  type DiscussionTarget,
} from '@/lib/discussion'

import { toActionState } from './problem'
import type { ActionState } from './result'

export async function publishDiscussion(
  target: DiscussionTarget,
  returnPath: string,
  _previous: ActionState,
  form: FormData,
): Promise<DiscussionActionState> {
  const t = await getTranslations('discussion')
  let body = String(form.get('body') ?? '').trim()
  const title = String(form.get('title') ?? '').trim()
  const files = form
    .getAll('images')
    .filter((value): value is File => value instanceof File && value.size > 0)
  const ids = form.getAll('imageIds')
  if (
    files.length > DISCUSSION_IMAGE_COUNT ||
    files.some((file) => file.size > DISCUSSION_IMAGE_LIMIT)
  ) {
    return { error: t('imageLimit') }
  }
  if ((!body && files.length === 0) || (target.kind === 'community' && !title)) {
    return { error: t('required') }
  }
  const images = await Promise.all(
    files.map(async (file, index) => {
      const requested = ids[index]
      const id =
        typeof requested === 'string' && DISCUSSION_IMAGE_ID.test(requested)
          ? requested
          : crypto.randomUUID()
      const path = `/discussion-media/${id}`
      if (!body.includes(path)) {
        const alt = file.name.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 80)
        body = `${body}\n\n![${alt}](${path})`.trim()
      }
      return { id, data: Buffer.from(await file.arrayBuffer()).toString('base64') }
    }),
  )
  let entry: DiscussionEntry
  try {
    entry = await apiPost<DiscussionEntry>(discussionPath(target), {
      body,
      images,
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
