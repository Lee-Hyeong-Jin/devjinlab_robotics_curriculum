import { cx } from '@/lib/cx'

type Icon = 'views' | 'comments' | 'image' | 'like' | 'dislike'

export function CommunityIcon({ icon, active = false }: { icon: Icon; active?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cx('size-[18px] shrink-0', icon === 'dislike' && 'rotate-180')}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icon === 'views' ? (
        <>
          <path d="M2.5 12S6 6.5 12 6.5s9.5 5.5 9.5 5.5-3.5 5.5-9.5 5.5S2.5 12 2.5 12Z" />
          <circle cx="12" cy="12" r="2.3" />
        </>
      ) : icon === 'comments' ? (
        <path d="M20.5 11.4a7.8 7.8 0 0 1-7.8 7.7 8.7 8.7 0 0 1-3.3-.6L4 20l1.4-4.5a7.5 7.5 0 0 1-.9-3.7 7.9 7.9 0 0 1 8-7.8 7.9 7.9 0 0 1 8 7.4Z" />
      ) : icon === 'image' ? (
        <>
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m4 18 5-5 3 3 4-5 5 5" />
        </>
      ) : (
        <path
          fill={active ? 'currentColor' : 'none'}
          d="M8 10v10H4.6a1.1 1.1 0 0 1-1.1-1.1v-7.8A1.1 1.1 0 0 1 4.6 10H8Zm0 0 4-6.1a1.8 1.8 0 0 1 2.9 1.9L14 9h4.9a1.9 1.9 0 0 1 1.9 2.2l-1 6.8a2.4 2.4 0 0 1-2.4 2H8"
        />
      )}
    </svg>
  )
}

export function CommunityMetric({
  icon,
  count,
  label,
}: {
  icon: 'views' | 'comments'
  count: string
  label: string
}) {
  return (
    <span className="inline-flex items-center gap-1.5" title={label}>
      <CommunityIcon icon={icon} />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}
