'use client'

import { useRouter } from 'next/navigation'
import { useOptimistic, useTransition } from 'react'

import type { PostSort } from '@/lib/discussion'

export function CommunitySortSelect({
  label,
  options,
  sort,
}: {
  label: string
  options: ReadonlyArray<readonly [PostSort, string]>
  sort: PostSort
}) {
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [selectedSort, setSelectedSort] = useOptimistic<PostSort>(sort)

  return (
    <label className="text-muted flex flex-wrap items-center gap-2 self-start text-sm font-medium">
      {label}
      <select
        className="bg-surface border-border-default text-primary min-h-11 rounded-lg border px-3 py-2 text-base sm:text-sm"
        value={selectedSort}
        onChange={(event) => {
          const nextSort = event.currentTarget.value as PostSort
          startTransition(() => {
            setSelectedSort(nextSort)
            router.push(`/community?sort=${nextSort}#discussion`)
          })
        }}
      >
        {options.map(([value, optionLabel]) => (
          <option key={value} value={value}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  )
}
