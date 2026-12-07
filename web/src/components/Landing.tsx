import Image from 'next/image'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { getCourse, getCourses } from '@/lib/api/queries'
import { defaultCourseId } from '@/lib/api/config'
import { formatMinutes } from '@/lib/format'
import { landingFaq } from '@/lib/faq'
import { courseTotals, roundHours } from '@/lib/landing'
import { metaDescription, plainText } from '@/lib/seo'
import {
  courseListSchema,
  courseSchema,
  faqSchema,
  organizationSchema,
  webSiteSchema,
} from '@/lib/structured-data'

import roboticsWorkbench from '../../public/robotics-workbench.webp'
import { ButtonLink } from './Button'
import { Faq } from './Faq'
import { JsonLd } from './JsonLd'

/** Where a course's roadmap lives; the default course owns the bare `/roadmap` (ADR 0016). */
function roadmapPath(courseId: string): string {
  return courseId === defaultCourseId()
    ? '/roadmap'
    : `/roadmap?course=${encodeURIComponent(courseId)}`
}

/**
 * The home page for a visitor without a session on a deployment that publishes its curriculum
 * (frontend.md §5.2).
 *
 * `/` used to be the dashboard for everybody, which for a first-time visitor and for a crawler
 * is a row of zeroes marked `noindex` — the site's own front door said nothing about the site.
 * This page says what the curriculum is and links every course and module, so the root URL is
 * worth indexing and every published page is reachable from it in two steps.
 */
