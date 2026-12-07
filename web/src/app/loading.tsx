import { getTranslations } from 'next-intl/server'

/**
 * Route-level loading state. Pages are server-rendered on demand, so this is
 * what a reader sees while the API answers. `role="status"` announces it once
 * rather than on every skeleton block.
 */
export default async function Loading() {
  const t = await getTranslations('app')
  return (
    <div role="status" className="text-ui-muted-foreground flex flex-col gap-3 py-1 text-sm">
      <span>{t('loading')}</span>
      <div
        aria-hidden="true"
        className="bg-ui-secondary h-1 w-full max-w-64 overflow-hidden rounded"
      >
        <div className="bg-ui-primary h-full w-1/3 rounded motion-safe:animate-pulse" />
      </div>
    </div>
  )
}
