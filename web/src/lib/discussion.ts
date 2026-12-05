import type { ActionState } from '@/lib/actions/result'

export interface DiscussionActionState extends ActionState {
  nextPath?: string
}

export type DiscussionTarget =
  { kind: 'lesson'; lessonId: string } | { kind: 'community' } | { kind: 'replies'; postId: string }

export function discussionPath(target: DiscussionTarget) {
  switch (target.kind) {
    case 'lesson':
      return `/api/v1/lessons/${encodeURIComponent(target.lessonId)}/comments` as '/api/v1/lessons/{lesson_id}/comments'
    case 'community':
      return '/api/v1/community/posts'
    case 'replies':
      return `/api/v1/community/posts/${encodeURIComponent(target.postId)}/replies` as '/api/v1/community/posts/{post_id}/replies'
  }
}

export function discussionCursor(before: string | string[] | undefined): number | undefined {
  if (typeof before !== 'string' || !/^[1-9]\d*$/.test(before)) return undefined
  const value = Number(before)
  return Number.isSafeInteger(value) ? value : undefined
}

export const POST_SORTS = ['latest', 'views', 'popular', 'likes', 'comments'] as const
export type PostSort = (typeof POST_SORTS)[number]

export function postSort(value: string | string[] | undefined): PostSort {
  return POST_SORTS.find((sort) => sort === value) ?? 'latest'
}

export function discussionPage(value: string | string[] | undefined): number {
  return Math.min(1_000_000, discussionCursor(value) ?? 1)
}

export const DISCUSSION_IMAGE_LIMIT = 2 * 1024 * 1024
export const DISCUSSION_IMAGE_COUNT = 3
export const DISCUSSION_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const DISCUSSION_IMAGE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
export type ProfilePostScope = 'written' | 'liked' | 'saved'
