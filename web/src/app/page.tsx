import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { Chip } from '@/components/Chip'
import { EmptyState } from '@/components/EmptyState'
import { Landing } from '@/components/Landing'
import { PageHeader } from '@/components/PageHeader'
import { ProgressBar } from '@/components/ProgressBar'
import { StageProgress } from '@/components/StageProgress'
import { StatTile } from '@/components/StatTile'
import { publicContentEnabled } from '@/lib/api/config'
import { ApiError } from '@/lib/api/errors'
import { getCourses, getNextLessons, getRoadmap, getStatus } from '@/lib/api/queries'
import { getMe } from '@/lib/auth'
import { formatDateTime, formatMinutes, formatPercent } from '@/lib/format'
import { courseProgress, lessonLockState, type LockState } from '@/lib/progress'
import { localizedPageSeo } from '@/lib/seo-server'

/**
 * Whether this request gets the public landing page instead of the dashboard: the deployment
 * publishes its curriculum (ADR 0016) and the visitor has no session. A crawler is always such a
 * visitor, so the root URL is indexable; a signed-in reader still gets their own dashboard here,
 * which is never indexed.
 */
async function isPublicVisitor(): Promise<boolean> {
  return publicContentEnabled() && (await getMe()) === null
}

export async function generateMetadata(): Promise<Metadata> {
  if (await isPublicVisitor()) {
    const [t, courses] = await Promise.all([getTranslations('seo'), getCourses()])
    const lessons = courses.reduce((sum, course) => sum + (course.lesson_count ?? 0), 0)
    return localizedPageSeo({
      path: '/',
      // The words people search with ("learn robotics", "로보틱스 강의") lead the title; the
      // site's own name follows.
      title: t('homeTitle'),
      description: t('homeDescription', { lessons }),
      publishable: true,
      absoluteTitle: true,
    })
  }
  const t = await getTranslations('dashboard')
  return { title: t('title') }
}

/**
 * Dashboard — `GET /progress/status` plus `GET /progress/next` (frontend.md §2).
 *
 * Covers AC-WEB.3: course, stage and module progress, weekly study time, the
 * study streak, cards due today and the next-lesson recommendation.
 */
