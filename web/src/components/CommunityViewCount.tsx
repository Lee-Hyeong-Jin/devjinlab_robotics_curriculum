'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

import { recordDiscussionView } from '@/lib/actions/discussion'

export function CommunityViewCount({ postId, count }: { postId: number; count: number }) {
  const t = useTranslations('discussion')
  const [recorded, setRecorded] = useState<number | null>(null)

  useEffect(() => {
    const key = `rc:community-view:${postId}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {
      // The count still works when browser storage is disabled.
    }
    void recordDiscussionView(postId).then((result) => {
      if (result !== null) setRecorded(result)
      else {
        try {
          sessionStorage.removeItem(key)
        } catch {
          // There may be no writable storage.
        }
      }
    })
  }, [postId])

  return <span>{t('viewCount', { count: Math.max(count, recorded ?? 0) })}</span>
}
