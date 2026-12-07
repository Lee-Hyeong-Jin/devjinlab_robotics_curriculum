import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'

import { ButtonLink } from '@/components/Button'
import { Card } from '@/components/Card'
import { Chip } from '@/components/Chip'
import { DataTable, type Column } from '@/components/DataTable'
import { ActionForm } from '@/components/form/ActionForm'
import { RowAction } from '@/components/form/RowAction'
import { PageHeader } from '@/components/PageHeader'
import { ProviderButtons } from '@/components/ProviderButtons'
import { apiGetOrNull } from '@/lib/api/client'
import { getAuthProviders } from '@/lib/api/queries'
import { unlinkedProviders } from '@/lib/auth-providers'
import type { ApiToken, AuthSession, Identity, Scope } from '@/lib/api/types'
import { requireUser } from '@/lib/auth'
import { resendVerification } from '@/lib/actions/auth'
import {
  changePassword,
  createToken,
  deleteAccount,
  revokeSession,
  revokeToken,
  unlinkIdentity,
  updateProfile,
} from '@/lib/actions/profile'
import { formatDate, formatDateTime } from '@/lib/format'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('profile')
  return { title: t('settings') }
}

const SCOPES: Scope[] = ['read:progress', 'write:progress', 'admin']

const SECTIONS = [
  'account',
  'passwordSection',
  'sessions',
  'identities',
  'tokens',
  'data',
  'deleteAccount',
] as const

/**
 * Profile (Figma `23-111`) — `GET/PATCH /me`, `/me/password`, `/me/sessions`,
 * `/me/identities`, `/me/tokens`, `/me/export` (frontend.md §2).
 */
