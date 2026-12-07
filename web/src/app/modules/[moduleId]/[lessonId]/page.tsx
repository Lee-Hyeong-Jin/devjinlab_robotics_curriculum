import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { Discussion } from '@/components/Discussion'
import { JsonLd } from '@/components/JsonLd'
import { Chip } from '@/components/Chip'
import { LessonRow } from '@/components/LessonRow'
import { MarkdownBody } from '@/components/MarkdownBody'
import { PageHeader } from '@/components/PageHeader'
import { PaperList } from '@/components/PaperList'
import { ProblemSet, type RenderedProblem } from '@/components/ProblemSet'
import { ResourceRow } from '@/components/ResourceRow'
import { StudyPanel } from '@/components/StudyPanel'
import { isNotFound } from '@/lib/api/errors'
import {
  getContentDates,
  getLesson,
  getLessonProgress,
  getModule,
  getModuleOrNull,
  getStatus,
} from '@/lib/api/queries'
import type { Lesson, Module } from '@/lib/api/types'
import { discussionCursor } from '@/lib/discussion'
import { formatDate, formatMinutes } from '@/lib/format'
import { webCliHints } from '@/lib/markdown/cli-hints-server'
import { figureBase } from '@/lib/markdown/lesson-blocks'
import { lessonEditUrl, lessonIssueUrl, repositoryUrl } from '@/lib/repository'
import { renderInlineMarkdown, renderMarkdown } from '@/lib/markdown/render'
import { stripLessonSections } from '@/lib/markdown/sections'
import { composeTitle, metaDescription, plainText } from '@/lib/seo'
import { localizedPageSeo } from '@/lib/seo-server'
import { breadcrumbs, lessonSchema } from '@/lib/structured-data'
import { lockStateFromStatus } from '@/lib/progress'

