import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { Card } from '@/components/Card'
import { ActionForm } from '@/components/form/ActionForm'
import { PageHeader } from '@/components/PageHeader'
import { ProviderButtons } from '@/components/ProviderButtons'
import { login } from '@/lib/actions/auth'
import { getAuthProviders } from '@/lib/api/queries'
import { getMe } from '@/lib/auth'
import { safeNext } from '@/lib/next-path'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login')
  return { title: t('title') }
}

interface Props {
  searchParams: Promise<{
    next?: string | string[]
    registered?: string
    reset?: string
    expired?: string
    deleted?: string
  }>
}

/** Login — `POST /auth/login` (Figma `23-3`). Signed-in readers go straight on. */
export default async function LoginPage({ searchParams }: Props) {
  const [t, params] = await Promise.all([getTranslations('login'), searchParams])
  const next = safeNext(params.next)

  if (await getMe()) redirect(next)

  // Only after the session check: an anonymous reader is the only one who sees these.
  const providers = await getAuthProviders()

  const notice =
    params.registered === 'verify'
      ? t('registered')
      : params.registered
        ? t('registeredReady')
        : params.reset
          ? t('resetDone')
          : params.expired
            ? t('expired')
            : params.deleted
              ? t('accountDeleted')
              : undefined

  return (
    <div className="auth-shell">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      <Card className="p-5 sm:p-7">
        <ActionForm
          action={login}
          hidden={{ next }}
          notice={notice}
          submitLabel={t('submit')}
          pendingLabel={t('submitting')}
          fields={[
            {
              name: 'email',
              label: t('email'),
              kind: 'email',
              autoComplete: 'email',
              required: true,
            },
            {
              name: 'password',
              label: t('password'),
              kind: 'password',
              autoComplete: 'current-password',
              required: true,
            },
            { name: 'remember', label: t('remember'), kind: 'checkbox' },
          ]}
        />
        <ProviderButtons providers={providers} returnTo={next} withHeading className="mt-5" />
        <div className="border-border-default mt-5 flex flex-col gap-2 border-t pt-4 text-sm">
          <Link href="/password/forgot" className="text-accent underline underline-offset-2">
            {t('forgot')}
          </Link>
          <p className="text-muted">
            {t('noAccount')}{' '}
            <Link href="/signup" className="text-accent underline underline-offset-2">
              {t('signupLink')}
            </Link>
          </p>
        </div>
      </Card>
    </div>
  )
}
