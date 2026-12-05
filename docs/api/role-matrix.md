# Role matrix (AC-AUTH.4)

Server mode (`RC_AUTH_MODE=server`). Roles nest: `learner < author < admin`. "PAT scope" is what a
personal access token additionally needs; browser sessions carry every scope their role allows
but must send `X-CSRF-Token` on non-GET requests. Tested by `tests/test_auth.py::test_role_matrix`
and the scope/CSRF tests next to it.

`RC_PUBLIC_CONTENT=1`(ADR 0016)은 **커리큘럼 읽기만** 익명에게 연다 — 코스·모듈·레슨·자료·검색의
GET. 진행도·노트·퀴즈 기록·리포트·`/me`·`/admin`·모든 쓰기는 그대로 세션 또는 PAT 가 필요하고,
`/roadmap` 도 호출자의 진행도를 담으므로 익명에 열리지 않는다. 기본값은 0 이다.

| Endpoint | anonymous | learner | author | admin | PAT scope |
|---|---|---|---|---|---|
| `GET /healthz`, `/readyz`, `/version` | 200 | 200 | 200 | 200 | — |
| `POST /api/v1/auth/signup`, `/login`, `/verify-email`, `/password/forgot`, `/password/reset` | ✔ | ✔ | ✔ | ✔ | — |
| `GET /api/v1/auth/providers` (configured external logins, no secrets) | ✔ | ✔ | ✔ | ✔ | — |
| `GET /api/v1/auth/oidc/{provider}/start`, `/callback` (302) | ✔ | ✔ (links) | ✔ (links) | ✔ (links) | — |
| `POST /api/v1/auth/resend-verification` | 401 | ✔ | ✔ | ✔ | session |
| `POST /api/v1/progress/*`, `/quiz/runs`, `/review/*`, `/me/tokens` with `RC_AUTH_REQUIRE_VERIFIED_EMAIL=1` and an unverified address | 401 | 403 | 403 | 403 | `write:progress` |
| `POST /api/v1/auth/logout` | 401 | ✔ | ✔ | ✔ | session |
| `GET /metrics` (internal network only) | 200 | 200 | 200 | 200 | — |
| `GET /api/v1/courses`, `/modules/*`, `/lessons/*`, `/resources`, `/search`, `/content/lastmod` | 401 (`RC_PUBLIC_CONTENT=1` 이면 200) | ✔ | ✔ | ✔ | `read:progress` |
| `GET /api/v1/roadmap` (호출자의 진행도를 담는다) | 401 | ✔ | ✔ | ✔ | `read:progress` |
| `GET /api/v1/progress/*`, `/reports/*` (own data only) | 401 | ✔ | ✔ | ✔ | `read:progress` |
| `POST /api/v1/progress/start|stop|log|done|undone` (own data only) | 401 | ✔ | ✔ | ✔ | `write:progress` |
| `GET /api/v1/me`, `/me/export` | 401 | ✔ | ✔ | ✔ | `read:progress` |
| `PATCH /api/v1/me`, `PUT /me/password`, `GET|DELETE /me/sessions*`, `GET|POST|DELETE /me/tokens*`, `GET|DELETE /me/identities*`, `DELETE /me` | 401 | ✔ | ✔ | ✔ | not allowed (session only) |
| `GET /api/v1/admin/overview`, `/admin/users` (search, filters), `/admin/users/{id}`, `/admin/users/{id}/overview`, `/admin/audit` (filters), `/admin/audit/export` (CSV) | 401 | 403 | 403 | ✔ | `admin` |
| `GET /api/v1/admin/monitoring/system`, `/traffic`, `/errors`, `/visits`, `/kpi` | 401 | 403 | 403 | ✔ | `admin` |
| `POST /api/v1/telemetry/pageview` (the web tier reports a page view) | 403 unless the connection comes from a trusted proxy (`RC_API_TRUSTED_PROXIES`); no session involved | | | | not allowed |
| `POST /api/v1/telemetry/weberror` (the web tier reports a page it failed to render) | 403 unless the connection comes from a trusted proxy (`RC_API_TRUSTED_PROXIES`); no session involved | | | | not allowed |
| `PATCH /api/v1/admin/users/{id}`, `DELETE /admin/users/{id}/sessions`, `DELETE /admin/users/{id}/tokens`, `POST /admin/users/{id}/password-reset` | 401 | 403 | 403 | ✔ | `admin` (+`write:progress` for the method check) |

Rules enforced on top of the table:

- Learning data is always read and written for the authenticated user; no endpoint takes a `user_id`.
  Another user's session or token id answers 404.
- An admin cannot remove their own admin access; the last active admin cannot be demoted, disabled or
  deleted (409). A demotion takes effect on the next request. PostgreSQL serializes these
  changes across API workers. An erased account cannot change status (409).
- Only admins can mint tokens with the `admin` scope. Disabling a user ends their sessions and tokens.
- Every admin read is audited as well as every write (`admin.overview.viewed`, `admin.users.viewed`,
  `admin.user.viewed`, `admin.audit.viewed`, `admin.audit.exported`). A user search is recorded as
  "searched", never with its text. Audit reads and CSV hide actor IDs, email addresses and
  IPs after the configured retention period. Actor filters observe the same cutoff.
- `POST /admin/users/{id}/password-reset` mails the link to the user; the response is empty and the
  admin never sees it. 503 when mail is disabled or delivery fails, 409 for an account that is not active.
- The monitoring endpoints return aggregates and the failed-request log. They never return an IP
  address, a user agent, a query string or a request body (ADR 0017). Failed requests retain
  an error type and reference, with raw exception messages excluded. 404 when monitoring is off
  (`RC_OPS_METRICS=0`) and in local mode.
- `/admin/users/{id}/overview` lists tokens by name and prefix. No secret and no hash is returned.
- Author-only content actions (reindex, publish) arrive with the content-reindex work (AC-API.6).

Local mode (default) has no accounts: every request acts as user 1 and the `/auth` and account
endpoints answer 404.
