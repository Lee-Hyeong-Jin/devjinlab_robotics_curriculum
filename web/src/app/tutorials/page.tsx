import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { Card } from '@/components/Card'
import { Chip } from '@/components/Chip'
import { JsonLd } from '@/components/JsonLd'
import { PageHeader } from '@/components/PageHeader'
import { getCourse, getCourses, getModuleOrNull } from '@/lib/api/queries'
import type { Module } from '@/lib/api/types'
import { formatMinutes } from '@/lib/format'
import { plainText } from '@/lib/seo'
import { localizedPageSeo } from '@/lib/seo-server'
import { breadcrumbs, collectionPageSchema, courseListSchema } from '@/lib/structured-data'
import { tutorialTotals } from '@/lib/tutorials'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('seo')
  const { lessons } = tutorialTotals(await loadModules())
  return localizedPageSeo({
    path: '/tutorials',
    title: t('tutorialsTitle'),
    description: t('tutorialsDescription', { lessons }),
    publishable: true,
    absoluteTitle: true,
  })
}

interface CourseModules {
  id: string
  title: string
  modules: Module[]
}

/** Every course with its modules in teaching order; a module that cannot be read is left out. */
async function loadModules(): Promise<CourseModules[]> {
  const summaries = await getCourses()
  return Promise.all(
    summaries.map(async (summary) => {
      const course = await getCourse(summary.id)
      const ids = (course?.stages ?? []).flatMap((stage) =>
        (stage.modules ?? []).map((mod) => mod.id),
      )
      const modules = await Promise.all(ids.map((id) => getModuleOrNull(id)))
      return {
        id: summary.id,
        title: course?.title ?? summary.title ?? summary.id,
        modules: modules.filter((mod): mod is Module => mod !== null),
      }
    }),
  )
}

/**
 * "Robotics tutorials" — every lesson of every course on one page, by module.
 *
 * The home page and the roadmap list modules, so a lesson was two clicks from the front door
 * and nothing linked to all of them. This is the page for somebody who looks for one topic
 * ("PID control tutorial") rather than a course, and the place from which every lesson is
 * reachable in one step.
 */
export default async function TutorialsPage() {
  const [t, tApp, tSeo, locale, courses] = await Promise.all([
    getTranslations('tutorials'),
    getTranslations('app'),
    getTranslations('seo'),
    getLocale(),
    loadModules(),
  ])
  const totals = tutorialTotals(courses)
  const lessonLinks = courses.flatMap((course) =>
    course.modules.flatMap((mod) =>
      (mod.lessons ?? []).map(
        (lesson) =>
          [
            lesson.title,
            `/modules/${encodeURIComponent(mod.id)}/${encodeURIComponent(lesson.id)}`,
          ] as [string, string],
      ),
    ),
  )

  return (
    <>
      <JsonLd
        data={[
          collectionPageSchema(
            t('title'),
            tSeo('tutorialsDescription', { lessons: totals.lessons }),
            '/tutorials',
            locale,
          ),
          courseListSchema(lessonLinks),
          breadcrumbs([
            [tApp('title'), '/'],
            [t('breadcrumb'), '/tutorials'],
          ]),
        ]}
      />
      <PageHeader title={t('title')} />
      <p className="text-muted -mt-3 mb-4 max-w-3xl text-base">
        {t('lead', { lessons: totals.lessons, modules: totals.modules })}
      </p>
      <p className="text-muted mb-8 max-w-3xl text-sm">
        {t('where')}{' '}
        <Link href="/roadmap" className="text-accent underline underline-offset-2">
          {t('toRoadmap')}
        </Link>
        {' · '}
        <Link href="/guide" className="text-accent underline underline-offset-2">
          {t('toGuide')}
        </Link>
      </p>

      <nav aria-label={t('contents')} className="mb-8">
        <ul className="flex flex-wrap gap-2">
          {courses.flatMap((course) =>
            course.modules.map((mod) => (
              <li key={mod.id}>
                <a
                  href={`#${mod.id}`}
                  className="bg-surface border-border-default text-primary hover:bg-subtle inline-flex min-h-11 items-center rounded-full border px-3 py-1 text-sm sm:min-h-9"
                >
                  {mod.title}
                </a>
              </li>
            )),
          )}
        </ul>
      </nav>

      <div className="flex flex-col gap-10">
        {courses.map((course) => (
          <section key={course.id} aria-labelledby={`course-${course.id}`}>
            <h2 id={`course-${course.id}`} className="text-primary text-2xl font-bold">
              {course.title}
            </h2>
            <div className="mt-4 flex flex-col gap-6">
              {course.modules.map((mod) => (
                <Card key={mod.id} as="section" aria-labelledby={mod.id}>
                  <h3
                    id={mod.id}
                    className="text-primary flex scroll-mt-24 flex-wrap items-center gap-2 text-lg font-semibold"
                  >
                    <Link
                      href={`/modules/${encodeURIComponent(mod.id)}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {mod.title}
                    </Link>
                    {(mod.level_label ?? mod.level) ? (
                      <Chip tone="accent">{mod.level_label ?? mod.level}</Chip>
                    ) : null}
                  </h3>
                  <ul className="mt-3 flex flex-col gap-3">
                    {(mod.lessons ?? []).map((lesson) => (
                      <li key={lesson.id}>
                        <Link
                          href={`/modules/${encodeURIComponent(mod.id)}/${encodeURIComponent(lesson.id)}`}
                          className="text-accent font-medium underline underline-offset-2"
                        >
                          {lesson.title}
                        </Link>
                        <span className="text-muted ml-2 text-xs tabular-nums">
                          {formatMinutes(lesson.estimated_minutes, locale)}
                        </span>
                        <p className="text-muted mt-0.5 max-w-3xl text-sm">
                          {plainText(lesson.summary)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
