import { getFormatter, getTranslations } from 'next-intl/server'

import type { components } from '@/lib/api/schema'

import { Card } from './Card'

type StudyDay = components['schemas']['StudyCalendarDay']

const intensity = ['bg-subtle', 'bg-success-light', 'bg-success/45', 'bg-success/75', 'bg-success']

export async function StudyCalendar({ days, streak }: { days: StudyDay[]; streak: number }) {
  const [t, format] = await Promise.all([getTranslations('dashboard'), getFormatter()])
  if (days.length === 0) return null
  const dayLabel = (day: string) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })
  const active = days.filter(({ count }) => count > 0).length

  return (
    <section aria-labelledby="study-calendar-heading" className="mt-6">
      <Card className="space-y-3">
        <h2 id="study-calendar-heading" className="text-primary font-semibold">
          {t('studyCalendar')}
        </h2>
        <p className="text-muted text-sm">
          {t('studyCalendarActive', { count: active })} · {t('streakDays', { days: streak })}
        </p>
        <div className="w-full max-w-md">
          <div className="text-muted mb-2 flex justify-between gap-2 text-xs">
            <span>{dayLabel(days[0]!.day)}</span>
            <span>{dayLabel(days[days.length - 1]!.day)}</span>
          </div>
          <ul className="grid auto-cols-fr grid-flow-col grid-rows-7 gap-1">
            {days.map(({ day, count }) => {
              const label = t('studyCalendarDay', { date: dayLabel(day), count })
              return (
                <li
                  key={day}
                  title={label}
                  className={`border-border-default aspect-square rounded-sm border ${intensity[Math.min(count, 4)]}`}
                >
                  <span className="sr-only">{label}</span>
                </li>
              )
            })}
          </ul>
        </div>
      </Card>
    </section>
  )
}