export default async function ProfilePage() {
  const [t, tRole, tVerify, locale] = await Promise.all([
    getTranslations('profile'),
    getTranslations('role'),
    getTranslations('verifyEmail'),
    getLocale(),
  ])
  const user = await requireUser('/profile/settings')
  const [sessions, identities, tokens, providers] = await Promise.all([
    apiGetOrNull('/api/v1/me/sessions'),
    apiGetOrNull('/api/v1/me/identities'),
    apiGetOrNull('/api/v1/me/tokens'),
    getAuthProviders(),
  ])
  // Offering a provider that is already linked would only produce a 409 from the API.
  const connectable = unlinkedProviders(providers, identities ?? [])

  const sessionColumns: ReadonlyArray<Column<AuthSession>> = [
    {
      key: 'device',
      header: t('colDevice'),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <span className="wrap-anywhere">{row.user_agent ?? '—'}</span>
          {row.current ? <Chip tone="accent">{t('sessionCurrent')}</Chip> : null}
        </span>
      ),
    },
    {
      key: 'ip',
      header: t('colIp'),
      cell: (row) => row.ip ?? '—',
      hideOnMobile: true,
      className: 'md:min-w-24',
    },
    {
      key: 'lastSeen',
      header: t('colLastSeen'),
      cell: (row) => formatDateTime(row.last_seen_at, locale, user.timezone),
      hideOnMobile: true,
    },
    {
      key: 'expires',
      header: t('colExpires'),
      cell: (row) => formatDate(row.expires_at, locale, user.timezone),
      hideOnMobile: true,
    },
    {
      key: 'action',
      header: t('revoke'),
      className: 'whitespace-nowrap',
      cell: (row) =>
        row.current ? null : (
          <RowAction
            action={revokeSession}
            hidden={{ sessionId: String(row.id) }}
            label={t('revoke')}
            pendingLabel={t('revoking')}
            confirm={t('sessionRevokeConfirm')}
          />
        ),
    },
  ]

  const tokenColumns: ReadonlyArray<Column<ApiToken>> = [
    { key: 'name', header: t('colTokenName'), cell: (row) => row.name },
    {
      key: 'prefix',
      header: t('colPrefix'),
      cell: (row) => <code className="font-mono text-xs">{row.prefix}</code>,
    },
    {
      key: 'scopes',
      header: t('colScopes'),
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          {row.scopes.map((scope) => (
            <Chip key={scope}>{scope}</Chip>
          ))}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      key: 'expires',
      header: t('colExpiresAt'),
      cell: (row) => (row.expires_at ? formatDate(row.expires_at, locale, user.timezone) : '—'),
      hideOnMobile: true,
    },
    {
      key: 'lastUsed',
      header: t('colLastUsed'),
      cell: (row) =>
        row.last_used_at ? formatDateTime(row.last_used_at, locale, user.timezone) : t('never'),
      hideOnMobile: true,
    },
    {
      key: 'action',
      header: t('revokeToken'),
      cell: (row) => (
        <RowAction
          action={revokeToken}
          hidden={{ tokenId: String(row.id) }}
          label={t('revokeToken')}
          pendingLabel={t('revokingToken')}
          // Cannot be undone, and whatever uses the token stops at once (#34).
          confirm={t('tokenRevokeConfirm', { name: row.name })}
        />
      ),
    },
  ]

  const identityColumns: ReadonlyArray<Column<Identity>> = [
    { key: 'provider', header: t('colProvider'), cell: (row) => row.provider },
    { key: 'email', header: t('email'), cell: (row) => row.email ?? '—', hideOnMobile: true },
    {
      key: 'linkedAt',
      header: t('colLinkedAt'),
      cell: (row) => formatDate(row.linked_at, locale, user.timezone),
      hideOnMobile: true,
    },
    {
      key: 'action',
      header: t('unlink'),
      cell: (row) => (
        <RowAction
          action={unlinkIdentity}
          hidden={{ identityId: String(row.id) }}
          label={t('unlink')}
          pendingLabel={t('unlinking')}
        />
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title={t('settings')}
        subtitle={t('subtitle')}
        eyebrow={
          <ButtonLink href="/profile" kind="secondary">
            {t('backToProfile')}
          </ButtonLink>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label={t('onThisPage')} className="lg:sticky lg:top-20 lg:self-start">
          <ul className="border-ui-border grid grid-cols-2 gap-x-2 border-y py-1 sm:grid-cols-3 lg:grid-cols-1 lg:border-b-0">
            {SECTIONS.map((section) => (
              <li key={section}>
                <a
                  href={`#${section}`}
                  className="text-ui-muted-foreground hover:bg-ui-secondary hover:text-ui-foreground min-h-ui-control rounded-ui-control flex h-full items-center gap-1 px-2 py-1.5 text-sm"
                >
                  {t(section)}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" aria-labelledby="account">
            <h2 id="account" className="text-ui-foreground mb-4 font-semibold">
              {t('account')}
            </h2>
            <dl className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-ui-muted-foreground text-xs">{t('email')}</dt>
                <dd className="text-ui-foreground flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 wrap-anywhere">{user.email}</span>
                  {user.email_verification === 'verified' ? (
                    <Chip tone="success">{t('emailVerified')}</Chip>
                  ) : user.email_verification === 'pending' ? (
                    <>
                      <Chip tone="warning">{t('emailUnverified')}</Chip>
                      <Link
                        href="/verify-email"
                        className="text-ui-accent-foreground text-xs underline underline-offset-2"
                      >
                        {t('verifyEmailLink')}
                      </Link>
                    </>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-ui-muted-foreground text-xs">{t('role')}</dt>
                <dd className="text-ui-foreground text-sm">{tRole(user.role)}</dd>
              </div>
              <div>
                <dt className="text-ui-muted-foreground text-xs">{t('createdAt')}</dt>
                <dd className="text-ui-foreground text-sm">
                  {formatDate(user.created_at, locale, user.timezone)}
                </dd>
              </div>
            </dl>

            {user.email_verification === 'pending' ? (
              <div className="border-ui-border mb-5 border-t pt-4">
                <p className="text-ui-muted-foreground mb-2 text-sm">{tVerify('resendHint')}</p>
                <RowAction
                  action={resendVerification}
                  hidden={{}}
                  label={tVerify('resend')}
                  pendingLabel={tVerify('resending')}
                />
              </div>
            ) : null}

            <ActionForm
              action={updateProfile}
              submitLabel={t('save')}
              pendingLabel={t('saving')}
              fields={[
                {
                  name: 'displayName',
                  label: t('displayName'),
                  defaultValue: user.display_name ?? '',
                  autoComplete: 'name',
                },
                {
                  name: 'locale',
                  label: t('locale'),
                  kind: 'select',
                  defaultValue: user.locale ?? locale,
                  options: [
                    { value: 'ko', label: '한국어' },
                    { value: 'en', label: 'English' },
                  ],
                },
                {
                  name: 'timezone',
                  label: t('timezone'),
                  defaultValue: user.timezone ?? '',
                  hint: t('timezoneHint'),
                },
              ]}
            />
          </Card>

          <Card as="section" aria-labelledby="passwordSection">
            <h2 id="passwordSection" className="text-ui-foreground mb-4 font-semibold">
              {t('passwordSection')}
            </h2>
            <ActionForm
              action={changePassword}
              submitLabel={t('changePassword')}
              pendingLabel={t('changingPassword')}
              fields={[
                {
                  name: 'currentPassword',
                  label: t('currentPassword'),
                  kind: 'password',
                  autoComplete: 'current-password',
                  required: true,
                },
                {
                  name: 'newPassword',
                  label: t('newPassword'),
                  kind: 'password',
                  autoComplete: 'new-password',
                  required: true,
                  minLength: 8,
                },
                {
                  name: 'newPasswordConfirm',
                  label: t('newPasswordConfirm'),
                  kind: 'password',
                  autoComplete: 'new-password',
                  required: true,
                },
              ]}
            />
          </Card>

          <Card as="section" className="p-0" aria-labelledby="sessions">
            <div className="p-5 pb-3">
              <h2 id="sessions" className="text-ui-foreground font-semibold">
                {t('sessions')}
              </h2>
              <p className="text-ui-muted-foreground mt-1 text-sm">{t('sessionsHint')}</p>
            </div>
            <DataTable
              caption={t('sessionsTableCaption')}
              columns={sessionColumns}
              rows={sessions ?? []}
              rowKey={(row) => String(row.id)}
              empty={
                <p className="text-ui-muted-foreground px-5 pb-5 text-sm">{t('noSessions')}</p>
              }
            />
          </Card>

          <Card as="section" className="p-0" aria-labelledby="identities">
            <div className="p-5 pb-3">
              <h2 id="identities" className="text-ui-foreground font-semibold">
                {t('identities')}
              </h2>
            </div>
            <DataTable
              caption={t('identitiesTableCaption')}
              columns={identityColumns}
              rows={identities ?? []}
              rowKey={(row) => String(row.id)}
              empty={
                <p className="text-ui-muted-foreground px-5 pb-5 text-sm">{t('noIdentities')}</p>
              }
            />
            {connectable.length > 0 ? (
              <div className="border-ui-border border-t p-5">
                <p className="text-ui-muted-foreground mb-3 text-sm">{t('connectHint')}</p>
                <ProviderButtons
                  providers={connectable}
                  returnTo="/profile"
                  variant="connect"
                  className="sm:max-w-xs"
                />
              </div>
            ) : null}
          </Card>

          <Card as="section" aria-labelledby="tokens">
            <h2 id="tokens" className="text-ui-foreground font-semibold">
              {t('tokens')}
            </h2>
            <p className="text-ui-muted-foreground mt-1 mb-4 text-sm">{t('tokensHint')}</p>
            <DataTable
              caption={t('tokensTableCaption')}
              columns={tokenColumns}
              rows={tokens ?? []}
              rowKey={(row) => String(row.id)}
              empty={<p className="text-ui-muted-foreground pb-4 text-sm">{t('noTokens')}</p>}
            />
            <div className="border-ui-border mt-5 border-t pt-5">
              <ActionForm
                action={createToken}
                submitLabel={t('createToken')}
                pendingLabel={t('creatingToken')}
                fields={[
                  { name: 'name', label: t('tokenName'), required: true },
                  {
                    name: 'scope',
                    label: t('tokenScopes'),
                    kind: 'checkboxGroup',
                    options: SCOPES.map((scope) => ({
                      value: scope,
                      label: scope,
                      mono: true,
                    })),
                  },
                  {
                    name: 'expiresInDays',
                    label: t('tokenExpiresInDays'),
                    kind: 'number',
                    min: 1,
                    max: 365,
                    defaultValue: '90',
                    hint: t('tokenExpiresHint'),
                  },
                ]}
              />
            </div>
          </Card>

          <Card as="section" aria-labelledby="data">
            <h2 id="data" className="text-ui-foreground font-semibold">
              {t('data')}
            </h2>
            <p className="text-ui-muted-foreground mt-1 mb-4 text-sm">{t('exportHint')}</p>
            <a
              href="/api/me/export"
              className="bg-ui-card text-ui-foreground border-ui-border hover:bg-ui-secondary inline-flex items-center rounded-lg border px-4 py-2 text-sm font-medium"
            >
              {t('export')}
            </a>
          </Card>

          <Card as="section" aria-labelledby="deleteAccount" className="border-ui-destructive">
            <h2 id="deleteAccount" className="text-ui-foreground font-semibold">
              {t('deleteAccount')}
            </h2>
            <p className="text-ui-muted-foreground mt-1 mb-4 text-sm">{t('deleteHint')}</p>
            <ActionForm
              action={deleteAccount}
              submitLabel={t('deleteSubmit')}
              pendingLabel={t('deleting')}
              fields={[
                {
                  name: 'deletePassword',
                  label: t('deletePassword'),
                  kind: 'password',
                  autoComplete: 'current-password',
                  hint: t('deletePasswordHint'),
                },
                { name: 'deleteAcknowledge', label: t('deleteAcknowledge'), kind: 'checkbox' },
              ]}
            />
          </Card>
        </div>
      </div>
    </>
  )
}
