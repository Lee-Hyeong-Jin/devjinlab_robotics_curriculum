# web/ — 로보틱스 전문가 코스 플랫폼 웹 프론트엔드

Next.js 15 (App Router) + React 19 + TypeScript strict. 설계 근거는
`docs/adr/0008-web-nextjs.md`, 구현 규칙은 `docs/architecture/frontend.md`,
수용 기준은 `docs/PRD.md` 부록 C.6·C.7 이다.

이 앱은 **코어(Python)를 import 하지 않는다.** 모든 데이터는 API 에서 온다.

## 실행

Node.js 22 계열은 22.12 이상을 사용한다. Node.js 24와 26도 지원한다.

```bash
# 1. API 서버 (레포 루트에서)
uv run rc api serve

# 2. 웹 (이 디렉터리에서)
npm ci
npm run dev            # http://localhost:3000
```

## 명령

| 명령                              | 하는 일                                                    |
| --------------------------------- | ---------------------------------------------------------- |
| `npm run dev`                     | 개발 서버                                                  |
| `npm run build` / `npm start`     | 프로덕션 빌드 / 서버 (정적 export 아님)                    |
| `npm run lint`                    | ESLint (next/core-web-vitals, next/typescript, jsx-a11y)   |
| `npm run typecheck`               | `tsc --noEmit`                                             |
| `npm test`                        | Vitest (단위 + 컴포넌트)                                   |
| `npm run e2e`                     | Playwright 스모크 + axe-core (API·웹 서버 필요)            |
| `npm run format` / `format:check` | Prettier                                                   |
| `npm run api:types`               | `docs/api/openapi.yaml` → `src/lib/api/schema.d.ts` 재생성 |

게이트: `npm run lint && npm run typecheck && npm test && npm run build`.

### E2E 두 종류

| 스펙                           | 필요한 API 모드        | 실행                                                                                                           |
| ------------------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `e2e/smoke.spec.ts`            | **local** (기본)       | `E2E_BASE_URL=... npx playwright test smoke`                                                                   |
| `e2e/smoke-responsive.spec.ts` | **local** (기본)       | 위 `smoke` 실행에 함께 포함 (320·390·768·1024px)                                                               |
| `e2e/journey.spec.ts`          | **server** (계정)      | `E2E_AUTH=1 E2E_BASE_URL=... npx playwright test journey`                                                      |
| `e2e/mail.spec.ts`             | **server** + 메일 sink | `E2E_MAIL_OUTBOX=... E2E_BASE_URL=... npx playwright test mail` (`scripts/dev/smtp_sink.py`, 파일 머리말 참고) |

스모크는 비로그인 상태로 화면을 돌기 때문에 server 모드 API 를 쓰면 전부
`/login` 으로 리다이렉트돼 실패한다. 반대로 journey(AC-WEB.1 전체 흐름: 가입 →
로그인 → 레슨 → 타이머 → 완료 → 퀴즈 → 복습 → 리포트)는 계정이 필요하므로
`E2E_AUTH=1` 이 없으면 스스로 skip 한다.

```bash
# server 모드 API (journey 용)
RC_AUTH_MODE=server RC_AUTH_COOKIE_SECURE=0 RC_DATA_DIR=$(mktemp -d) \
  uv run rc api serve --port 8000
```

## 환경 변수

`.env.local` 에 넣는다(하네스가 `.env*` 쓰기를 막으므로 예시 파일 대신 여기에 적는다).
모두 서버 전용이며 브라우저로 나가지 않는다.

| 변수                          | 기본값                  | 뜻                                                                                                                                                                                                                                                                   |
| ----------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RC_API_BASE_URL`             | `http://127.0.0.1:8000` | API 서버 주소 (뒤 `/` 없이)                                                                                                                                                                                                                                          |
| `RC_DEFAULT_COURSE_ID`        | `robotics-expert`       | 대시보드·로드맵이 보여 줄 코스                                                                                                                                                                                                                                       |
| `RC_REPO_URL`                 | 이 저장소               | 레슨의 "문제 신고"·"수정 제안"과 푸터의 저장소 링크가 가리키는 곳. `off` 면 링크를 숨긴다                                                                                                                                                                            |
| `RC_COMMUNITY_URL`            | 저장소의 질문 양식      | 푸터의 "질문·스터디" 링크가 가리키는 곳(https). 비어 있으면 `RC_REPO_URL` 저장소의 질문 이슈 양식(`issues/new?template=question.yml`)을 연다. 포럼이나 GitHub Discussions 가 있으면 그 주소를 넣는다. `RC_REPO_URL=off` 이고 이 값도 비어 있으면 링크를 내지 않는다. |
| `RC_API_TIMEOUT_MS`           | `10000`                 | API 요청 타임아웃 (ms)                                                                                                                                                                                                                                               |
| `RC_PUBLIC_CONTENT`           | `0`                     | `1` 이면 커리큘럼 페이지를 색인 허용, `/` 는 익명에게 랜딩 페이지 (ADR 0016)                                                                                                                                                                                         |
| `RC_PUBLIC_URL`               | `http://localhost:3000` | canonical·hreflang·사이트맵·OpenGraph 의 기준 주소                                                                                                                                                                                                                   |
| `RC_GOOGLE_SITE_VERIFICATION` | (없음)                  | Google Search Console 소유 확인 토큰 (RUNBOOK §8.2)                                                                                                                                                                                                                  |
| `RC_NAVER_SITE_VERIFICATION`  | (없음)                  | 네이버 서치어드바이저 소유 확인 토큰                                                                                                                                                                                                                                 |
| `RC_INDEXNOW_KEY`             | (없음)                  | IndexNow 키(8~128자 영숫자·대시). 넣으면 `/indexnow-key.txt` 가 키를 내보내고 배포 스크립트가 사이트맵 주소를 네이버·Bing 에 알린다(ADR 0021, RUNBOOK §8.2).                                                                                                         |