export default async function DashboardPage() {
  if (await isPublicVisitor()) return <Landing />

  const [t, tState, tCourse, locale] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('state'),
    getTranslations('course'),
    getLocale(),
  ])
  const [status, stages, next, courses] = await Promise.all([
    getStatus().catch((error: unknown) => {
      if (error instanceof ApiError && error.status >= 500) return null
      throw error
    }),
    getRoadmap(),
    getNextLessons(),
    getCourses(),
  ])

  if (!status && stages.length === 0) {
    return (
      <>
        <PageHeader title={t('title')} subtitle={t('subtitle')} />
        <EmptyState title={t('title')} body={t('unavailable')} />
      </>
    )
  }

  const lessons = status?.lessons ?? []
  const progress = courseProgress(lessons)
  // With more than one course the single course-progress tile would mix the tracks, so each
  // course gets its own row. `GET /progress/status` covers every course at once.
  const perCourse =
    status && courses.length > 1
      ? courses.map((course) => {
          const own = lessons.filter((row) => row.lesson.course_id === course.id)
          return { course, progress: courseProgress(own), lessonsTotal: own.length }
        })
      : []
  const overallLabel = perCourse.length > 0 ? t('overallProgress') : t('courseProgress')
  const week = status?.week
  const openSession = status?.open_session
  const recommended = next?.[0]
  const currentStage = stages.find((stage) =>
    stage.modules.some((module) => module.state === 'in_progress'),
  )
  const currentModule = currentStage?.modules.find((module) => module.state === 'in_progress')
  const stateLabel = (state: LockState) => tState(state)
  const lessonsLabel = (done: number, total: number) => t('moduleLessons', { done, total })

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      {status ? (
        <div className="bg-border-default border-ui-border rounded-ui-panel grid grid-cols-2 gap-px overflow-hidden border lg:grid-cols-4">
          <StatTile
            compact
            // With several courses this figure covers all of them, and says so: "course
            // progress 1%" above "expert course 4%" read as a contradiction (QA B-17).
            label={overallLabel}
            value={formatPercent(progress, locale)}
            hint={
              <ProgressBar
                className="mt-2"
                value={progress}
                label={`${overallLabel} ${formatPercent(progress, locale)}`}
              />
            }
          />
          <StatTile
            compact
            label={t('weeklyMinutes')}
            value={formatMinutes(week?.minutes, locale)}
            hint={week ? t('weeklySessions', { count: week.sessions }) : undefined}
            pending={!week}
            pendingLabel={t('pending')}
          />
          <StatTile
            compact
            label={t('streak')}
            value={t('streakDays', { days: status.streak_days ?? 0 })}
          />
          <StatTile
            compact
            label={t('dueCards')}
            value={t('dueCardsValue', { count: status.due_cards ?? 0 })}
            hint={
              <Link
                href="/review"
                className="text-ui-accent-foreground underline underline-offset-2"
              >
                {t('dueCardsLink')}
              </Link>
            }
          />
        </div>
      ) : (
        <EmptyState title={t('unavailable')} />
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card as="section" aria-labelledby="current-heading">
            <h2 id="current-heading" className="text-ui-foreground mb-3 font-semibold">
              {t('current')}
            </h2>
            {currentModule ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {currentStage ? <Chip tone="accent">{currentStage.levelLabel}</Chip> : null}
                  <span className="text-ui-foreground font-medium">{currentModule.title}</span>
                </div>
                <ProgressBar
                  className="max-w-sm"
                  value={currentModule.progress}
                  label={`${currentModule.title} ${t('courseProgress')}`}
                  showValue
                />
              </div>
            ) : (
              <p className="text-ui-muted-foreground text-sm">{t('noCurrent')}</p>
            )}

            {recommended ? (
              <div className="bg-ui-accent rounded-ui-control mt-4 flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-ui-muted-foreground text-xs">{t('nextLesson')}</p>
                  <p className="text-ui-foreground text-sm font-medium">
                    {recommended.lesson.title}
                  </p>
                  <p className="text-ui-muted-foreground text-xs">{recommended.reason}</p>
                </div>
                <ButtonLink
                  href={`/modules/${recommended.lesson.module_id}/${recommended.lesson.id}`}
                >
                  {t('openLesson')}
                </ButtonLink>
              </div>
            ) : null}
          </Card>

          {perCourse.length > 0 ? (
            <Card as="section" aria-labelledby="courses-heading">
              <h2 id="courses-heading" className="text-ui-foreground mb-3 font-semibold">
                {tCourse('progressHeading')}
              </h2>
              <ul className="flex flex-col gap-4">
                {perCourse.map((row) => (
                  <li key={row.course.id} className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <Link
                        href={`/roadmap?course=${encodeURIComponent(row.course.id)}`}
                        className="text-ui-accent-foreground text-sm font-medium underline underline-offset-2"
                      >
                        {row.course.title}
                      </Link>
                      <span className="text-ui-muted-foreground text-xs tabular-nums">
                        {tCourse('lessonCount', { count: row.lessonsTotal })}
                      </span>
                    </div>
                    <ProgressBar
                      value={row.progress}
                      label={`${row.course.title} ${t('courseProgress')}`}
                      showValue
                    />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {stages.length > 0 ? (
            <StageProgress
              title={t('stageProgress')}
              stages={stages}
              stateLabel={stateLabel}
              progressLabel={t('courseProgress')}
              lessonsLabel={lessonsLabel}
            />
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          {openSession ? (
            <Card as="section" aria-labelledby="open-session-heading">
              <h2 id="open-session-heading" className="text-ui-foreground mb-2 font-semibold">
                {t('openSession')}
              </h2>
              <p className="text-ui-foreground text-sm">
                <Link
                  href={`/lessons/${encodeURIComponent(openSession.lesson_id)}`}
                  className="text-ui-accent-foreground underline underline-offset-2"
                >
                  {lessons.find((row) => row.lesson.id === openSession.lesson_id)?.lesson.title ??
                    openSession.lesson_id}
                </Link>
              </p>
              <p className="text-ui-muted-foreground mt-1 text-xs">
                {t('openSessionSince', { at: formatDateTime(openSession.started_at, locale) })}
              </p>
            </Card>
          ) : null}

          {status ? (
            <Card as="section" aria-labelledby="recent-heading">
              <h2 id="recent-heading" className="text-ui-foreground mb-3 font-semibold">
                {t('recent')}
              </h2>
              {(() => {
                const recent = lessons
                  .filter((lesson) => lesson.completed_at || lesson.started_at)
                  .sort((a, b) =>
                    (b.completed_at ?? b.started_at ?? '').localeCompare(
                      a.completed_at ?? a.started_at ?? '',
                    ),
                  )
                  .slice(0, 5)
                if (recent.length === 0) {
                  return <p className="text-ui-muted-foreground text-sm">{t('noRecent')}</p>
                }
                return (
                  <ul className="flex flex-col gap-3">
                    {recent.map((entry) => (
                      <li key={entry.lesson.id} className="flex flex-col">
                        <span className="text-ui-foreground text-sm">{entry.lesson.title}</span>
                        <span className="text-ui-muted-foreground text-xs">
                          {tState(lessonLockState(entry))} ·{' '}
                          {formatDateTime(entry.completed_at ?? entry.started_at, locale)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              })()}
            </Card>
          ) : null}
        </div>
      </div>
    </>
  )
}
