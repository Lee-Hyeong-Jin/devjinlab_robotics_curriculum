import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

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

import styles from '@/app/admin/admin.module.css'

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
          className="flex flex-col"
        >
          <span className="text-accent inline-flex min-h-11 items-center font-medium underline underline-offset-4">
            {row.display_name || row.email}
          </span>
          {row.display_name ? <span className="text-muted text-xs">{row.email}</span> : null}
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
      cell: (row) => (
        <Chip tone={row.status === 'active' ? 'success' : 'warning'}>{tStatus(row.status)}</Chip>
      ),
    },
    {
      key: 'verified',
      header: t('colVerified'),
      cell: (row) =>
        row.email_verified ? (
          <span className="text-muted">{t('verified')}</span>
        ) : row.email_verification === 'unavailable' ? (
          <span className="text-muted">{t('verification_unavailable')}</span>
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
        <p role="alert" className="text-warning mb-3 text-sm">
          {t('usersInvalidFilters', { fields: invalidFilters.join(', ') })}
        </p>
      ) : null}
      {invalidCursor ? (
        <p role="alert" className="text-warning mb-3 text-sm">
          {t('invalidCursor')}
        </p>
      ) : null}

      <form
        method="get"
        role="search"
        aria-label={t('userFiltersLabel')}
        className={styles.filters}
      >
        <FilterInput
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
        <div className={`flex flex-wrap items-center gap-2 ${styles.filterActions}`}>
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
          <p className="text-muted my-3 text-sm tabular-nums" role="status">
            {t('resultCount', { count: page.total })}
          </p>

          <DataTable
            compact
            caption={t('usersTableCaption')}
            columns={columns}
            rows={page.items}
            rowKey={(row) => String(row.id)}
            empty={
              <p className={`text-muted text-sm ${styles.panel} ${styles.inset}`}>
                {filtered ? t('noUsersFiltered') : t('noUsers')}
              </p>
            }
          />

          {page.next_cursor ? (
            <p className="mt-3 flex justify-end">
              <Link
                href={withQuery('/admin/users', { ...filters, cursor: page.next_cursor })}
                className="text-accent inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
              >
                {t('more')}
              </Link>
            </p>
          ) : null}
        </>
      ) : null}
    </>
  )
}
