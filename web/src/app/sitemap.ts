import type { MetadataRoute } from 'next'

import { defaultCourseId, publicContentEnabled } from '@/lib/api/config'
import { getContentDates, getCourse, getCourses, getModuleOrNull } from '@/lib/api/queries'
import { LOCALES } from '@/i18n/locales'
import { languageAlternates, xmlEscape } from '@/lib/seo'

/** Static pages worth listing, most important first. */
const ROOTS = ['/', '/roadmap', '/tutorials', '/guide', '/about', '/resources'] as const

/**
 * Built per request, not at build time: `RC_PUBLIC_CONTENT` and `RC_PUBLIC_URL` are runtime
 * settings, and the content comes from the API. Prerendered, this file would freeze whatever
 * the build environment happened to have — which is how it first shipped as `Disallow: /`
 * against a deployment that does publish.
 */
export const dynamic = 'force-dynamic'

/**
 * `sitemap.xml`: the home page, the roadmap, the resource library, and every course, module and lesson, each
 * in every language version, each with its `hreflang` alternates (ko, en, x-default).
 *
 * Empty while nothing is published (ADR 0016) — advertising URLs that answer with a login
 * screen would only earn crawl errors. Lesson URLs are the canonical
 * `/modules/{module}/{lesson}` form, not the `/lessons/{id}` shortcut, so a crawler is not
 * handed two addresses for one page.
 */

/**
 * One `<url>` per language version of a page, each carrying the full set of alternates.
 *
 * Listing only the Korean address and naming English as an alternate leaves the English page
 * to be discovered second-hand. Search engines ask for every language version to be listed
 * in its own right, with the same `hreflang` set on each.
 */
function versions(path: string, lastModified?: string | null): MetadataRoute.Sitemap {
  const plain = languageAlternates(path)
  // The framework writes these strings into the XML as they are. An address with two query
  // parameters (`?course=x&lang=ko`) therefore has to arrive escaped, or the whole file is
  // not well-formed XML and a search engine may refuse all of it.
  const languages = Object.fromEntries(
    Object.entries(plain).map(([locale, url]) => [locale, xmlEscape(url)]),
  )
  const urls = [...new Set(LOCALES.map((locale) => languages[locale]))].filter(
    (url): url is string => typeof url === 'string',
  )
  // `lastmod` only when the deployment knows it (ADR 0022). No `changefreq` or `priority`:
  // search engines ignore both, and a guessed value is noise.
  return urls.map((url) => ({
    url,
    ...(lastModified ? { lastModified } : {}),
    alternates: { languages },
  }))
}

const MODULE_BATCH_SIZE = 6

/** Pages built from the whole curriculum change whenever any of it does. */
const CURRICULUM_WIDE: ReadonlySet<string> = new Set(['/', '/roadmap', '/tutorials', '/resources'])

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!publicContentEnabled()) return []

  const [courses, dates] = await Promise.all([getCourses(), getContentDates()])
  const entries: MetadataRoute.Sitemap = ROOTS.flatMap((path) =>
    versions(path, CURRICULUM_WIDE.has(path) ? dates.latest : null),
  )

  for (const summary of courses) {
    // The default course is the bare `/roadmap`, already listed above. `/roadmap?course=<it>`
    // names that page as its canonical, so listing it would hand the crawler a duplicate.
    if (summary.id !== defaultCourseId()) {
      entries.push(
        ...versions(`/roadmap?course=${encodeURIComponent(summary.id)}`, dates.courses[summary.id]),
      )
    }

    const course = await getCourse(summary.id)
    const modules = (course?.stages ?? []).flatMap((stage) => stage.modules ?? [])
    for (let offset = 0; offset < modules.length; offset += MODULE_BATCH_SIZE) {
      const batch = modules.slice(offset, offset + MODULE_BATCH_SIZE)
      const results = await Promise.all(
        batch.map(async (mod) => ({ mod, lessonIds: await getModuleLessons(mod.id) })),
      )
      for (const { mod, lessonIds } of results) {
        const modulePath = `/modules/${encodeURIComponent(mod.id)}`
        entries.push(...versions(modulePath, dates.modules[mod.id]))
        for (const lessonId of lessonIds) {
          entries.push(
            ...versions(`${modulePath}/${encodeURIComponent(lessonId)}`, dates.lessons[lessonId]),
          )
        }
      }
    }
  }
  return entries
}

/** Lesson ids of a module, or `[]` when it cannot be read. */
async function getModuleLessons(moduleId: string): Promise<string[]> {
  const found = await getModuleOrNull(moduleId)
  return (found?.lessons ?? []).map((lesson) => lesson.id).filter((id): id is string => !!id)
}