export async function Landing() {
  const [t, tCourse, locale, summaries] = await Promise.all([
    getTranslations('landing'),
    getTranslations('course'),
    getLocale(),
    getCourses(),
  ])
  const tApp = await getTranslations('app')
  const courses = (await Promise.all(summaries.map((summary) => getCourse(summary.id)))).filter(
    (course) => course !== null,
  )
  const moduleCount = courses.reduce((sum, course) => sum + (course.module_count ?? 0), 0)
  const lessonCount = courses.reduce((sum, course) => sum + (course.lesson_count ?? 0), 0)
  // The course a newcomer starts with, and the one that follows it.
  const main = courses.find((course) => course.id === defaultCourseId()) ?? courses[0]
  const advanced = courses.find((course) => course.id !== main?.id)
  const mainTotals = courseTotals(main)
  const faq = landingFaq(t, {
    expertLessons: mainTotals.lessons,
    expertHours: roundHours(mainTotals.minutes),
    researchLessons: courseTotals(advanced).lessons,
  })
  // Three readers land on the same page; each gets a place to start (issue #62).
  const audiences: Array<[string, string, string, string]> = [
    [t('whoDeveloperTitle'), t('whoDeveloperBody'), '/roadmap', t('whoDeveloperLink')],
    [
      t('whoStudentTitle'),
      t('whoStudentBody'),
      advanced ? roadmapPath(advanced.id) : '/roadmap',
      t('whoStudentLink'),
    ],
    [
      t('whoHobbyistTitle'),
      t('whoHobbyistBody'),
      '/roadmap?goal=mobile-robot',
      t('whoHobbyistLink'),
    ],
  ]
  const how: Array<[string, string]> = [
    [t('how1Title'), t('how1Body')],
    [t('how2Title'), t('how2Body')],
    [t('how3Title'), t('how3Body')],
    [t('how4Title'), t('how4Body')],
  ]

  return (
    <>
      <JsonLd
        data={[
          webSiteSchema(tApp('title'), tApp('description'), locale),
          organizationSchema(tApp('title')),
          courseListSchema(courses.map((course) => [course.title, roadmapPath(course.id)])),
          ...courses.map((course) => courseSchema(course, roadmapPath(course.id))),
          faqSchema(faq),
        ]}
      />

      <section aria-labelledby="landing-title" className="mb-[var(--section-space)]">
        <div className="grid items-center gap-6 lg:grid-cols-2 lg:gap-10 xl:gap-14">
          <div className="min-w-0">
            <h1
              id="landing-title"
              className="text-ui-foreground max-w-[21ch] text-[clamp(1.875rem,1.4rem+2vw,3.25rem)] leading-[1.12] font-bold tracking-tight text-balance"
            >
              {t('h1')}
            </h1>
            <p className="text-ui-muted-foreground mt-4 max-w-[52ch] text-base leading-relaxed sm:text-lg">
              {t('lead')}
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5 sm:mt-6">
              <ButtonLink href="/roadmap">{t('viewRoadmap')}</ButtonLink>
              <ButtonLink href="/signup" kind="secondary">
                {t('signUp')}
              </ButtonLink>
            </div>
            <p className="text-ui-muted-foreground mt-3 max-w-[56ch] text-sm leading-relaxed">
              {t('free')}
            </p>
          </div>
          <Image
            src={roboticsWorkbench}
            alt=""
            preload
            sizes="(min-width: 1440px) 650px, (min-width: 1024px) 44vw, 94vw"
            className="border-ui-border rounded-ui-panel aspect-[16/10] w-full border object-cover object-[50%_58%] lg:aspect-[4/3]"
          />
        </div>

        <dl className="border-ui-border divide-ui-border mt-6 grid grid-cols-3 divide-x border-y py-3 sm:mt-8 sm:py-4">
          {(
            [
              [t('statCourses'), courses.length],
              [t('statModules'), moduleCount],
              [t('statLessons'), lessonCount],
            ] as const
          ).map(([label, value]) => (
            <div key={String(label)} className="flex min-w-0 flex-col-reverse gap-0.5 px-3 sm:px-5">
              <dt className="text-ui-muted-foreground text-ui-caption font-medium sm:text-sm">
                {label}
              </dt>
              <dd className="text-ui-foreground text-xl leading-tight font-semibold tabular-nums sm:text-2xl">
                {value.toLocaleString(locale)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="flex flex-col gap-[var(--section-space)]">
        {main ? (
          <section aria-labelledby="landing-what">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
              <div>
                <h2
                  id="landing-what"
                  className="text-ui-foreground text-xl font-bold tracking-tight sm:text-2xl"
                >
                  {t('whatTitle')}
                </h2>
                <p className="text-ui-muted-foreground mt-2 max-w-3xl text-sm leading-relaxed">
                  {t('whatBody')}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <Link
                  href="/guide"
                  className="text-ui-accent-foreground inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2"
                >
                  {t('readGuide')}
                </Link>
                <Link
                  href="/tutorials"
                  className="text-ui-accent-foreground inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2"
                >
                  {t('browseTutorials')}
                </Link>
              </div>
            </div>
            <ol className="border-ui-border mt-4 grid border-t md:grid-cols-2 md:gap-x-8">
              {(main.stages ?? [])
                .flatMap((stage) => stage.modules ?? [])
                .map((module) => (
                  <li key={module.id} className="border-ui-border border-b">
                    <Link
                      href={`/modules/${encodeURIComponent(module.id)}`}
                      className="group hover:bg-ui-card flex h-full flex-col gap-1 px-1 py-3.5 sm:px-3"
                    >
                      <span className="text-ui-foreground group-hover:text-ui-accent-foreground font-semibold">
                        {module.title}
                      </span>
                      <span className="text-ui-muted-foreground text-sm">
                        {module.outcome
                          ? t('moduleOutcome', { outcome: module.outcome })
                          : metaDescription(module.summary, 140)}
                      </span>
                    </Link>
                  </li>
                ))}
            </ol>
          </section>
        ) : null}

        <section aria-labelledby="landing-who">
          <h2 id="landing-who" className="text-ui-foreground text-xl font-bold">
            {t('whoTitle')}
          </h2>
          <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {audiences.map(([title, body, href, link]) => (
              <li key={title} className="border-ui-border flex flex-col gap-2 border-t pt-4">
                <h3 className="text-ui-foreground font-semibold">{title}</h3>
                <p className="text-ui-muted-foreground flex-1 text-sm">{body}</p>
                <Link
                  href={href}
                  className="text-ui-accent-foreground text-sm font-medium underline underline-offset-2"
                >
                  {link}
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-ui-muted-foreground mt-3 max-w-3xl text-sm">{t('whoNot')}</p>
        </section>

        <section aria-labelledby="landing-how">
          <h2 id="landing-how" className="text-ui-foreground text-xl font-bold">
            {t('howTitle')}
          </h2>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {how.map(([title, body]) => (
              <li key={title} className="border-ui-border border-t pt-4">
                <h3 className="text-ui-foreground font-semibold">{title}</h3>
                <p className="text-ui-muted-foreground mt-1 text-sm">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        {courses.map((course) => (
          <section
            key={course.id}
            aria-labelledby={`course-${course.id}`}
            className="border-ui-border border-t pt-6 sm:pt-8"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 id={`course-${course.id}`} className="text-ui-foreground text-xl font-bold">
                <Link href={roadmapPath(course.id)} className="hover:text-ui-accent-foreground">
                  {course.title}
                </Link>
              </h2>
              <span className="text-ui-muted-foreground text-sm">
                {tCourse('lessonCount', { count: course.lesson_count ?? 0 })}
              </span>
            </div>
            <p className="text-ui-muted-foreground mt-2 max-w-3xl text-sm">
              {plainText(course.summary)}
            </p>

            {(course.stages ?? []).map((stage) => (
              <div key={stage.level} className="mt-5">
                <h3 className="text-ui-foreground mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm font-semibold">
                  {stage.level_label ?? stage.level}
                  <span className="text-ui-muted-foreground font-normal">
                    {t('moduleCount', { count: (stage.modules ?? []).length })}
                  </span>
                </h3>
                <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
                  {(stage.modules ?? []).map((module) => (
                    <li key={module.id}>
                      <Link
                        href={`/modules/${encodeURIComponent(module.id)}`}
                        className="group border-ui-border hover:bg-ui-secondary min-h-ui-control flex flex-col justify-center border-t py-2.5"
                      >
                        <span className="text-ui-foreground text-sm font-medium group-hover:underline">
                          {module.title}
                        </span>
                        <span className="text-ui-muted-foreground text-xs">
                          {tCourse('lessonCount', { count: module.lesson_count ?? 0 })}
                          {module.estimated_minutes
                            ? ` · ${formatMinutes(module.estimated_minutes, locale)}`
                            : ''}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <p className="mt-5">
              <Link
                href={roadmapPath(course.id)}
                className="text-ui-accent-foreground text-sm font-medium underline underline-offset-2"
              >
                {t('openRoadmap', { course: course.title })}
              </Link>
            </p>
          </section>
        ))}

        <Faq id="landing-faq" title={t('faqTitle')} items={faq} />

        <section
          aria-labelledby="landing-resources"
          className="border-ui-border border-t pt-6 sm:pt-8"
        >
          <h2 id="landing-resources" className="text-ui-foreground text-lg font-bold">
            {t('resourcesTitle')}
          </h2>
          <p className="text-ui-muted-foreground mt-1 max-w-3xl text-sm">{t('resourcesBody')}</p>
          <p className="mt-3">
            <Link
              href="/resources"
              className="text-ui-accent-foreground text-sm font-medium underline underline-offset-2"
            >
              {t('openResources')}
            </Link>
          </p>
        </section>
      </div>
    </>
  )
}
