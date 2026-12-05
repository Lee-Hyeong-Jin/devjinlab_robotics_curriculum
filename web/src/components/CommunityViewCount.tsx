'use client'

import { useEffect, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'

import { recordDiscussionView } from '@/lib/actions/discussion'

import { CommunityMetric } from './CommunityIcon'

export function CommunityViewCount({ postId, count }: { postId: number; count: number }) {
  const t = useTranslations('discussion')
  const format = useFormatter()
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

  const total = Math.max(count, recorded ?? 0)
  return (
    <CommunityMetric
      icon="views"
      count={format.number(total)}
      label={t('viewCount', { count: total })}
    />
  )
}
