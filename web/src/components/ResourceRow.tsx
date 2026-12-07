import type { Maybe, ResourceKind } from '@/lib/api/types'
import { hostnameOf } from '@/lib/format'
import { RESOURCE_KIND_TONE } from '@/lib/resource-kind'

import { Chip } from './Chip'

/** Figma `10-70`. A resource in the lesson sidebar or the resources table. */
export interface ResourceRowProps {
  title: string
  url?: Maybe<string>
  kind?: Maybe<ResourceKind>
  kindLabel?: Maybe<string>
  /** The "범위 메모" — which part of the book or course applies. */
  note?: Maybe<string>
  externalLabel: string
}

export function ResourceRow({
  title,
  url,
  kind,
  kindLabel,
  note,
  externalLabel,
}: ResourceRowProps) {
  const host = hostnameOf(url)
  return (
    <li className="border-ui-border flex flex-col gap-1 border-b py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        {kind && kindLabel ? <Chip tone={RESOURCE_KIND_TONE[kind]}>{kindLabel}</Chip> : null}
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ui-accent-foreground text-sm font-medium underline underline-offset-2"
          >
            {title}
            <span className="sr-only"> ({externalLabel})</span>
          </a>
        ) : (
          <span className="text-ui-foreground text-sm font-medium">{title}</span>
        )}
        {host ? <span className="text-ui-muted-foreground text-xs">{host}</span> : null}
      </div>
      {note ? <p className="text-ui-muted-foreground text-sm">{note}</p> : null}
    </li>
  )
}
