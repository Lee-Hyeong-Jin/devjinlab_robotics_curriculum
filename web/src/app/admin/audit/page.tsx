import type { Metadata } from 'next'
import Link from 'next/link'
import { AdminPagination } from '@/components/AdminPagination'
import { getLocale, getTranslations } from 'next-intl/server'

import { Button, ButtonLink } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { FilterInput } from '@/components/form/FilterControls'
import { Forbidden } from '@/components/Forbidden'
import { PageHeader } from '@/components/PageHeader'
import { dayToInstant, param, positiveInt, validCursor, withQuery } from '@/lib/admin-query'
import { getAdminViewer } from '@/lib/admin-viewer'
import { apiGet } from '@/lib/api/client'
import type { AuditEntry } from '@/lib/api/types'
import { formatDateTime } from '@/lib/format'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('auditTitle') }
}

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** `key=value; key=value` for the detail column; long values wrap, nothing is hidden. */
function detailText(detail: AuditEntry['detail']): string {
  return Object.entries(detail)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`)
    .join('; ')
}

/**
 * Admin audit log — `GET /admin/audit` with filters, cursor paging and a CSV export (P3-1).
 *
 * The date inputs are whole days in the service's time zone (KST by default); `to` includes
 * the day picked.
 */
export default async function AdminAuditPage({ searchParams }: Props) {
  if (!(await getAdminViewer())) return <Forbidden />
  const [t, locale, params] = await Promise.all([
    getTranslations('admin'),
    getLocale(),
    searchParams,
  ])
  const action = param(params.action)
  const actorInput = param(params.actor_user_id)
  const actor = positiveInt(actorInput)
  const targetType = param(params.target_type)
  const targetId = param(params.target_id)
  const from = param(params.from)
  const to = param(params.to)
  const since = dayToInstant(from)
  const until = dayToInstant(to, true)

  // Keep the form's values so an operator can correct a filter without starting over.
  const shown = {
    action,
    actor_user_id: actorInput,
    target_type: targetType,
    target_id: targetId,
    from,
    to,
  }
  const apiFilters = {
    action,
    actor_user_id: actor === undefined ? undefined : String(actor),
    target_type: targetType,
    target_id: targetId,
    since,
    until,
  }
  const filtered = Object.values(shown).some((value) => value !== undefined)
  const cursor = param(params.cursor)
  const invalidCursor = !validCursor(cursor)
  const invalidFilters = [
    Array.from(action ?? '').length > 100 ? t('filterAction') : null,
    Array.from(targetType ?? '').length > 50 || Array.from(targetId ?? '').length > 100
      ? t('colTarget')
      : null,
    actorInput && actor === undefined ? t('filterActor') : null,
    from && !since ? t('filterSince') : null,
    to && !until ? t('filterUntil') : null,
  ].filter((label): label is string => label !== null)
  const reversedDates = Boolean(from && to && since && until && from > to)
  const page =
    invalidFilters.length === 0 && !reversedDates && !invalidCursor
      ? await apiGet('/api/v1/admin/audit', {
          query: { ...apiFilters, actor_user_id: actor, cursor, limit: 100 },
        })
      : null

  const columns: ReadonlyArray<Column<AuditEntry>> = [
    {
      key: 'at',
      header: t('colAt'),
      cell: (row) => <span className="whitespace-nowrap">{formatDateTime(row.at, locale)}</span>,
    },
    {
      key: 'action',
      header: t('colAction'),
      cell: (row) => <code className="font-mono text-xs">{row.action}</code>,
    },
    {
      key: 'actor',
      header: t('colActor'),
      cell: (row) =>
        row.actor_user_id === null ? (
          <span className="text-ui-muted-foreground">{t('system')}</span>
        ) : (
          <Link
            href={`/admin/users/${row.actor_user_id}`}
            className="text-ui-accent-foreground underline underline-offset-2"
          >
            {row.actor_email ?? `#${row.actor_user_id}`}
          </Link>
        ),
    },
    {
      key: 'target',
      header: t('colTarget'),
      cell: (row) =>
        row.target_type === 'user' && row.target_id ? (
          <Link
            href={`/admin/users/${encodeURIComponent(row.target_id)}`}
            className="text-ui-accent-foreground font-mono text-xs underline underline-offset-2"
          >
            user:{row.target_id}
          </Link>
        ) : row.target_type ? (
          <span className="text-ui-muted-foreground font-mono text-xs">
            {row.target_type}
            {row.target_id ? `:${row.target_id}` : ''}
          </span>
        ) : (
          '—'
        ),
    },
    {
      key: 'detail',
      header: t('colDetail'),
      cell: (row) => (
        <span className="text-ui-muted-foreground font-mono text-xs">
          {detailText(row.detail) || '—'}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      key: 'ip',
      header: t('colIp'),
      cell: (row) => <code className="text-xs whitespace-nowrap">{row.actor_ip ?? '—'}</code>,
      hideOnMobile: true,
    },
  ]

  return (
    <>
      <PageHeader compact title={t('auditTitle')} subtitle={t('auditSubtitle')} />
      {invalidFilters.length > 0 ? (
        <p role="alert" className="text-ui-warning-foreground mb-3 text-sm">
          {t('auditInvalidFilters', { fields: invalidFilters.join(', ') })}
        </p>
      ) : null}
      {reversedDates ? (
        <p role="alert" className="text-ui-warning-foreground mb-3 text-sm">
          {t('auditReversedDates')}
        </p>
      ) : null}

      {invalidCursor ? (
        <p role="alert" className="text-ui-warning-foreground mb-3 text-sm">
          {t('invalidCursor')}
        </p>
      ) : null}

      <div className="border-ui-border bg-ui-card rounded-ui-panel border">
        <form
          method="get"
          role="search"
          aria-label={t('filtersLabel')}
          className="grid grid-cols-2 items-end gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))_auto]"
        >
          <FilterInput
            className="col-span-2 xl:col-span-1"
            label={t('filterAction')}
            name="action"
            defaultValue={action ?? ''}
            placeholder={t('filterActionPlaceholder')}
            maxLength={100}
            autoComplete="off"
          />
          <FilterInput
            label={t('filterActor')}
            name="actor_user_id"
            inputMode="numeric"
            pattern="[0-9]*"
            defaultValue={shown.actor_user_id ?? ''}
          />
          <FilterInput
            label={t('filterSince')}
            name="from"
            type="date"
            defaultValue={shown.from ?? ''}
          />
          <FilterInput
            label={t('filterUntil')}
            name="to"
            type="date"
            defaultValue={shown.to ?? ''}
          />
          {/* A target filter arrives by link from a user's page; keep it across a new search. */}
          {targetType ? <input type="hidden" name="target_type" value={targetType} /> : null}
          {targetId ? <input type="hidden" name="target_id" value={targetId} /> : null}
          <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 xl:col-span-1">
            <Button type="submit">{t('apply')}</Button>
            {filtered || invalidCursor ? (
              <ButtonLink href="/admin/audit" kind="secondary">
                {t('reset')}
              </ButtonLink>
            ) : null}
          </div>
        </form>

        {targetType || targetId ? (
          <p className="text-ui-muted-foreground border-ui-border flex flex-wrap items-center gap-x-3 border-t px-3 py-2 text-sm sm:px-4">
            {t('auditTargetFilter', { target: [targetType, targetId].filter(Boolean).join(' / ') })}
            <Link
              href={withQuery('/admin/audit', {
                ...shown,
                target_type: undefined,
                target_id: undefined,
              })}
              className="text-ui-accent-foreground underline underline-offset-2"
            >
              {t('auditClearTarget')}
            </Link>
          </p>
        ) : null}
        {page ? (
          <>
            <p className="border-ui-border flex flex-wrap items-baseline gap-x-3 border-t px-3 text-sm sm:px-4">
              {/* A plain anchor, not a client-side link: the response is a file download. */}
              <a
                href={withQuery('/admin/audit/export', apiFilters)}
                className="text-ui-accent-foreground inline-flex min-h-11 items-center font-medium underline underline-offset-4"
              >
                {t('exportCsv')}
              </a>
              <span className="text-ui-muted-foreground">{t('exportHint')}</span>
            </p>

            <DataTable
              compact
              embedded
              caption={t('auditTableCaption')}
              tableClassName="md:min-w-[48rem]"
              columns={columns}
              rows={page.items}
              rowKey={(row) => String(row.id)}
              empty={
                <p className="border-ui-border text-ui-muted-foreground border-t px-3 py-7 text-sm sm:px-4">
                  {filtered ? t('noAuditFiltered') : t('noAudit')}
                </p>
              }
            />

            {page.next_cursor ? (
              <AdminPagination
                href={withQuery('/admin/audit', { ...shown, cursor: page.next_cursor })}
                label={t('more')}
                navigationLabel={t('paginationLabel')}
                embedded
              />
            ) : null}
          </>
        ) : null}
      </div>
    </>
  )
}
