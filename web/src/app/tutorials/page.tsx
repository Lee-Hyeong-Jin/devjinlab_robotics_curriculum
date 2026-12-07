import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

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
      <PageHeader
        title={t('title')}
        subtitle={t('lead', { lessons: totals.lessons, modules: totals.modules })}
      />
      <p className="text-ui-muted-foreground mb-6 max-w-3xl text-sm">
        {t('where')}{' '}
        <Link href="/roadmap" className="text-ui-accent-foreground underline underline-offset-2">
          {t('toRoadmap')}
        </Link>
        {' · '}
        <Link href="/guide" className="text-ui-accent-foreground underline underline-offset-2">
          {t('toGuide')}
        </Link>
      </p>

      <details className="border-ui-border mb-7 border-y">
        <summary className="text-ui-foreground min-h-ui-control cursor-pointer py-3 text-sm font-semibold">
          {t('contents')}
        </summary>
        <nav aria-label={t('contents')} className="pb-3">
          <ul className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
            {courses.flatMap((course) =>
              course.modules.map((mod) => (
                <li key={mod.id}>
                  <a
                    href={`#${mod.id}`}
                    className="border-ui-border text-ui-foreground hover:text-ui-accent-foreground min-h-ui-control flex items-center border-t py-2 text-sm underline-offset-4 hover:underline"
                  >
                    {mod.title}
                  </a>
                </li>
              )),
            )}
          </ul>
        </nav>
      </details>

      <div className="flex flex-col gap-8">
        {courses.map((course) => (
          <section key={course.id} aria-labelledby={`course-${course.id}`}>
            <h2 id={`course-${course.id}`} className="text-ui-foreground text-2xl font-bold">
              {course.title}
            </h2>
            <div className="mt-4 flex flex-col gap-5">
              {course.modules.map((mod) => (
                <section
                  key={mod.id}
                  aria-labelledby={mod.id}
                  className="border-ui-border border-t pt-4"
                >
                  <h3
                    id={mod.id}
                    className="text-ui-foreground flex scroll-mt-24 flex-wrap items-baseline gap-x-3 gap-y-1 text-lg font-semibold"
                  >
                    <Link
                      href={`/modules/${encodeURIComponent(mod.id)}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {mod.title}
                    </Link>
                    {(mod.level_label ?? mod.level) ? (
                      <span className="text-ui-muted-foreground text-ui-caption font-normal">
                        {mod.level_label ?? mod.level}
                      </span>
                    ) : null}
                  </h3>
                  <ul className="mt-2 flex flex-col gap-2.5">
                    {(mod.lessons ?? []).map((lesson) => (
                      <li key={lesson.id}>
                        <Link
                          href={`/modules/${encodeURIComponent(mod.id)}/${encodeURIComponent(lesson.id)}`}
                          className="text-ui-accent-foreground font-medium underline underline-offset-2"
                        >
                          {lesson.title}
                        </Link>
                        <span className="text-ui-muted-foreground ml-2 text-xs tabular-nums">
                          {formatMinutes(lesson.estimated_minutes, locale)}
                        </span>
                        <p className="text-ui-muted-foreground mt-0.5 max-w-3xl text-sm">
                          {plainText(lesson.summary)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
