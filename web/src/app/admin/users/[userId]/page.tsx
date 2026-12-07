import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { AdminUserStatus } from '@/components/AdminUserStatus'
import { Chip } from '@/components/Chip'
import { DataTable, type Column } from '@/components/DataTable'
import { EmptyState } from '@/components/EmptyState'
import { RowAction } from '@/components/form/RowAction'
import { SelectAction } from '@/components/form/SelectAction'
import { Forbidden } from '@/components/Forbidden'
import { PageHeader } from '@/components/PageHeader'
import {
  revokeUserSessions,
  revokeUserTokens,
  sendPasswordReset,
  updateUser,
} from '@/lib/actions/admin'
import { param, positiveInt, usersListPath } from '@/lib/admin-query'
import { getAdminViewer } from '@/lib/admin-viewer'
import { apiGet } from '@/lib/api/client'
import { isNotFound } from '@/lib/api/errors'
import type { AdminUserOverview, AuditEntry, Role, UserStatus } from '@/lib/api/types'
import { formatDate, formatDateTime, formatMinutes } from '@/lib/format'

import { SectionLinks } from '../../SectionLinks'

import styles from '@/app/admin/admin.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('userTitle') }
}

const ROLES: Role[] = ['learner', 'author', 'admin']
const ASSIGNABLE_STATUS: UserStatus[] = ['active', 'disabled']

type Session = AdminUserOverview['sessions'][number]
type Token = AdminUserOverview['tokens'][number]
type Identity = AdminUserOverview['identities'][number]

interface Params {
  params: Promise<{ userId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * One account for an operator — `GET /admin/users/{id}/overview` (P3-1).
 *
 * Everything needed to answer "what is going on with this account" is on one page, next to
 * the actions that fix it. Each action is checked by the API, is audited, and asks first.
 */
export default async function AdminUserPage({ params, searchParams }: Params) {
  const [t, tRole, tStatus, locale, { userId }, query] = await Promise.all([
    getTranslations('admin'),
    getTranslations('role'),
    getTranslations('userStatus'),
    getLocale(),
    params,
    searchParams,
  ])
  const me = await getAdminViewer()
  if (!me) return <Forbidden />
  const id = positiveInt(userId)
  const data = id
    ? await apiGet(
        `/api/v1/admin/users/${id}/overview` as '/api/v1/admin/users/{user_id}/overview',
      ).catch((error: unknown) => {
        if (isNotFound(error)) return null
        throw error
      })
    : null
  const back = (
    <Link
      href={usersListPath(param(query.list))}
      className="text-ui-accent-foreground underline underline-offset-2"
    >
      {t('backToUsers')}
    </Link>
  )

  if (!data) {
    return (
      <>
        <PageHeader compact title={t('userTitle')} eyebrow={back} />
        <EmptyState title={t('userNotFound')} />
      </>
    )
  }

  const { user, learning } = data
  const hidden = { userId: String(user.id) }
  const isSelf = me?.id === user.id
  // Spelled out rather than built from the value, so the catalogue check can see each key.
  const verification = {
    verified: t('verification_verified'),
    pending: t('verification_pending'),
    unavailable: t('verification_unavailable'),
  }[user.email_verification]

  const profile: Array<[string, React.ReactNode]> = [
    [t('fieldEmail'), user.email],
    [t('fieldName'), user.display_name || '—'],
    [t('fieldId'), `#${user.id}`],
    [t('fieldVerification'), verification],
    [t('fieldPassword'), user.has_password ? t('hasPassword') : t('noPassword')],
    [t('fieldCreated'), formatDate(user.created_at, locale)],
    [t('fieldUpdated'), formatDateTime(user.updated_at, locale)],
    [t('fieldFailedLogins'), t('failedLoginsValue', { count: data.failed_logins_24h })],
  ]

  const sessionColumns: ReadonlyArray<Column<Session>> = [
    {
      key: 'device',
      header: t('colDevice'),
      cell: (row) => <span className="text-sm">{row.user_agent ?? '—'}</span>,
    },
    { key: 'ip', header: t('colIp'), cell: (row) => row.ip ?? '—' },
    {
      key: 'seen',
      header: t('colLastSeen'),
      cell: (row) => formatDateTime(row.last_seen_at, locale),
    },
    {
      key: 'expires',
      header: t('colExpires'),
      cell: (row) => formatDate(row.expires_at, locale),
      hideOnMobile: true,
    },
  ]
  const tokenColumns: ReadonlyArray<Column<Token>> = [
    {
      key: 'name',
      header: t('colTokenName'),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-medium">{row.name}</span>
          <code className="text-ui-muted-foreground font-mono text-xs">{row.prefix}…</code>
        </span>
      ),
    },
    {
      key: 'scopes',
      header: t('colScopes'),
      cell: (row) => <code className="font-mono text-xs">{row.scopes.join(', ')}</code>,
    },
    {
      key: 'used',
      header: t('colLastUsed'),
      cell: (row) => (row.last_used_at ? formatDateTime(row.last_used_at, locale) : t('never')),
    },
    {
      key: 'expires',
      header: t('colExpires'),
      cell: (row) => (row.expires_at ? formatDate(row.expires_at, locale) : t('noExpiry')),
      hideOnMobile: true,
    },
  ]
  const identityColumns: ReadonlyArray<Column<Identity>> = [
    { key: 'provider', header: t('colProvider'), cell: (row) => row.provider },
    { key: 'email', header: t('fieldEmail'), cell: (row) => row.email ?? '—' },
    {
      key: 'linked',
      header: t('colLinked'),
      cell: (row) => formatDate(row.linked_at, locale),
    },
  ]
  const auditColumns: ReadonlyArray<Column<AuditEntry>> = [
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
      cell: (row) => row.actor_email ?? t('system'),
    },
    { key: 'ip', header: t('colIp'), cell: (row) => row.actor_ip ?? '—', hideOnMobile: true },
  ]

