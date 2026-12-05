'use server'

import { revalidatePath } from 'next/cache'
import { getTranslations } from 'next-intl/server'

import { apiDelete, apiPost, apiPut } from '@/lib/api/client'
import type { DiscussionEntry, PostViewCount } from '@/lib/api/types'
import { discussionPath, type DiscussionActionState, type DiscussionTarget } from '@/lib/discussion'

import { toActionState } from './problem'
import type { ActionState } from './result'

export async function publishDiscussion(
  target: DiscussionTarget,
  returnPath: string,
  _previous: ActionState,
  form: FormData,
): Promise<DiscussionActionState> {
  const t = await getTranslations('discussion')
  const body = String(form.get('body') ?? '').trim()
  const title = String(form.get('title') ?? '').trim()
  if (!body || (target.kind === 'community' && !title)) return { error: t('required') }
  let entry: DiscussionEntry
  try {
    entry = await apiPost<DiscussionEntry>(discussionPath(target), {
      body,
      ...(target.kind === 'community' ? { title } : {}),
    })
  } catch (error) {
    return toActionState(error, t('saveFailed'))
  }
  revalidatePath(returnPath)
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
  revalidatePath('/community/members')
  revalidatePath(`/community/members/${memberId}`)
  return { message: following ? t('followed') : t('unfollowed') }
}