interface Params {
  params: Promise<{ moduleId: string; lessonId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}

async function loadLesson(lessonId: string): Promise<Lesson> {
  try {
    return await getLesson(lessonId)
  } catch (error) {
    if (isNotFound(error)) notFound()
    throw error
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { moduleId, lessonId } = await params
  const path = `/modules/${encodeURIComponent(moduleId)}/${encodeURIComponent(lessonId)}`
  try {
    const [lesson, t, locale] = await Promise.all([
      getLesson(lessonId),
      getTranslations('seo'),
      getLocale(),
    ])
    // The summary says what the lesson teaches; the second sentence says what kind of page it
    // is and how long it takes, which is what a one-line summary leaves a searcher guessing.
    const parent = await getModuleOrNull(lesson.module_id)
    const context = t('lessonContext', {
      module: parent?.title ?? moduleId,
      time: formatMinutes(lesson.estimated_minutes, locale),
    })
    return localizedPageSeo({
      path,
      // Says what kind of page this is as well as its topic: "Forward kinematics" alone does
      // not tell a searcher that it is a tutorial.
      title: composeTitle(lesson.title ?? lessonId, t('lessonLabel'), t('brand')),
      absoluteTitle: true,
      description: metaDescription(`${plainText(lesson.summary)} ${context}`),
      publishable: true,
      // A lesson is a written piece, not a landing page.
      type: 'article',
    })
  } catch {
    // Unreadable (not found, or not published): a bare title, and still noindex.
    return { title: lessonId }
  }
}

/**
 * Lesson — `GET /lessons/{lesson_id}` + `GET /progress/lessons/{lesson_id}`.
 *
 * The API returns Markdown (`content_format: "markdown"`); rendering KaTeX, code
 * highlighting and the "이 단계 공부법" card is the frontend's job (frontend.md §5,
 * AC-WEB.2). Write actions (timer, completion) arrive in the next step; until then
 * the page points at the CLI.
 */
export default async function LessonPage({ params, searchParams }: Params) {
  const [{ moduleId, lessonId }, { before }] = await Promise.all([params, searchParams])
  const [t, tState, tKind, tActivity, tQuiz, tPaper, tProblem, locale] = await Promise.all([
    getTranslations('lesson'),
    getTranslations('state'),
    getTranslations('kind'),
    getTranslations('activityKind'),
    getTranslations('quiz'),
    getTranslations('paper'),
    getTranslations('problem'),
    getLocale(),
  ])
  const [lesson, mod, status, dates] = await Promise.all([
    loadLesson(lessonId),
    getModule(moduleId).catch((): Module | null => null),
    getStatus(),
    getContentDates(),
  ])
  const lessonState = status?.lessons.find((row) => row.lesson.id === lessonId)
  const progress = lessonState ?? (await getLessonProgress(lessonId))
  const progressStatus = progress?.status
  const updated = dates.lessons[lessonId] ?? null

  // The body carries the whole lesson, including the sections this screen shows as
  // their own UI (the study-method card, the quiz screen); rendering them again
  // repeated the study method and printed the quiz's YAML source.
  const quizPath = `/modules/${encodeURIComponent(moduleId)}/${encodeURIComponent(lessonId)}/quiz`
  const body = renderMarkdown(
    // "`rc quiz <id>`" in the text becomes a link to the quiz screen beside it.
    await webCliHints(stripLessonSections(lesson.body, { studyMethod: lesson.study_method }), {
      [lessonId]: quizPath,
    }),
    {
      expectedLabel: t('expectedResult'),
      hintLabel: t('ifThisFailed'),
      figureBase: figureBase(lessonId),
    },
  )
  const studyMethod = renderMarkdown(lesson.study_method ?? undefined)
  // "Report a problem" and "suggest an edit" lead to the repository the lesson is written in.
  const repository = repositoryUrl()
  const editUrl = repository ? lessonEditUrl(repository, lesson.source_path) : null
  const siblings = mod?.lessons ?? []
  const lessonPath = `/modules/${encodeURIComponent(moduleId)}/${encodeURIComponent(lessonId)}`
  // Advice, not a gate: every lesson is reachable regardless (ADR 0015). `GET /progress/status`
  // already carries this per lesson, so the screen needs no extra request.
  // Prompts and solutions carry KaTeX, so they go through the lesson pipeline here, on the
  // server, and reach the client as React trees — the same as the quiz screen does.
  const problems: RenderedProblem[] = (lesson.problems ?? []).map((problem) => ({
    ...problem,
    prompt: renderMarkdown(problem.prompt, { headingOffset: 3 }).content,
    solution: renderMarkdown(problem.solution ?? undefined, { headingOffset: 3 }).content,
  }))
  const missingPrerequisites = lessonState?.missing_prerequisites ?? []
  // `##` in the body renders as <h3> after the shift under the page's <h1>.
  const sectionHeadings = body.headings.filter((heading) => heading.depth === 3)

  return (
    <>
      <JsonLd
        data={[
          lessonSchema(lesson, lessonPath, mod?.title ?? null, updated),
          breadcrumbs([
            [t('toModule'), '/roadmap'],
            [mod?.title ?? moduleId, `/modules/${encodeURIComponent(moduleId)}`],
            [lesson.title ?? lessonId, lessonPath],
          ]),
        ]}
      />
      <PageHeader
        title={lesson.title ?? lessonId}
        subtitle={renderInlineMarkdown(lesson.summary)}
        eyebrow={
          <Link
            href={`/modules/${moduleId}`}
            className="text-ui-accent-foreground underline underline-offset-2"
          >
            ← {mod?.title ?? t('toModule')}
          </Link>
        }
        actions={
          <>
            {lesson.difficulty ? (
              <Chip>{t('difficulty', { level: lesson.difficulty })}</Chip>
            ) : null}
            {lesson.estimated_minutes ? (
              <Chip tone="accent">
                {t('estimated', { minutes: formatMinutes(lesson.estimated_minutes, locale) })}
              </Chip>
            ) : null}
            {progressStatus ? (
              <Chip tone={progressStatus === 'done' ? 'success' : 'warning'}>
                {tState(lockStateFromStatus(progressStatus))}
              </Chip>
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2 lg:hidden">
        <ButtonLink href="#lesson-tools" kind="secondary">
          {t('onThisPage')}
        </ButtonLink>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] xl:gap-8">
        <div className="flex min-w-0 flex-col gap-6">
          {missingPrerequisites.length > 0 ? (
            <Card as="section" aria-labelledby="prereq-heading">
              <h2 id="prereq-heading" className="text-ui-foreground mb-1 font-semibold">
                {t('prereqPendingTitle')}
              </h2>
              <p className="text-ui-muted-foreground mb-2 text-sm">{t('prereqPendingBody')}</p>
              <ul className="flex flex-wrap gap-2">
                {missingPrerequisites.map((id) => (
                  <li key={id}>
                    <Link
                      href={`/lessons/${encodeURIComponent(id)}`}
                      className="bg-ui-secondary text-ui-foreground border-ui-border hover:bg-ui-card inline-flex min-h-11 items-center rounded-lg border px-3 py-1.5 font-mono text-xs wrap-anywhere"
                    >
                      {id}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {studyMethod.content ? (
            <Card
              as="section"
              className="bg-ui-accent border-border-accent"
              aria-labelledby="study-method-heading"
            >
              <h2 id="study-method-heading" className="text-ui-accent-foreground mb-2 font-bold">
                {t('studyMethod')}
              </h2>
              <MarkdownBody>{studyMethod.content}</MarkdownBody>
            </Card>
          ) : null}

          {lesson.objectives && lesson.objectives.length > 0 ? (
            <Card as="section" aria-labelledby="objectives-heading">
              <h2 id="objectives-heading" className="text-ui-foreground mb-2 font-semibold">
                {t('objectives')}
              </h2>
              <ul className="text-ui-foreground list-disc pl-5 text-sm">
                {lesson.objectives.map((objective, index) => (
                  <li key={index} className="markdown-body">
                    {renderInlineMarkdown(objective)}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card as="article" className="lesson-prose lg:p-8" aria-labelledby="lesson-body-heading">
            <h2 id="lesson-body-heading" className="sr-only">
              {t('body')}
            </h2>
            <MarkdownBody empty={<p className="text-ui-muted-foreground text-sm">{t('empty')}</p>}>
              {body.content}
            </MarkdownBody>
          </Card>

          <p className="text-ui-muted-foreground text-sm">
            {updated ? (
              <>
                {t('lastUpdated')} <time dateTime={updated}>{formatDate(updated, locale)}</time>
                .{' '}
              </>
            ) : null}
            {lesson.review
              ? t('reviewed', {
                  reviewer: lesson.review.reviewer,
                  date: formatDate(lesson.review.date, locale),
                })
              : t('notReviewed')}{' '}
            <Link href="/about" className="text-ui-accent-foreground underline underline-offset-2">
              {t('howWritten')}
            </Link>
          </p>

          {repository ? (
            <p className="text-ui-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <span>{t('feedbackPrompt')}</span>
              <a
                href={lessonIssueUrl(repository, lesson.id, lesson.title)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ui-accent-foreground underline underline-offset-2"
              >
                {t('reportProblem')}
              </a>
              {editUrl ? (
                <a
                  href={editUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-ui-accent-foreground underline underline-offset-2"
                >
                  {t('suggestEdit')}
                </a>
              ) : null}
            </p>
          ) : null}

          {problems.length > 0 ? (
            <Card as="section" aria-labelledby="problem-set-heading">
              <h2 id="problem-set-heading" className="text-ui-foreground mb-1 font-semibold">
                {tProblem('heading', { count: problems.length })}
              </h2>
              <p className="text-ui-muted-foreground mb-4 text-sm">{tProblem('hint')}</p>
              <ProblemSet problems={problems} />
            </Card>
          ) : null}

          <nav
            aria-label={`${t('prev')} / ${t('next')}`}
            className="flex flex-wrap items-center justify-between gap-3"
          >
            {lesson.prev_lesson_id ? (
              <Link
                href={`/modules/${moduleId}/${lesson.prev_lesson_id}`}
                className="text-ui-accent-foreground text-sm underline underline-offset-2"
              >
                ← {t('prev')}
              </Link>
            ) : (
              <span />
            )}
            {lesson.next_lesson_id ? (
              <Link
                href={`/modules/${moduleId}/${lesson.next_lesson_id}`}
                className="text-ui-accent-foreground text-sm underline underline-offset-2"
              >
                {t('next')} →
              </Link>
            ) : null}
          </nav>
          <Discussion
            target={{ kind: 'lesson', lessonId }}
            returnPath={lessonPath}
            before={discussionCursor(before)}
          />
        </div>

        <aside
          id="lesson-tools"
          tabIndex={-1}
          className="flex min-w-0 flex-col gap-6"
          aria-label={t('onThisPage')}
        >
          <Card as="section" aria-labelledby="quiz-link-heading">
            <h2 id="quiz-link-heading" className="text-ui-foreground mb-2 text-sm font-semibold">
              {tQuiz('title')}
            </h2>
            <ButtonLink href={`/modules/${moduleId}/${lessonId}/quiz`} kind="secondary">
              {tQuiz('open')}
            </ButtonLink>
          </Card>

          <StudyPanel
            moduleId={moduleId}
            lessonId={lessonId}
            progress={progress}
            openSession={status?.open_session ?? null}
          />

          {sectionHeadings.length > 0 ? (
            <Card as="nav" aria-labelledby="toc-heading">
              <h2 id="toc-heading" className="text-ui-foreground mb-2 text-sm font-semibold">
                {t('onThisPage')}
              </h2>
              <ul className="flex flex-col gap-1">
                {sectionHeadings.map((heading) => (
                  <li key={heading.id}>
                    <a
                      href={`#${heading.id}`}
                      className="text-ui-muted-foreground hover:text-ui-accent-foreground flex min-h-8 items-center py-1 text-sm wrap-anywhere"
                    >
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {lesson.prerequisites.length > 0 ? (
            <Card as="section" aria-labelledby="prerequisites-heading">
              <h2
                id="prerequisites-heading"
                className="text-ui-foreground mb-2 text-sm font-semibold"
              >
                {t('prerequisites')}
              </h2>
              <ul className="flex flex-col gap-1">
                {lesson.prerequisites.map((id) => (
                  <li key={id}>
                    <Link
                      href={`/lessons/${encodeURIComponent(id)}`}
                      className="text-ui-accent-foreground font-mono text-xs underline underline-offset-2"
                    >
                      {id}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {lesson.activities && lesson.activities.length > 0 ? (
            <Card as="section" aria-labelledby="activities-heading">
              <h2 id="activities-heading" className="text-ui-foreground mb-2 text-sm font-semibold">
                {t('activities')}
              </h2>
              <ul className="flex flex-col gap-2">
                {lesson.activities.map((activity, index) => (
                  <li key={activity.id ?? index} className="flex flex-wrap items-center gap-2">
                    {activity.kind ? <Chip>{tActivity(activity.kind)}</Chip> : null}
                    <span className="text-ui-foreground min-w-0 flex-1 text-sm">
                      {activity.title}
                    </span>
                    {activity.estimated_minutes ? (
                      <span className="text-ui-muted-foreground text-xs">
                        {formatMinutes(activity.estimated_minutes, locale)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {lesson.papers && lesson.papers.length > 0 ? (
            <Card as="section" aria-labelledby="lesson-papers-heading">
              <h2
                id="lesson-papers-heading"
                className="text-ui-foreground mb-2 text-sm font-semibold"
              >
                {tPaper('heading')}
              </h2>
              <PaperList papers={lesson.papers} />
            </Card>
          ) : null}

          {lesson.resources && lesson.resources.length > 0 ? (
            <Card as="section" aria-labelledby="lesson-resources-heading">
              <h2
                id="lesson-resources-heading"
                className="text-ui-foreground mb-1 text-sm font-semibold"
              >
                {t('resources')}
              </h2>
              <ul>
                {lesson.resources.map((resource, index) => (
                  <ResourceRow
                    key={`${resource.title}-${index}`}
                    title={resource.title}
                    url={resource.url}
                    kind={resource.kind}
                    kindLabel={resource.kind ? tKind(resource.kind) : undefined}
                    note={resource.note}
                    externalLabel={t('resources')}
                  />
                ))}
              </ul>
            </Card>
          ) : null}

          {siblings.length > 0 ? (
            <Card as="nav" className="p-2" aria-labelledby="siblings-heading">
              <h2
                id="siblings-heading"
                className="text-ui-foreground px-3 py-2 text-sm font-semibold"
              >
                {mod?.title ?? t('toModule')}
              </h2>
              <ul className="flex flex-col">
                {siblings.map((sibling, index) => (
                  <LessonRow
                    key={sibling.id ?? index}
                    moduleId={moduleId}
                    lessonId={sibling.id ?? ''}
                    title={sibling.title ?? sibling.id ?? ''}
                    state={sibling.id === lessonId ? 'in_progress' : 'available'}
                    stateLabel={tState(sibling.id === lessonId ? 'in_progress' : 'available')}
                    current={sibling.id === lessonId}
                  />
                ))}
              </ul>
            </Card>
          ) : null}
        </aside>
      </div>
    </>
  )
}