  return (
    <>
      <PageHeader
        compact
        title={user.display_name || user.email}
        actions={
          <>
            <Chip tone={user.role === 'learner' ? 'neutral' : 'accent'}>{tRole(user.role)}</Chip>
            <AdminUserStatus status={user.status} label={tStatus(user.status)} />
          </>
        }
      />

      <SectionLinks
        label={t('userSections')}
        sections={[
          ['profile-heading', t('secProfile')],
          ['access-heading', t('secAccess')],
          ['sessions-heading', t('secSessions')],
          ['tokens-heading', t('secTokens')],
          ['identities-heading', t('secIdentities')],
          ['user-audit-heading', t('secUserAudit')],
        ]}
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section aria-labelledby="profile-heading" className={`${styles.panel} ${styles.inset}`}>
          <h2 id="profile-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
            {t('secProfile')}
          </h2>
          <dl className="flex flex-col">
            {profile.map(([label, value]) => (
              <div
                key={label}
                className="border-ui-border grid grid-cols-[minmax(6rem,2fr)_minmax(0,3fr)] gap-3 border-b py-2 text-sm last:border-b-0"
              >
                <dt className="text-ui-muted-foreground shrink-0">{label}</dt>
                <dd className="text-ui-foreground font-medium wrap-anywhere tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="flex min-w-0 flex-col gap-4">
          <div className={styles.panel}>
            <section aria-labelledby="access-heading" className={styles.inset}>
              <h2 id="access-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
                {t('secAccess')}
              </h2>
              {/* An admin cannot demote or disable themselves; the API refuses it. Offering
                the controls and refusing afterwards only invites the attempt (QA B-32). */}
              {isSelf ? (
                <p className="text-ui-muted-foreground text-xs">{t('actionsSelfNote')}</p>
              ) : (
                <SelectAction
                  action={updateUser}
                  hidden={hidden}
                  label={t('save')}
                  pendingLabel={t('saving')}
                  selects={[
                    {
                      name: 'role',
                      label: t('colRole'),
                      value: user.role,
                      options: ROLES.map((role) => ({ value: role, label: tRole(role) })),
                    },
                    ...(user.status === 'deleted'
                      ? []
                      : [
                          {
                            name: 'status',
                            label: t('colStatus'),
                            value: ASSIGNABLE_STATUS.includes(user.status) ? user.status : '',
                            options: [
                              ...(ASSIGNABLE_STATUS.includes(user.status)
                                ? []
                                : [{ value: '', label: tStatus(user.status) }]),
                              ...ASSIGNABLE_STATUS.map((status) => ({
                                value: status,
                                label: tStatus(status),
                              })),
                            ],
                          },
                        ]),
                  ]}
                />
              )}
            </section>

            <section
              aria-labelledby="actions-heading"
              className={`border-ui-border border-t ${styles.inset}`}
            >
              <h2 id="actions-heading" className={styles.sectionHeading}>
                {t('secActions')}
              </h2>
              <div className="flex flex-wrap items-start gap-3">
                <RowAction
                  action={revokeUserSessions}
                  hidden={hidden}
                  label={t('revokeSessions')}
                  pendingLabel={t('revoking')}
                  confirm={t('revokeConfirm')}
                  dialogCancel={t('cancelAction')}
                  destructive
                />
                <RowAction
                  action={revokeUserTokens}
                  hidden={hidden}
                  label={t('revokeTokens')}
                  pendingLabel={t('revokingTokens')}
                  confirm={t('revokeTokensConfirm')}
                  dialogCancel={t('cancelAction')}
                  destructive
                />
                {user.status === 'active' && user.email_verification !== 'unavailable' ? (
                  <RowAction
                    action={sendPasswordReset}
                    hidden={hidden}
                    label={t('sendReset')}
                    pendingLabel={t('sendingReset')}
                    confirm={t('sendResetConfirm')}
                    dialogCancel={t('cancelAction')}
                  />
                ) : null}
              </div>
              <p className="text-ui-muted-foreground mt-3 text-xs">
                {user.status !== 'active'
                  ? t('sendResetInactive')
                  : user.email_verification === 'unavailable'
                    ? t('sendResetUnavailable')
                    : t('sendResetHint')}
              </p>
            </section>
          </div>

          <section
            aria-labelledby="user-learning-heading"
            className={`${styles.panel} ${styles.inset}`}
          >
            <h2 id="user-learning-heading" className={styles.sectionHeading}>
              {t('secUserLearning')}
            </h2>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {(
                [
                  [t('learnDone'), learning.lessons_done.toLocaleString(locale)],
                  [t('learnInProgress'), learning.lessons_in_progress.toLocaleString(locale)],
                  [t('learnTime'), formatMinutes(learning.study_minutes, locale)],
                  [
                    t('learnLast'),
                    learning.last_activity_at
                      ? formatDateTime(learning.last_activity_at, locale)
                      : t('never'),
                  ],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-ui-muted-foreground text-xs">{label}</dt>
                  <dd className="text-ui-foreground font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      <section aria-labelledby="sessions-heading" className="border-ui-border mt-6 border-t pt-4">
        <h2 id="sessions-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
          {t('secSessions')}
        </h2>
        <DataTable
          compact
          caption={t('secSessions')}
          columns={sessionColumns}
          rows={data.sessions}
          rowKey={(row) => String(row.id)}
          empty={
            <p className={`text-ui-muted-foreground text-sm ${styles.panel} ${styles.inset}`}>
              {t('noSessions')}
            </p>
          }
        />
      </section>

      <section aria-labelledby="tokens-heading" className="mt-6">
        <h2 id="tokens-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
          {t('secTokens')}
        </h2>
        <DataTable
          compact
          caption={t('secTokens')}
          columns={tokenColumns}
          rows={data.tokens}
          rowKey={(row) => String(row.id)}
          empty={
            <p className={`text-ui-muted-foreground text-sm ${styles.panel} ${styles.inset}`}>
              {t('noTokens')}
            </p>
          }
        />
      </section>

      <section aria-labelledby="identities-heading" className="mt-6">
        <h2 id="identities-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
          {t('secIdentities')}
        </h2>
        <DataTable
          compact
          caption={t('secIdentities')}
          columns={identityColumns}
          rows={data.identities}
          rowKey={(row) => String(row.id)}
          empty={
            <p className={`text-ui-muted-foreground text-sm ${styles.panel} ${styles.inset}`}>
              {t('noIdentities')}
            </p>
          }
        />
      </section>

      <section aria-labelledby="user-audit-heading" className="mt-6">
        <h2 id="user-audit-heading" className={`${styles.sectionHeading} scroll-mt-24`}>
          {t('secUserAudit')}
        </h2>
        <DataTable
          compact
          caption={t('secUserAudit')}
          columns={auditColumns}
          rows={data.recent_audit}
          rowKey={(row) => String(row.id)}
          empty={
            <p className={`text-ui-muted-foreground text-sm ${styles.panel} ${styles.inset}`}>
              {t('noUserAudit')}
            </p>
          }
        />
        <p className="mt-3">
          <Link
            href={`/admin/audit?target_type=user&target_id=${user.id}`}
            className="text-ui-accent-foreground text-sm underline underline-offset-2"
          >
            {t('viewAllAudit')}
          </Link>
        </p>
      </section>
    </>
  )
}
