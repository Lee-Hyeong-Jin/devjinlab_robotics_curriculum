import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { AdminPagination } from '@/components/AdminPagination'
import { AdminUserStatus } from '@/components/AdminUserStatus'
import { ButtonLink, Button } from '@/components/Button'
import { Chip } from '@/components/Chip'
import { DataTable, type Column } from '@/components/DataTable'
import { FilterInput, FilterSelect } from '@/components/form/FilterControls'
import { Forbidden } from '@/components/Forbidden'
import { PageHeader } from '@/components/PageHeader'
import { oneOf, param, usersListQuery, validCursor, withQuery } from '@/lib/admin-query'
import { getAdminViewer } from '@/lib/admin-viewer'
import { apiGet } from '@/lib/api/client'
import type { AdminUser, Role, UserStatus } from '@/lib/api/types'
import { formatDate } from '@/lib/format'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('usersTitle') }
}

const ROLES: readonly Role[] = ['learner', 'author', 'admin']
const STATUSES: readonly UserStatus[] = ['active', 'disabled', 'pending_deletion', 'deleted']
const VERIFIED = ['true', 'false'] as const

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Admin users (Figma `23-221`) — `GET /admin/users` with search, filters and cursor paging.
 *
 * The table finds an account; changing it happens on the account's own page, where the
 * operator can see what they are about to change.
 */
export default async function AdminUsersPage({ searchParams }: Props) {
  if (!(await getAdminViewer())) return <Forbidden />
  const [t, tRole, tStatus, locale, params] = await Promise.all([
    getTranslations('admin'),
    getTranslations('role'),
    getTranslations('userStatus'),
    getLocale(),
    searchParams,
  ])
  const q = param(params.q)
  const role = oneOf(param(params.role), ROLES)
  const status = oneOf(param(params.status), STATUSES)
  const verified = oneOf(param(params.verified), VERIFIED)
  const filters = { q, role, status, verified }
  const cursor = param(params.cursor)
  const listQuery = usersListQuery({ ...filters, cursor })
  const invalidFilters = [
    Array.from(q ?? '').length > 200 ? t('searchLabel') : null,
    param(params.role) && !role ? t('filterRole') : null,
    param(params.status) && !status ? t('filterStatus') : null,
    param(params.verified) && !verified ? t('filterVerified') : null,
  ].filter((label): label is string => label !== null)
  const invalidCursor = !validCursor(cursor)
  const filtered = Object.values(filters).some((value) => value !== undefined)
  const page =
    invalidFilters.length || invalidCursor
      ? null
      : await apiGet('/api/v1/admin/users', {
          query: {
            ...filters,
            verified: verified === undefined ? undefined : verified === 'true',
            cursor,
            limit: 50,
          },
        })

  const any = { value: '', label: t('any') }
  const columns: ReadonlyArray<Column<AdminUser>> = [
    {
      key: 'user',
      header: t('colUser'),
      cell: (row) => (
        <Link
          href={withQuery(`/admin/users/${row.id}`, { list: listQuery })}
          className="group min-h-ui-control inline-flex max-w-full flex-col justify-center gap-0.5 py-0.5"
        >
          <span className="text-ui-accent-foreground font-semibold group-hover:underline group-focus-visible:underline">
            {row.display_name || row.email}
          </span>
          {row.display_name ? (
            <span className="text-ui-muted-foreground text-xs">{row.email}</span>
          ) : null}
        </Link>
      ),
    },
    {
      key: 'role',
      header: t('colRole'),
      cell: (row) => (
        <Chip tone={row.role === 'learner' ? 'neutral' : 'accent'}>{tRole(row.role)}</Chip>
      ),
    },
    {
      key: 'status',
      header: t('colStatus'),
      cell: (row) => <AdminUserStatus status={row.status} label={tStatus(row.status)} />,
    },
    {
      key: 'verified',
      header: t('colVerified'),
      cell: (row) =>
        row.email_verified ? (
          <span className="text-ui-muted-foreground">{t('verified')}</span>
        ) : row.email_verification === 'unavailable' ? (
          <span className="text-ui-muted-foreground">{t('verification_unavailable')}</span>
        ) : (
          <Chip tone="warning">{t('unverified')}</Chip>
        ),
    },
    {
      key: 'created',
      header: t('colCreated'),
      cell: (row) => formatDate(row.created_at, locale),
      hideOnMobile: true,
    },
  ]

  return (
    <>
      <PageHeader compact title={t('usersTitle')} subtitle={t('usersSubtitle')} />

      {invalidFilters.length ? (
        <p role="alert" className="text-ui-warning-foreground mb-3 text-sm">
          {t('usersInvalidFilters', { fields: invalidFilters.join(', ') })}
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
          aria-label={t('userFiltersLabel')}
          className="grid grid-cols-2 items-end gap-3 p-3 sm:grid-cols-3 sm:p-4 xl:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))_auto]"
        >
          <FilterInput
            className="col-span-2 sm:col-span-3 xl:col-span-1"
            label={t('searchLabel')}
            name="q"
            type="search"
            defaultValue={q ?? ''}
            placeholder={t('searchPlaceholder')}
            maxLength={200}
            autoComplete="off"
          />
          <FilterSelect
            label={t('filterRole')}
            name="role"
            value={role ?? ''}
            options={[any, ...ROLES.map((value) => ({ value, label: tRole(value) }))]}
          />
          <FilterSelect
            label={t('filterStatus')}
            name="status"
            value={status ?? ''}
            options={[any, ...STATUSES.map((value) => ({ value, label: tStatus(value) }))]}
          />
          <FilterSelect
            label={t('filterVerified')}
            name="verified"
            value={verified ?? ''}
            options={[
              any,
              { value: 'true', label: t('verifiedYes') },
              { value: 'false', label: t('verifiedNo') },
            ]}
          />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 sm:col-span-3 xl:col-span-1">
            <Button type="submit">{t('apply')}</Button>
            {filtered || invalidFilters.length > 0 || invalidCursor ? (
              <ButtonLink href="/admin/users" kind="secondary">
                {t('reset')}
              </ButtonLink>
            ) : null}
          </div>
        </form>

        {page ? (
          <>
            <p
              className="border-ui-border text-ui-foreground text-ui-label border-t px-3 py-2.5 font-medium tabular-nums sm:px-4"
              role="status"
            >
              {t('resultCount', { count: page.total })}
            </p>

            <DataTable
              compact
              embedded
              caption={t('usersTableCaption')}
              columns={columns}
              rows={page.items}
              rowKey={(row) => String(row.id)}
              empty={
                <p className="border-ui-border text-ui-muted-foreground text-ui-label border-t px-3 py-7 sm:px-4">
                  {filtered ? t('noUsersFiltered') : t('noUsers')}
                </p>
              }
            />

            {page.next_cursor ? (
              <AdminPagination
                href={withQuery('/admin/users', { ...filters, cursor: page.next_cursor })}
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
