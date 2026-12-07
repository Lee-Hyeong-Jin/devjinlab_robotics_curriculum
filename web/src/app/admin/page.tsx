import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { Forbidden } from '@/components/Forbidden'
import { PageHeader } from '@/components/PageHeader'
import { StatTile } from '@/components/StatTile'
import { cx } from '@/lib/cx'
import { readAdminSection } from '@/lib/admin-read'
import { getAdminViewer } from '@/lib/admin-viewer'
import { apiGet } from '@/lib/api/client'
import type { AdminOverview, AuditEntry } from '@/lib/api/types'
import { formatDateTime, formatMinutes, formatPercent } from '@/lib/format'
import { serviceTimeZone, timeZoneLabel } from '@/lib/timezone'

import styles from '@/app/admin/admin.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('overviewTitle') }
}

interface Attention {
  key: string
  text: string
  href?: string
}

/** What an operator should look at first, derived from the overview numbers. */
function attentionItems(
  data: AdminOverview,
  t: Awaited<ReturnType<typeof getTranslations<'admin'>>>,
  monitoringAlerts: number,
  monitoringFailed: boolean,
): Attention[] {
  const items: Attention[] = []
  if (monitoringFailed) {
    items.push({
      key: 'monitoring-unavailable',
      text: t('monitoringUnavailable'),
      href: '/admin/monitoring',
    })
  }
  if (monitoringAlerts > 0) {
    items.push({
      key: 'monitoring',
      text: t('attentionMonitoring', { count: monitoringAlerts }),
      href: '/admin/monitoring',
    })
  }
  if (data.system.lesson_count === null) {
    items.push({ key: 'content', text: t('attentionContent') })
  }
  if (!data.system.mail_enabled) items.push({ key: 'mail', text: t('attentionNoMail') })
  if (data.security.logins_24h.failed > 0) {
    items.push({
      key: 'failed',
      text: t('attentionFailedLogins', { count: data.security.logins_24h.failed }),
      href: '/admin/audit?action=auth.login.failed',
    })
  }
  // Without mail nobody can verify an address, so an unverified account is not a finding.
  if (data.system.mail_enabled && data.users.unverified > 0) {
    items.push({
      key: 'unverified',
      text: t('attentionUnverified', {
        count: data.users.unverified,
        stale: data.users.stale_unverified,
      }),
      href: '/admin/users?verified=false&status=active',
    })
  }
  const disabled = data.users.by_status.disabled ?? 0
  if (disabled > 0) {
    items.push({
      key: 'disabled',
      text: t('attentionDisabled', { count: disabled }),
      href: '/admin/users?status=disabled',
    })
  }
  const pending = data.users.by_status.pending_deletion ?? 0
  if (pending > 0) {
    items.push({
      key: 'pending',
      text: t('attentionPendingDeletion', { count: pending }),
      href: '/admin/users?status=pending_deletion',
    })
  }
  return items
}