## 구조

```
src/
  app/            라우트 (App Router). 모든 화면은 서버 컴포넌트가 기본
  components/     공용 컴포넌트 (Figma 노드 매핑은 각 파일 주석)
  i18n/           next-intl 설정과 로케일 해석 (ko 기본, en)
  lib/api/        생성된 스키마 타입 + fetch 래퍼 + 화면별 로더
  lib/markdown/   레슨 본문 렌더 파이프라인 (remark/rehype)
  lib/            포맷터, 테마, 진도 파생 계산
  test/           테스트 헬퍼
e2e/              Playwright 스모크 + 접근성
messages/         ko.json, en.json (키 누락·미사용 검사는 테스트가 함)
```

### 라우트와 API

`docs/architecture/frontend.md` §2 의 매핑을 따른다. 1차 구현 범위:

| 라우트                           | 주 API                                                          |
| -------------------------------- | --------------------------------------------------------------- |
| `/` 대시보드                     | `GET /api/v1/progress/status`                                   |
| `/roadmap`                       | `GET /api/v1/roadmap` (아래 참고)                               |
| `/modules/[moduleId]`            | `GET /api/v1/modules/{id}`, `GET /api/v1/progress/lessons`      |
| `/modules/[moduleId]/[lessonId]` | `GET /api/v1/lessons/{id}`, `GET /api/v1/progress/lessons/{id}` |
| `/resources`                     | `GET /api/v1/resources`                                         |
| `/login`                         | (P2-2 인증 API 이후) 현재는 401 리다이렉트 대상 자리표시자      |

로그인·회원가입·프로필·관리자·퀴즈·복습·검색·리포트 화면은 2차다.

## 알아 둘 구현 결정

- **타입은 손으로 쓰지 않는다.** API 모양은 전부 `src/lib/api/schema.d.ts`
  (생성물, 커밋됨) 에서 나온다. 계약이 바뀌면 `npm run api:types` 를 다시 돌린다.
  정본은 `docs/api/openapi.yaml`; 실제 구현과의 차이는 `tests/snapshots/openapi.json`
  과 비교하면 보인다.
- **색은 CSS 변수만 쓴다.** `src/app/globals.css` 의 토큰 22개가 Figma `Tokens`
  컬렉션과 1:1 이고 Light/Dark 값을 모두 가진다. ESLint 가 코드 안의 hex 리터럴을
  막는다. Tailwind 유틸(`bg-surface`, `text-muted` …)은 `@theme inline` 로 토큰에
  묶여 있다.
- **레슨 본문은 Markdown 으로 온다**(`content_format: "markdown"`). 변환은
  `src/lib/markdown/render.tsx` 가 하고, 결과는 React 트리라서
  `dangerouslySetInnerHTML` 을 쓰지 않는다.
  - KaTeX 는 **MathML 모드**(`output: 'mathml'`)다. 그래야 sanitizer 에
    `style` 속성을 열어 줄 필요가 없고 KaTeX CSS 도 클라이언트로 안 나간다.
  - 코드 하이라이트는 `rehype-pretty-code`(인라인 style) 대신
    `rehype-highlight`(클래스)를 쓰고, `hljs-*` 클래스를 디자인 토큰으로 칠한다.
  - 두 선택 모두 `docs/architecture/frontend.md` §5 의 제안과 다르다. 이유는 위와
    같고, 바꿔야 하면 sanitize 스키마(`src/lib/markdown/sanitize.ts`)가 같이 바뀐다.
- **로드맵 폴백.** 계약의 `GET /api/v1/roadmap` 이 아직 구현되지 않아서
  `src/lib/api/queries.ts` 가 `/courses/{id}` + 각 모듈 + `/progress/status` 로 같은
  모양을 합성한다. 엔드포인트가 응답하기 시작하면 폴백은 지워도 된다.
- **인증.** 브라우저는 `sid` 쿠키(HttpOnly)를 쓰고 프론트엔드 JS 는 토큰을 보관하지
  않는다. 서버 컴포넌트 fetch 는 요청 쿠키를 그대로 넘기고, 변경 요청에는
  `X-CSRF-Token` 을 더블 서밋한다. 401 이면 `/login?next=<현재 경로>` 로 보내는데,
  현재 경로는 `src/middleware.ts` 가 넣는 `x-current-path` 헤더에서 읽는다.
  **권한 판단은 API 가 한다** — 화면을 숨기는 것으로 보호하지 않는다(AC-WEB.4).

## 접근성 기준선

랜드마크(`header`/`nav`/`main`/`aside`), 건너뛰기 링크, 2px accent 포커스 링,
표 `caption` + `th scope`, 진행률 `role="progressbar"` + `aria-valuenow`,
상태는 색만으로 전달하지 않음(점 + 글자 + 🔒), `prefers-reduced-motion` 존중,
로드맵 그래프의 텍스트 대안 표(AC-A11Y.3). axe-core 검사는 `npm run e2e` 에 있다.
