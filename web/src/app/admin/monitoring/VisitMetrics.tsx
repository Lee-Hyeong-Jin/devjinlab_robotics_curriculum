import Link from 'next/link'
import type { getTranslations } from 'next-intl/server'

import styles from '@/app/admin/admin.module.css'
import { DataTable } from '@/components/DataTable'
import { BarChart } from '@/components/monitoring/BarChart'
import { StatTile } from '@/components/StatTile'
import type { Visits } from '@/lib/api/types'
import { formatDateTime, formatRatio } from '@/lib/format'
import { safeNext } from '@/lib/next-path'

interface Props {
  visits: Visits
  t: Awaited<ReturnType<typeof getTranslations<'monitoring'>>>
  locale: string
  zone: string
}

export function VisitMetrics({ visits, t, locale, zone }: Props) {
  const count = (value: number) => value.toLocaleString(locale)
  const none = t('noData')
  return (
    <>
      <p className="text-ui-muted-foreground mb-3 max-w-3xl text-sm">{t('visitsHint', { zone })}</p>
      {visits.intake_refused > 0 ? (
        <p role="alert" className="text-ui-warning-foreground mb-3 max-w-3xl text-sm">
          {t('intakeRefused', {
            count: visits.intake_refused,
            at: formatDateTime(visits.intake_refused_at, locale),
          })}
        </p>
      ) : null}
      <div className={styles.metrics}>
        <StatTile
          compact
          label={t('views')}
          value={count(visits.totals.views)}
          hint={t('viewsHint', { today: count(visits.totals.views_today) })}
        />
        <StatTile
          compact
          label={t('visitorDays')}
          value={count(visits.totals.visitor_days)}
          hint={t('visitorDaysHint', { today: count(visits.totals.visitors_today) })}
        />
        <StatTile
          compact
          label={t('botViews')}
          value={count(visits.totals.bot_views)}
          hint={t('botViewsHint')}
        />
        <StatTile
          compact
          label={t('signedInShare')}
          value={
            visits.totals.signed_in_share === null
              ? none
              : formatRatio(visits.totals.signed_in_share, locale, 0)
          }
          hint={`${t('activeUsers')}: ${t('activeUsersValue', {
            week: visits.active_users_7d,
            month: visits.active_users_30d,
          })}`}
        />
      </div>

      <div className={`mt-4 ${styles.panel} ${styles.inset}`}>
        <h3 className="text-ui-foreground mb-3 text-sm font-semibold">{t('chartVisits')}</h3>
        <BarChart
          label={t('chartVisits')}
          partTone="accent"
          bars={visits.series.map((day) => ({
            key: day.day,
            value: day.views,
            part: day.visitors,
            description: t('chartVisitsItem', {
              day: day.day,
              views: day.views,
              visitors: day.visitors,
              bots: day.bot_views,
            }),
          }))}
          from={visits.series[0]?.day ?? ''}
          to={visits.series[visits.series.length - 1]?.day ?? ''}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <DataTable
          compact
          caption={t('topPages')}
          captionVisible
          columns={[
            {
              key: 'path',
              header: t('colPage'),
              cell: (row) =>
                safeNext(row.path) === row.path ? (
                  <Link
                    href={row.path}
                    className="text-ui-accent-foreground font-mono text-xs underline underline-offset-2"
                  >
                    {row.path}
                  </Link>
                ) : (
                  <span className="text-ui-muted-foreground text-sm">{t('otherPages')}</span>
                ),
            },
            {
              key: 'views',
              align: 'numeric',
              header: t('colViews'),
              cell: (row) => count(row.views),
            },
          ]}
          rows={visits.top_pages}
          rowKey={(row) => row.path}
          empty={
            <div className={`${styles.panel} ${styles.inset}`}>
              <h3 className="text-ui-foreground text-sm font-semibold">{t('topPages')}</h3>
              <p className="text-ui-muted-foreground mt-1 text-sm">{t('topPagesNone')}</p>
            </div>
          }
        />
        <div className="flex flex-col gap-6">
          <DataTable
            compact
            caption={t('referrers')}
            captionVisible
            columns={[
              { key: 'host', header: t('colReferrer'), cell: (row) => row.host },
              {
                key: 'visits',
                align: 'numeric',
                header: t('colVisits'),
                cell: (row) => count(row.visits),
              },
            ]}
            rows={visits.referrers}
            rowKey={(row) => row.host}
            empty={
              <div className={`${styles.panel} ${styles.inset}`}>
                <h3 className="text-ui-foreground text-sm font-semibold">{t('referrers')}</h3>
                <p className="text-ui-muted-foreground mt-1 text-sm">{t('referrersNone')}</p>
              </div>
            }
          />
          {Object.keys(visits.by_locale).length > 0 ? (
            <div className={`${styles.panel} ${styles.inset}`}>
              <h3 className="text-ui-foreground mb-2 text-sm font-semibold">{t('byLocale')}</h3>
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                {Object.entries(visits.by_locale)
                  .sort(([, a], [, b]) => b - a)
                  .map(([name, views]) => (
                    <div key={name} className="flex gap-2">
                      <dt className="text-ui-muted-foreground">{name}</dt>
                      <dd className="text-ui-foreground font-semibold tabular-nums">
                        {count(views)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