/** Admin overview — `GET /admin/overview` plus the latest admin actions (P3-1). */
export default async function AdminOverviewPage() {
  if (!(await getAdminViewer())) return <Forbidden />
  const [t, locale] = await Promise.all([getTranslations('admin'), getLocale()])
  const [data, recent, machine, traffic] = await Promise.all([
    apiGet('/api/v1/admin/overview'),
    // This query is limited to audit actions with the user. prefix.
    readAdminSection(apiGet('/api/v1/admin/audit', { query: { action: 'user.', limit: 8 } })),
    // Only their alerts are used here; the readings themselves are on the monitoring page.
    readAdminSection(apiGet('/api/v1/admin/monitoring/system'), true),
    readAdminSection(apiGet('/api/v1/admin/monitoring/traffic', { query: { range: '24h' } }), true),
  ])

  const { users, security, learning, system } = data
  const attempts = security.logins_24h.succeeded + security.logins_24h.failed
  const failRate = attempts > 0 ? security.logins_24h.failed / attempts : 0
  const attention = attentionItems(
    data,
    t,
    (machine.data?.alerts.length ?? 0) + (traffic.data?.alerts.length ?? 0),
    machine.status === 'failed' || traffic.status === 'failed',
  )
  const peak = Math.max(1, ...users.signups_daily.map((day) => day.count))
  const signupTotal = users.signups_daily.reduce((sum, day) => sum + day.count, 0)

  const systemRows: Array<[string, string]> = [
    [t('sysVersion'), system.version],
    [
      t('sysContent'),
      system.lesson_count === null
        ? t('sysContentFailed')
        : t('sysContentValue', {
            courses: system.course_count ?? 0,
            lessons: system.lesson_count,
          }),
    ],
    [t('sysMail'), system.mail_enabled ? t('on') : t('off')],
    [t('sysPublic'), system.public_content ? t('on') : t('off')],
    [t('sysSignup'), system.signup_open ? t('open') : t('closed')],
    [
      t('sysProviders'),
      system.auth_providers.length > 0 ? system.auth_providers.join(', ') : t('none'),
    ],
    [t('sysRetention'), t('sysRetentionValue', { days: system.audit_retention_days })],
  ]

  const recentColumns: ReadonlyArray<Column<AuditEntry>> = [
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
  ]

  return (
    <>
      <PageHeader
        compact
        title={t('overviewTitle')}
        subtitle={t('generatedAt', { time: formatDateTime(data.generated_at, locale) })}
        actions={
          <ButtonLink href="/admin/users" kind="secondary">
            {t('users')}
          </ButtonLink>
        }
      />

      <section
        aria-labelledby="attention-heading"
        className={cx(styles.panel, styles.inset, 'mb-5', attention.length > 0 && styles.attention)}
      >
        <h2 id="attention-heading" className={styles.sectionHeading}>
          {t('secAttention')}
        </h2>
        {attention.length === 0 ? (
          <p className="text-ui-muted-foreground text-sm">{t('attentionNone')}</p>
        ) : (
          <ul className="divide-ui-border divide-y">
            {attention.map((item) => (
              <li
                key={item.key}
                className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-sm"
              >
                <span className="text-ui-foreground">{item.text}</span>
                {item.href ? (
                  <Link
                    href={item.href}
                    className="text-ui-accent-foreground underline underline-offset-2"
                  >
                    {t('view')}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="accounts-heading" className="mb-6">
        <h2 id="accounts-heading" className={styles.sectionHeading}>
          {t('secAccounts')}
        </h2>
        <div className={styles.metrics}>
          <StatTile
            compact
            label={t('statUsers')}
            value={users.total.toLocaleString(locale)}
            hint={t('statUsersHint', { week: users.new_7d, month: users.new_30d })}
          />
          <StatTile
            compact
            label={t('statAdmins')}
            value={(users.by_role.admin ?? 0).toLocaleString(locale)}
            hint={t('statAuthors', { count: users.by_role.author ?? 0 })}
          />
          <StatTile
            compact
            label={t('statSessions')}
            value={security.active_sessions.toLocaleString(locale)}
          />
          <StatTile
            compact
            label={t('statLogins24h')}
            value={security.logins_24h.succeeded.toLocaleString(locale)}
            hint={`${t('statFailRate', { rate: formatPercent(failRate, locale) })} · ${t(
              'statLoginsHint',
              {
                failed: security.logins_24h.failed,
                weekOk: security.logins_7d.succeeded,
                weekFailed: security.logins_7d.failed,
              },
            )}`}
          />
        </div>
      </section>

      <section aria-labelledby="learning-heading" className="mb-6">
        <h2 id="learning-heading" className={styles.sectionHeading}>
          {t('secLearning', { days: learning.window_days })}
        </h2>
        <div className={`${styles.metrics} ${styles.threeColumns}`}>
          <StatTile
            compact
            label={t('statActiveLearners')}
            value={learning.active_learners.toLocaleString(locale)}
            hint={t('statActiveLearnersHint', { total: learning.learners_total })}
          />
          <StatTile
            compact
            label={t('statLessonsCompleted')}
            value={learning.lessons_completed.toLocaleString(locale)}
            hint={t('statLessonsCompletedHint', { total: learning.lessons_completed_total })}
          />
          <StatTile
            compact
            label={t('statStudyTime')}
            value={formatMinutes(learning.study_minutes, locale)}
          />
        </div>
      </section>

      <div className="mb-6 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <section aria-labelledby="signups-heading" className={`${styles.panel} ${styles.inset}`}>
          <h2 id="signups-heading" className={styles.sectionHeading}>
            {t('secSignups', { zone: timeZoneLabel(serviceTimeZone(), locale) })}
          </h2>
          <p className="text-ui-muted-foreground mb-3 text-sm">
            {t('signupsTotal', { count: signupTotal })}
          </p>
          {/* A bar per day. The list is the accessible form of the same data: each item reads
              "date: count", so the chart needs no separate table. */}
          <ol aria-label={t('signupsChartLabel')} className="flex h-28 items-end gap-1">
            {users.signups_daily.map((day) => (
              <li key={day.day} className="flex h-full flex-1 flex-col justify-end">
                <span className="sr-only">
                  {t('signupsDay', { day: day.day, count: day.count })}
                </span>
                <span
                  aria-hidden="true"
                  title={t('signupsDay', { day: day.day, count: day.count })}
                  className={day.count > 0 ? 'bg-ui-primary rounded-t' : 'bg-track rounded-t'}
                  style={{ height: `${Math.max(4, Math.round((day.count / peak) * 100))}%` }}
                />
              </li>
            ))}
          </ol>
          <p
            className="text-ui-muted-foreground mt-2 flex justify-between text-xs"
            aria-hidden="true"
          >
            <span>{users.signups_daily[0]?.day}</span>
            <span>{users.signups_daily[users.signups_daily.length - 1]?.day}</span>
          </p>
        </section>

        <section aria-labelledby="system-heading" className={`${styles.panel} ${styles.inset}`}>
          <h2 id="system-heading" className={styles.sectionHeading}>
            {t('secSystem')}
          </h2>
          <dl className="flex flex-col">
            {systemRows.map(([label, value]) => (
              <div
                key={label}
                className="border-ui-border flex justify-between gap-4 border-b py-2 text-sm last:border-b-0"
              >
                <dt className="text-ui-muted-foreground">{label}</dt>
                <dd className="text-ui-foreground text-right font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section aria-labelledby="recent-heading">
        <h2 id="recent-heading" className={styles.sectionHeading}>
          {t('secRecent')}
        </h2>
        {recent.data ? (
          <DataTable
            compact
            caption={t('secRecent')}
            columns={recentColumns}
            rows={recent.data.items}
            rowKey={(row) => String(row.id)}
            empty={<p className="text-ui-muted-foreground text-sm">{t('noAudit')}</p>}
          />
        ) : (
          <p className="text-ui-muted-foreground text-sm" role="status">
            {t('recentUnavailable')}
          </p>
        )}
      </section>
    </>
  )
}
