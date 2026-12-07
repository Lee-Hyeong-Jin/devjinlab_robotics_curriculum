import { getFormatter, getTranslations } from 'next-intl/server'

import type { components } from '@/lib/api/schema'

import { Card } from './Card'

type StudyDay = components['schemas']['StudyCalendarDay']

const intensity = [
  'bg-ui-secondary',
  'bg-success/25',
  'bg-success/45',
  'bg-success/70',
  'bg-success',
]

const utcDate = (day: string) => new Date(`${day}T00:00:00Z`)
const cell = 'border-ui-border size-[var(--study-cell)] rounded-[3px] border'

export async function StudyCalendar({ days, streak }: { days: StudyDay[]; streak: number }) {
  const [t, format] = await Promise.all([getTranslations('profile'), getFormatter()])
  const first = days[0]
  if (!first) return null

  // Group Monday–Sunday and leave the partial first week blank before the first date.
  const start = (utcDate(first.day).getUTCDay() + 6) % 7
  const weekCount = Math.ceil((days.length + start) / 7)
  const months = new Map<number, string>()
  for (const [index, day] of days.entries()) {
    if (day.day.endsWith('-01')) months.set(Math.floor((index + start) / 7), day.day)
  }
  if ([...months.keys()].every((column) => column > 2)) months.set(0, first.day)

  const active = days.filter(({ count }) => count > 0).length
  const weekdayTemplate = 'repeat(7, var(--study-cell))'
  const weekTemplate = `repeat(${weekCount}, var(--study-cell))`
  const weekdays = [0, 2, 4].map((row) => ({
    row,
    label: format.dateTime(new Date(Date.UTC(2026, 0, 5 + row)), {
      weekday: 'short',
      timeZone: 'UTC',
    }),
  }))

  return (
    <section aria-labelledby="study-calendar-heading" className="min-w-0">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="study-calendar-heading" className="text-ui-foreground font-semibold">
              {t('studyCalendar')}
            </h2>
            <p className="text-ui-muted-foreground mt-1 text-sm">
              {t('studyCalendarActive', { count: active })}
            </p>
          </div>
          <p className="bg-ui-success text-ui-success-foreground rounded-md px-2.5 py-1.5 text-sm font-medium">
            {t('studyCalendarStreak', { count: streak })}
          </p>
        </div>

        <div className="flex items-start gap-2 [--study-cell:12px]">
          <div
            className="text-ui-muted-foreground mt-[22px] grid w-9 shrink-0 gap-[3px] text-[10px] leading-3"
            style={{ gridTemplateRows: weekdayTemplate }}
            aria-hidden="true"
          >
            {weekdays.map(({ row, label }) => (
              <span key={row} style={{ gridRow: row + 1 }}>
                {label}
              </span>
            ))}
          </div>
          {/* Keep the most recent weeks visible first when the year exceeds the card width. */}
          <div
            role="region"
            aria-label={t('studyCalendarScroll')}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users must be able to scroll the calendar
            tabIndex={0}
            className="focus-visible:outline-ui-ring min-w-0 overflow-x-auto rounded-sm pb-2 [direction:rtl]"
          >
            <div className="w-max space-y-1.5 pr-4" dir="ltr">
              <div
                className="text-ui-muted-foreground grid gap-[3px] text-[11px] leading-4"
                style={{ gridTemplateColumns: weekTemplate }}
                aria-hidden="true"
              >
                {[...months].map(([column, day]) => (
                  <span
                    className="whitespace-nowrap"
                    key={day}
                    style={{ gridColumn: column + 1, gridRow: 1 }}
                  >
                    {format.dateTime(utcDate(day), { month: 'short', timeZone: 'UTC' })}
                  </span>
                ))}
              </div>
              <ul
                className="grid grid-flow-col gap-[3px]"
                style={{ gridTemplateRows: weekdayTemplate, gridTemplateColumns: weekTemplate }}
              >
                {Array.from({ length: start }, (_, index) => (
                  <li key={index} aria-hidden="true" />
                ))}
                {days.map(({ day, count }) => {
                  const date = format.dateTime(utcDate(day), {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })
                  const label = t('studyCalendarDay', { date, count })
                  return (
                    <li
                      key={day}
                      title={label}
                      className={`${cell} ${intensity[Math.min(count, 4)]}`}
                    >
                      <span className="sr-only">{label}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </div>

        <div className="text-ui-muted-foreground flex items-center justify-end gap-1.5 text-xs">
          <span>{t('studyCalendarLess')}</span>
          {intensity.map((color) => (
            <span
              key={color}
              aria-hidden="true"
              className={`border-ui-border size-3 rounded-[3px] border ${color}`}
            />
          ))}
          <span>{t('studyCalendarMore')}</span>
        </div>
      </Card>
    </section>
  )
}
