import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'

import { AuthPanel } from '@/components/AuthPanel'
import { ActionForm } from '@/components/form/ActionForm'
import { requestPasswordReset } from '@/lib/actions/auth'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('password')
  return { title: t('forgotTitle') }
}

/** `POST /auth/password/forgot`. The reply never says whether the account exists. */
export default async function ForgotPasswordPage() {
  const t = await getTranslations('password')
  return (
    <AuthPanel title={t('forgotTitle')} subtitle={t('forgotSubtitle')}>
      <ActionForm
        action={requestPasswordReset}
        submitLabel={t('forgotSubmit')}
        pendingLabel={t('forgotSubmitting')}
        fields={[
          {
            name: 'email',
            label: t('email'),
            kind: 'email',
            autoComplete: 'email',
            required: true,
          },
        ]}
      />
      <p className="border-ui-border mt-5 border-t pt-4 text-sm">
        <Link href="/login" className="text-ui-accent-foreground underline underline-offset-2">
          {t('backToLogin')}
        </Link>
      </p>
    </AuthPanel>
  )
}
