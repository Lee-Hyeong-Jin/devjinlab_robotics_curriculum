# 프론트엔드 구현 가이드 (web/)

| 항목 | 내용 |
|---|---|
| 버전 | 0.1 (2026-11-11) |
| 대상 | Phase 2 `web/` 구현 세션 |
| 결정 | `docs/adr/0008-web-nextjs.md` (Next.js App Router), `docs/adr/0009-session-model.md` (세션 쿠키 + PAT) |
| 계약 | `docs/api/openapi.yaml` (경로·스키마 정본), `docs/platform-design.md` §2 (IA·와이어프레임), §2.5 (i18n·접근성) |
| 디자인 | Figma 파일 `BVk1OeYnq1gFHz4etJi1oN` — 아래 §4 노드 매핑 |
| 착수 조건 | P2-1 API 머지 후. 그 전에는 계약과 Figma가 고정 인터페이스다 |

## 1. 스택과 규칙

- Next.js 16 App Router + React 19 + TypeScript strict. 패키지 매니저는 `npm`이고 잠금 파일은 `web/package-lock.json`이다.
- Tailwind CSS v4와 `@tailwindcss/postcss`. **색은 임의 hex 금지** — §3의 CSS 변수만 쓴다.
- 상태: 서버 데이터는 서버 컴포넌트에서 fetch, 변경은 Server Action 또는 라우트 핸들러. 클라이언트 전역 상태 라이브러리는 쓰지 않는다.
- API 클라이언트는 `openapi.yaml`에서 생성(`openapi-typescript` + 얇은 fetch 래퍼). **손으로 타입을 다시 정의하지 않는다.**
- 코어(Python)를 import하지 않는다. 모든 데이터는 API에서 온다.
- 테스트: Playwright E2E(주요 흐름 + axe-core 접근성 0 위반), Vitest 단위(포맷터·훅).

### 인증 처리

- 브라우저는 `sid` 쿠키(HttpOnly)를 쓴다. 프론트엔드 JS는 토큰을 보관하지 않는다.
- 변경 요청(POST/PATCH/DELETE)에는 `X-CSRF-Token` 헤더를 더블 서밋으로 보낸다.
- 401 → `/login?next=<현재경로>`로 리다이렉트. 403 → "권한 없음" 화면(역할 부족).
- **끝난 세션**(다른 기기에서 로그아웃, 관리자 강제 로그아웃, 계정 비활성, 만료): 브라우저에는 쿠키가
  남아 있고 API 는 401 을 준다. 이것은 오류가 아니라 "로그인한 사람이 없다"이다 — `getMe()` 는
  `null` 을 돌려준다(레이아웃이 매 요청 묻기 때문에 여기서 예외가 나면 `/login` 까지 500 이 된다).
  세션이 필요한 호출은 `/session/expired?next=…` 로 보낸다. 페이지 렌더링 중에는 쿠키를 지울 수
  없으므로 이 라우트 핸들러가 API 에 다시 확인한 뒤(정말 401 일 때만) 쿠키를 지우고
  `/login?next=…&expired=1` 로 보낸다.
- `next` 는 `lib/next-path.ts` 의 `safeNext` 만 거쳐 쓴다. `/` 하나로 시작하고, 역슬래시·제어문자가
  없고, URL 파서가 같은 오리진이라고 확인한 경로만 통과한다.
- 라우트 핸들러의 리다이렉트는 `redirectToPath`(상대 `Location`)를 쓴다. `request.url` 로 절대
  URL 을 만들면 컨테이너가 듣는 주소(`http://0.0.0.0:3000`)가 나간다.
- 로그인이 필요한 개인 화면(복습·리포트·퀴즈)은 비로그인 독자를 `signInIfRequired` 로 로그인
  화면에 보낸다(로컬 모드에는 계정이 없으므로 아무 일도 하지 않는다).
- **폼**: `<ActionForm>` 은 액션을 직접 디스패치해 거부된 뒤에도 입력값을 남긴다(비밀번호만 비움).
  API 의 422 `errors` 는 `toActionState` 가 필드별 메시지로 바꾸고, 그 밖의 거부 사유는 API 가
  요청 언어로 준 `detail` 을 그대로 보여 준다. 분기는 `detail` 이 아니라 `code` 로 한다.
- 서버 컴포넌트에서 fetch할 때 요청 쿠키를 그대로 전달한다(`cookies()` → `Cookie` 헤더).

## 2. 라우트와 API 매핑

| 라우트 | 화면 | 주 API | 비고 |
|---|---|---|---|
| `/` | 대시보드 | `GET /progress/status`, `GET /progress/next` | 구현됨. `Status` 는 `open_session`·`lessons`·`stages`·`week`·`streak_days`·`due_cards` 를 준다. `current`·`recent` 는 계약에 없어서 현재 모듈은 로드맵에서, 다음 레슨 추천은 `/progress/next` 에서, 최근 활동은 `lessons[]` 의 타임스탬프에서 만든다 |
| `/roadmap` | 로드맵 | `GET /roadmap` | 구현됨. 단계별 모듈 카드 + 그래프의 텍스트 대안 표(AC-A11Y.3) |
| `/modules/[moduleId]` | 모듈 개요 | `GET /modules/{module_id}`, `GET /progress/lessons` | 레슨 목록·상태, 모듈 자료 |
| `/modules/[moduleId]/[lessonId]` | 레슨 | `GET /lessons/{lesson_id}`, `GET /progress/lessons/{lesson_id}` | 본문·공부법·자료·활동. 타이머·완료는 아래 동작 참조 |
| `/modules/[moduleId]/[lessonId]/quiz` | 퀴즈 | `POST /quiz/runs` → `POST /quiz/runs/{id}/answers` → `POST /quiz/runs/{id}/finish` | 문항 하나씩, 즉시 채점·해설 |
| `/review` | 복습 | `GET /review/due`, `POST /review/{card_id}` | 앞면 → 뒤집기 → again/hard/good/easy |
| `/resources` | 자료실 | `GET /resources` | 유형·단계·주제 필터(클라이언트), 검색 |
| `/search` | 검색 | `GET /search?q=` | 구현됨. 2글자 이상, 질의는 URL 에 둔다 |
| `/lessons/[lessonId]` | — | `GET /lessons/{lesson_id}` | 모듈을 모르는 링크(검색 결과, 선수지식 id, 복습 카드)를 정규 URL 로 리다이렉트한다 |
| `/reports` | 리포트 | `GET /reports/weekly`, `GET /reports/modules/{module_id}` | Markdown 렌더 |
| `/login` | 로그인 | `POST /auth/login`, `GET /auth/oidc/{provider}/start` | 비로그인 전용 |
| `/signup` | 회원가입 | `POST /auth/signup` | 비로그인 전용 |
| `/verify-email`, `/password/forgot`, `/password/reset` | 계정 | `POST /auth/verify-email`, `/auth/password/forgot`, `/auth/password/reset` | 토큰은 쿼리에서 |
| `/profile` | 프로필 | `GET/PATCH /me`, `/me/password`, `/me/identities`, `/me/sessions`, `/me/tokens`, `/me/export` | 구현됨. 좌측 섹션 내비 + 앵커. `/me/export` 는 세션 쿠키가 이 오리진에 있어 브라우저가 API 를 직접 못 부르므로 라우트 핸들러 `/api/me/export` 가 중계한다 |
| `/admin` | 운영 개요 | `GET /admin/overview`, `GET /admin/audit?action=user.` | admin 전용. 확인이 필요한 항목, 계정·로그인·학습 집계, 14일 가입 추이, 시스템 상태 (P3-1) |
| `/admin/monitoring` | 모니터링 | `GET /admin/monitoring/{kpi,system,traffic,errors,visits}` | admin 전용. 임계값 경고, 제품 KPI, 시스템 자원, API 트래픽·지연·오류 예산, 실패한 요청, 방문. 기간은 URL(`?t=`, `?v=`) (P3-2, ADR 0017) |
| `/admin/users` | 사용자 관리 | `GET /admin/users` | 검색(`q`)·역할·상태·인증 필터가 URL 에 있다. 전체 건수, 커서 페이지 |
| `/admin/users/{id}` | 사용자 상세 | `GET /admin/users/{id}/overview`, `PATCH /admin/users/{id}`, `DELETE …/sessions`, `DELETE …/tokens`, `POST …/password-reset` | 세션·토큰·외부 로그인·학습·최근 기록과 조치. 조치는 확인을 묻고 결과를 그 자리에 표시 |
| `/admin/audit` | 감사 로그 | `GET /admin/audit` | 동작 접두어·행위자·대상·기간 필터, 행위자 이메일, 커서 페이지 |
| `/admin/audit/export` | CSV 내려받기 | `GET /admin/audit/export` | 라우트 핸들러가 세션 쿠키를 넘겨 API 응답을 그대로 스트리밍 |
| `/admin/content` | 콘텐츠 | `GET /admin/content`, `POST /admin/content/reload` | 계약에 아직 없음 |
| `/admin/system` | 시스템 | — | `/admin` 개요의 "시스템" 카드로 대체(버전, 콘텐츠, 메일·공개·가입 설정, 감사 보존 기간) |

### 레슨 화면의 쓰기 동작

| UI | API | 결과 |
|---|---|---|
| [학습 시작] 타이머 | `POST /progress/start` → `POST /progress/stop` | 열린 세션이 있으면 409 → 기존 세션을 보여 주고 종료를 제안 |
| [시간 직접 입력] | `POST /progress/log` | 분 단위 |
| [완료] (이해도 1–5, 메모) | `POST /progress/done` | 응답의 `unlocked_lesson_ids`로 "해금됨" 토스트 |
| 활동 체크박스 | `POST /progress/done` + `activity_id` | 활동 단위 완료 |

## 3. 디자인 토큰

Figma 컬렉션 `Tokens`(22개, Light/Dark 모드)를 CSS 변수로 내보낸다. 이름은 Figma 경로의 `/`를 `-`로 바꾼다.
구현은 `web/src/app/globals.css` 이고, Tailwind 유틸(`bg-surface`, `text-muted` …)은 `@theme inline` 로 이 변수에 묶여 있다.

> **대비 수정(2026-11-12).** 아래 값 중 4개는 Figma 원본과 다르다. Figma 값이 WCAG 2.1 AA 의 소형 텍스트 대비 4.5:1 을
> 넘지 못해 axe-core 가 전 화면에서 실패했기 때문이다(AC-A11Y.1·AC-A11Y.2). 오케스트레이터가 이 값을 정본으로 승인했고,
> **Figma `Tokens` 컬렉션을 이 값으로 고치는 것이 남은 작업**이다(ADR 0008 의 "Figma ↔ 코드 drift 는 리뷰 항목").
>
> | 토큰 | 모드 | Figma | 정본 | 대비 |
> |---|---|---|---|---|
> | `--text-muted` | Light | `#6B7280` | `#4B5563` | 4.39:1 → 6.9:1 (on `--bg-subtle`) |
> | `--text-accent` | Light | `#0F9D8A` | `#0B7A6B` | 3.38:1 → 5.3:1 (on `--bg-surface`), 3.03:1 → 4.8:1 (on `--bg-accent-light`) |
> | `--accent-primary` | Light | `#0F9D8A` | `#0B7A6B` | 흰 글자를 올린 채움: 3.38:1 → 5.3:1 |
> | `--text-on-accent` | Dark | `#FFFFFF` | `#0F1115` | 밝은 다크 accent 위: 2.6:1 → 7.4:1 |
>
> 상태 점(`--status-*`)과 테두리(`--border-accent`)는 Figma 값 `#0F9D8A` 를 그대로 둔다 — 비텍스트 요소라 3:1 이면 충분하다.
> 잠긴 카드·행은 `opacity` 로 흐리게 하지 않는다. 투명도를 곱하면 본문 대비가 3.4:1 까지 떨어진다. 대신 `--bg-subtle` 배경과 🔒 라벨로 표시한다.

```css
:root {
  --bg-page: #F7F8FA;        --bg-surface: #FFFFFF;      --bg-subtle: #F3F4F6;
  --bg-accent-light: #E6F6F3; --bg-warning-light: #FEF3C7; --bg-success-light: #DCFCE7;
  --border-default: #E5E7EB;  --border-accent: #0F9D8A;
  --text-primary: #1A1D21;    --text-muted: #4B5563;      --text-accent: #0B7A6B;
  --text-on-accent: #FFFFFF;  --text-warning: #B45309;    --text-success: #15803D;
  --accent-primary: #0B7A6B;
  --status-done: #0F9D8A;     --status-in-progress: #F59E0B;
  --status-available: #9CA3AF; --status-locked: #D1D5DB;
  --status-success: #16A34A;  --status-danger: #DC2626;   --track-progress: #E5E7EB;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { /* 아래 Dark 값과 동일 */ } }
:root[data-theme="dark"] { --bg-page: #0F1115; --bg-surface: #171A1F; --bg-subtle: #22262D;
  --bg-accent-light: #113B36; --bg-warning-light: #3B2A0A; --bg-success-light: #0F2E1A;
  --border-default: #2A2F37; --border-accent: #2BB5A0; --text-primary: #E6E8EB;
  --text-muted: #9AA3AE; --text-accent: #2BB5A0; --text-warning: #FBBF24;
  --text-success: #4ADE80; --text-on-accent: #0F1115; --accent-primary: #2BB5A0;
  --status-done: #2BB5A0; --status-available: #6B7280; --status-locked: #3F454E;
  --status-success: #22C55E; --status-danger: #EF4444; --track-progress: #2A2F37; }
```

- 글꼴: 본문 Noto Sans KR(또는 Pretendard), 레슨 ID·CLI 명령은 JetBrains Mono.
- 간격 8px 그리드, 카드 반경 10px, 공통 버튼 반경 8px, 내비 높이 64px, 최대 폭 1440px.
- 내비·본문·푸터는 공통 가변 여백을 사용한다. 페이지 제목은 화면 크기에 맞춰 조정하고 관리자 제목은 조밀한 크기를 사용한다.
- 레슨 본문은 최대 76ch를 기준으로 하며 수식과 코드의 내부 스크롤을 유지한다. 모바일에서는 레슨 상단에서 학습 도구로 이동할 수 있다.
- 테마 전환은 `<html data-theme>` 속성 + `localStorage`(기본값은 시스템 설정). 명시적으로 선택하면 네이티브 입력의 `color-scheme`도 맞춘다.

### shadcn/ui 공통 컨트롤

- `web/components.json`은 CLI의 CSS 진입점과 TS 경로를 정의한다. 도입할 컴포넌트는 공식 [Next.js 통합 문서](https://ui.shadcn.com/docs/installation/next)를 기준으로 검토한다. 생성 시 프로젝트 기본 스타일이나 기존 primitive를 덮어쓰지 않는다.
- `web/src/styles/design-system.css`의 `ui-*` 색상은 기존 Light/Dark 팔레트에서 의미 역할을 가져온다. 예를 들어 `bg-ui-primary`는 주요 버튼의 채움색이며 기존 `text-primary`는 본문색이다. 시스템·명시적 테마 선택은 기존 `data-theme`를 공유한다.
- 새 컨트롤은 4px Tailwind 간격 단위와 36·44·48px 높이 토큰을 사용한다. 본문·라벨·캡션은 기존 폰트 스택을 공유한다. 컨트롤과 패널 반경은 각각 기존 8px·10px를 사용한다. `shadow-ui-raised`는 메뉴와 대화상자 등 겹쳐 나타나는 표면에 사용한다.
- `components/ui/`는 Button, Input, Label, Badge를 제공한다. CVA로 버튼 종류·크기와 배지 상태를 관리한다. 기존 Button·ButtonLink·Chip·Field 래퍼는 호출 방식과 폼 의미를 호환한다. 필터는 네이티브 GET 제출과 URL 상태를 유지한다.

데스크톱 탐색 유틸리티는 32px 높이로 정렬하고, 모바일의 주요 버튼과 아이콘 버튼은 44px 터치 영역을 유지한다. 관리자 표의 필터·헤더·데이터는 데스크톱에서 동일한 16px 안쪽 여백을 사용한다.

### 대표 화면에서 확정한 시각 적용 방향

- 공개 학습 화면은 제목·설명·주요 행동을 먼저 제시한다. 실제 로봇 이미지와 카탈로그 집계는 학습에 필요한 맥락으로 배치하고, 자료 목록과 레슨 본문은 테두리·표와 여백으로 정리한다. 공개 홈과 로그인 후 대시보드는 같은 URL을 공유하며 메뉴 이름으로 맥락을 구분한다.
- 관리 화면은 하나의 업무 표면에 검색·필터·건수·표·페이지 이동을 배치한다. 모바일 검색은 한 줄 전체를 사용하고, 표는 같은 의미 구조의 세로 행으로 전환한다. 역할과 상태는 텍스트가 포함된 배지를 사용하고 숫자는 tabular-nums로 정렬한다.
- 기존 청록을 주요 행동·링크·포커스에 사용한다. 입력과 표는 같은 토큰을 공유하고, 관리자 화면의 여백과 헤더는 학습 화면보다 조밀하게 유지한다. 데이터 조회·필터 쿼리·라우트·권한은 화면 레이아웃과 독립적으로 유지한다.
- 적용 시 기존 Playwright 여정과 모바일·태블릿·데스크톱의 라이트·다크 비교를 수행한다. 대비, 키보드 포커스, 긴 한영 라벨, 빈 결과와 권한 거부를 확인한 뒤 다음 페이지 묶음으로 확장한다.

작업 중심 정보 구조, 일관된 토큰과 대비, 데이터와 행동의 위계를 적용한다. [Linear Method](https://linear.app/method) · [Vercel Geist](https://vercel.com/geist/introduction) · [Stripe 디자인 가이드](https://docs.stripe.com/stripe-apps/design)

공개 카탈로그와 로드맵은 단계 제목과 선으로 모듈을 구분한다. 단계 이름은 같은
목록 안에서 배지로 반복하지 않는다. 진행 상태와 목표에 필요한 모듈은 기존 표시를
유지한다. 설정 탐색은 작은 화면에서도 44px 높이의 앵커 링크를 사용한다.


웹 화면과 공통 탐색·패널은 같은 `ui-*` 팔레트를 사용한다. 인증 화면 공통 프레임은
`AuthPanel`에서 관리한다. 선택은 `NativeSelect`, 검색 입력은 `Input`과 `Label`, 커뮤니티
작성란은 `Textarea`를 사용한다. 네이티브 입력의 name·value·폼 제출은 기존과 동일하다.
운영자 사용자 목록과 감사 로그는 필터·결과·페이지 이동을 같은 패널에 배치하고
공통 DataTable의 `embedded` 옵션을 사용한다. 학습 콘텐츠의 수식·코드 스타일과 별도
MkDocs 빌드의 스타일은 각각의 기존 파이프라인에서 관리한다.

관리자 사이드바는 작은 화면에서 네이티브 모달 Sheet로 전환한다. Sheet와 확인
Dialog는 같은 표면·포커스 규칙을 공유한다. 위험 작업의 초점은 취소 버튼에서 시작하고,
Escape로 취소하거나 확인 버튼으로 기존 서버 액션을 제출한다. 목록 페이지는
API가 반환한 커서가 있는 경우에만 다음 결과 버튼을 렌더링한다. KPI의 집계 기간,
가용성 및 운영 데이터 출처는 기존 API 계약을 따른다.





## 4. 컴포넌트 ↔ Figma 노드 매핑

파일: `https://www.figma.com/design/BVk1OeYnq1gFHz4etJi1oN/?node-id=<id>`

### 화면 프레임

| 화면 | Figma 노드 | 라우트 |
|---|---|---|
| Cover (제품 정의·목록) | `12-107` | — |
| Tokens (Light/Dark 표) | `20-139` | — |
| Components (섹션) | `20-138` | — |
| Dashboard | `11-2` (다크 변형은 같은 페이지) | `/` |
| Roadmap | `11-119` | `/roadmap` |
| Lesson | `11-307` | `/modules/[moduleId]/[lessonId]` |
| Resources | `11-492` | `/resources` |
| Login | `23-3` | `/login` |
| Signup | `23-55` | `/signup` |
| Profile | `23-111` | `/profile` |
| Admin (사용자 관리) | `23-221` | `/admin/users` |

### 컴포넌트

| React 컴포넌트 | Figma 노드 | 변형 | 쓰이는 곳 |
|---|---|---|---|
| `<StatusDot state>` | `10-2` done · `10-3` in-progress · `10-4` available · `10-5` locked | 4 | 로드맵, 레슨 사이드바, 모듈 카드 |
| `<Chip tone>` | `10-8` neutral · `10-10` accent · `10-12` warning · `10-14` success · `10-16` locked | 5 | 단계·역할·상태·필터 |
| `<Button kind>` | `10-20` primary · `10-22` secondary · `10-24` mono(명령 표시) | 3 | 전역 |
| `<NavTab active>` | `10-28` default · `10-30` active | 2 | 상단 내비 |
| `<ProgressBar value>` | `10-34` | — | 대시보드, 모듈 카드 |
| `<StatTile>` | `10-37` | — | 대시보드, 관리자 통계 |
| `<ModuleCard>` | `10-42` | — | 로드맵 |
| `<LessonRow>` | `10-58` | — | 모듈 개요, 레슨 사이드바 |
| `<StudyStep n action text>` | `10-64` | — | 레슨 "이 단계 공부법" |
| `<ResourceRow>` | `10-70` | — | 레슨 자료, 자료실 |

추가로 만들 것(Figma에 단독 노드 없음, 화면 안에서 확인): `<TopNav>`, `<SideNav>`, `<PageHeader>`, `<Card>`, `<DataTable>`(자료실·사용자·감사 공용), `<FilterBar>`, `<SearchInput>`, `<Toast>`, `<Modal>`, `<EmptyState>`, `<Pagination>`(커서), `<MarkdownBody>`(KaTeX·Mermaid 포함), `<QuizQuestion>`, `<ReviewCard>`.

> 진행률 바는 Figma에서 인스턴스가 아니라 분리된 프레임이다(플러그인 API 제약). 구현에서는 `<ProgressBar>` 하나로 만든다.

## 4.1 코스가 여럿일 때

커리큘럼에 코스가 둘 이상이면(전문가 코스 + 연구원 트랙) 읽는 사람이 전환할 수 있어야 한다.
`RC_DEFAULT_COURSE_ID` 는 고정된 id 하나라서, 그것만 쓰면 두 번째 코스에 **도달할 경로가 없다**.

- 선택은 `?course=<id>` 로 옮긴다. 탭은 평범한 링크라서 JS 없이도 동작하고, 읽는 사람이 자기
  트랙을 북마크·공유할 수 있다.
- `<CourseTabs>` 는 코스가 하나면 **아무것도 그리지 않는다**(탭 하나짜리 탭바는 잡음이다).
- `selectedCourseId()`: 요청한 코스 → 설정된 기본값 → API 가 준 첫 코스. 마지막 폴백이 필요한
  이유는 `RC_DEFAULT_COURSE_ID` 가 존재하지 않는 id 일 때 빈 로드맵을 보여 주지 않기 위해서다.
- 대시보드는 코스가 여럿일 때 코스별 진행률 행을 보여 준다(한 타일에 섞으면 두 트랙의 진행률이
  뭉개진다). 각 행은 그 코스의 로드맵으로 링크되므로 탭이 유일한 입구가 아니다.
  `GET /progress/status` 가 모든 코스를 한 번에 주므로 추가 요청은 없다.

## 4.2 반응형 레이아웃 (휴대폰·태블릿)

기준 폭은 320px(작은 휴대폰)부터다. Figma 프레임은 1440px 하나뿐이므로 그보다 좁은 화면의 규칙은
여기가 기준이다. 중단점은 Tailwind 기본값을 쓴다(`sm` 640 · `md` 768 · `lg` 1024 · `xl` 1280).

**불변식 — 어떤 폭에서도 페이지가 가로로 스크롤되지 않는다.** 넓은 내용(코드, 표, 긴 수식)은
자기 블록 안에서만 가로로 스크롤한다. `e2e/smoke-responsive.spec.ts` 가 320·390·768·1024px 에서
화면마다 `scrollWidth <= clientWidth` 를 검사한다.

| 폭 | 상단 내비게이션 (`<TopNav>` + `<NavMenu>`) |
|---|---|
| `lg` 미만 (휴대폰·세로 태블릿) | 로고 + 메뉴 버튼. 페이지 링크와 계정·언어·테마가 모두 메뉴 패널 안 |
| `lg` ~ `xl` 미만 (가로 태블릿) | 페이지 링크는 바에, 계정·언어·테마는 메뉴 패널 안 |
| `xl` 이상 | 전부 바에. 메뉴 버튼 없음 |

- `<NavMenu>` 는 **DOM 을 하나만** 둔다. 폭마다 다른 트리를 두 번 그리면 id·폼이 중복되고 숨긴
  쪽이 보조기기에 남는다. 같은 요소를 CSS 로 바(`lg:contents`)와 패널(`absolute`) 사이에서 옮긴다.
- 패널은 모달이 아니라 disclosure 다(`aria-expanded` + `aria-controls`). Escape, 바깥 누르기,
  페이지 이동으로 닫히고 Escape 는 포커스를 버튼으로 돌려준다.
- **터치 영역**: 버튼·입력·탭·선택지 행은 최소 44px(`min-h-11`). 본문 안의 인라인 링크는 예외다
  (WCAG 2.5.8). 입력의 글자 크기는 `sm` 미만에서 16px 이다 — 그보다 작으면 iOS 가 포커스 때
  화면을 확대한다.
- **그리드**는 `grid-cols-1` 을 기본으로 명시한다. 열을 지정하지 않은 그리드의 암묵적 열은 가장 긴
  끊을 수 없는 내용만큼 넓어져 휴대폰에서 페이지를 밀어낸다. `fieldset` 도 같은 이유로
  `min-width: 0` 이다(globals.css).
- **`<DataTable>`** 은 `md` 미만에서 행을 카드처럼 쌓고 값 위에 열 이름을 적는다. 마크업은 여전히
  하나의 `<table>` 이고(역할을 명시해 `display` 를 바꿔도 표로 읽힌다), 눈에 보이는 열 이름은
  `aria-hidden` 이다 — 보조기기는 이미 열 머리글을 읽는다.
- **긴 수식**: 인라인 수식은 줄바꿈되지 않는다. 화면보다 넓으면 그 문단·목록만 가로로 스크롤한다
  (`.markdown-body > :is(p, ul, ol, blockquote)`). 블록 수식·코드·표는 원래부터 그렇다.
- **줄바꿈**: `word-break: keep-all` 로 한글이 어절 단위로 끊긴다. 끊을 곳이 없는 긴 문자열(URL,
  레슨 id)은 `overflow-wrap` 으로 강제로 끊는다.
- `<CourseTabs>` 는 줄바꿈하지 않고 한 줄에서 가로 스크롤한다.

## 5. 콘텐츠 렌더링

API는 **Markdown 원문**을 준다(`GET /api/v1/lessons/{id}` → `body`, `study_method`, `content_format: "markdown"`). HTML 변환은 프론트엔드 책임이다.

- 파이프라인은 서버 컴포넌트에서 `unified` + `remark-parse` → `remark-math` → `remark-gfm` → `remark-rehype` → `rehype-katex` → `rehype-highlight` → 헤딩 레벨 이동 → `rehype-sanitize` → 헤딩 id 부여 → `rehype-react`. 결과를 RSC로 직렬화하므로 `dangerouslySetInnerHTML`을 쓰지 않는다. 구현은 `web/src/lib/markdown/`.
- **KaTeX 는 MathML 모드**(`output: 'mathml'`)로 돌린다. 그래야 sanitize 스키마에 `style` 속성을 열어 줄 필요가 없고(인라인 스타일 0개), KaTeX CSS 도 클라이언트로 나가지 않는다.
- **하이라이트는 `rehype-pretty-code`(인라인 style) 대신 `rehype-highlight`**(클래스)를 쓰고, `hljs-*` 클래스를 디자인 토큰으로 칠한다. 같은 이유로 sanitize 를 느슨하게 할 필요가 없다.
- `rehype-sanitize`는 MathML 태그·속성과 `hljs-*`·`language-*` 클래스를 허용 목록에 넣는다. `style` 은 어디에도 허용하지 않는다.
- **콘텐츠 헤딩은 한 단계 내린다**(본문 `#` → `<h2>`). 레슨 본문과 주간 리포트가 자체 `#` 제목을 갖고 있어서, 그대로 두면 페이지에 `<h1>` 이 둘이 되어 헤딩 계층(§6)이 깨진다.
- 커리큘럼은 표시 수식의 `$$` 마커를 내용과 같은 줄에 쓴다 — 한 줄(`$$x = y$$`)이거나 여러 줄(`$$A = B,` … `C = D$$`). 정적 사이트의 KaTeX auto-render 는 둘 다 display 로 보지만, `remark-math` 는 math 를 코드 펜스처럼 파싱해서 여는 `$$` 뒤의 글자를 **메타로 버리고** 끝에 `$$` 가 붙은 줄은 닫는 펜스로 보지 않는다. 그러면 블록이 닫히지 않아 레슨 나머지가 통째로 raw TeX 로 나간다. 그래서 파싱 전에 모든 `$$` 마커를 자기 줄로 분리한다(`markdown/normalize.ts`, AC-WEB.2).
- 짧은 필드(레슨 `summary`·`objectives`, 플래시카드 앞/뒤면, 퀴즈 해설)도 인라인 수식을 담으므로 같은 파이프라인의 `renderInlineMarkdown` 으로 렌더한다(단일 문단이면 바깥 `<p>` 를 벗긴다). **자료 `note` 는 제외**한다 — `팔로워 $121.94 / 리더 $229.88` 처럼 `$` 가 가격이라서 수식으로 읽으면 깨진다.
- 가로로 스크롤되는 부분(`pre`, `table`, `math[display=block]`)에는 sanitize 뒤에 `tabindex="0"` 을 붙인다. 마우스 없이 닿을 수 없는 스크롤 영역은 axe 의 `scrollable-region-focusable`(serious, AC-A11Y.1)이다.
- 레슨 화면은 자기 UI 로 이미 보여 주는 절을 본문에서 뺀다(`markdown/sections.ts`): 공부법 절(상단 강조 카드)과 ```` ```quiz ```` 펜스(퀴즈 화면). 빼지 않으면 공부법이 두 번 나오고 퀴즈 YAML 원문이 코드 블록으로 찍힌다. `rc site build` 는 한 페이지에 다 보여 주므로 대신 퀴즈 펜스를 읽을 수 있는 문항 목록으로 바꾼다.
- Mermaid 코드 블록은 클라이언트 전용 컴포넌트로 동적 import(`next/dynamic`, `ssr: false`).
- `study_method`는 같은 파이프라인으로 렌더해 레슨 상단 강조 카드에 넣는다(Figma `11-307`의 "이 단계 공부법").
- 변환 결과는 레슨 ID + 콘텐츠 SHA로 캐시한다(콘텐츠는 재배포 때만 바뀐다).

## 5.1 연구 트랙 표시

- **필독 논문**: `GET /lessons/{id}` 의 `papers[]`(필독 먼저 정렬, `citation` 한 줄 포함)를
  `<PaperList>` 가 사이드바에 그린다. 역할(`seminal` 등)과 필독/선택은 Chip, 무엇을 읽는가는
  `note`. `verified: false` 이고 링크가 있으면 "링크 미확인" Chip 을 붙인다 — 확인하지 않은 링크가
  확인된 것과 같아 보이면 안 된다. 코스에 `papers.yaml` 이 없으면 절 자체가 없다(ADR 0014).

- **문제 세트**: `GET /lessons/{id}` 의 `problems[]` 를 `<ProblemSet>` 이 본문 아래에 그린다.
  prompt·solution 은 서버에서 레슨 파이프라인으로 렌더해 React 트리로 넘기고(퀴즈 화면과 같은
  방식), 해답은 `<details>` 안에 둔다 — summary 가 무엇이 들어 있는지(스케치/전체/채점 기준) 말한다.
  난이도는 `★★☆` 와 텍스트 라벨을 함께 쓴다(색·기호만으로 상태를 전달하지 않는다, §6).
  본문에서는 ` ```problemset ` 펜스를 제거한다(`markdown/sections.ts`) — 안 그러면 YAML 원문이
  코드 블록으로 찍힌다.

## 5.2 SEO (ADR 0016)

공개 배포에서 크롤러와 처음 온 사람이 커리큘럼을 볼 수 있어야 한다. `RC_PUBLIC_CONTENT=1` 이면
API 가 커리큘럼 읽기를 익명에게 열고, 웹은 그 페이지를 색인 가능하게 만든다.

- **noindex 가 기본값**이다(`layout.tsx`). 공개 페이지가 `pageSeo({ publishable: true })` 로
  빠져나오고, 그것도 `RC_PUBLIC_CONTENT` 가 켜져 있을 때만 `index` 가 된다. 실수로 색인된 페이지는
  나중에 코드를 고쳐도 색인에서 빠지지 않으므로 방향을 이렇게 잡았다.
- **색인 대상**: `/`(익명 랜딩), `/guide`, `/roadmap`(코스별), `/modules/{id}`, `/modules/{id}/{lesson}`,
  `/resources`.
  대시보드·복습·리포트·검색·프로필·관리자·퀴즈는 개인 데이터이거나 정답을 담으므로 제외한다.
- **언어는 `?lang=` 로 고정한다.** URL 에 로케일 세그먼트가 없어서 영어판에 **주소가 없었다** —
  `hreflang` 과 사이트맵은 언어마다 URL 이 하나씩 있어야 성립한다. `?lang=` 은 그 요청에 대해
  쿠키를 덮어쓰고, 미들웨어가 publish 하는 `x-current-path` 헤더에서 읽는다(`i18n/request.ts` 는
  searchParams 에 접근할 수 없다). canonical 은 **언어판마다 자기 주소**다: `/x` 의 canonical 은 `/x`, `/x?lang=en` 의 canonical 은
  `/x?lang=en` 이다. 처음에는 영어판도 `/x` 를 가리켰는데, 그러면 검색 엔진이 영어 본문을 한국어
  페이지의 사본으로 보고 한국어판만 색인한다 — 영어 검색어로는 사이트가 나오지 않는다. 브라우저
  언어 설정 때문에 `/x` 가 영어로 렌더된 경우의 canonical 은 그대로 `/x` 다(`pinnedLocale`).
- **`robots.txt`·`sitemap.xml` 은 요청마다 생성한다**(`dynamic = 'force-dynamic'`).
  `RC_PUBLIC_CONTENT`·`RC_PUBLIC_URL` 은 런타임 설정이고 사이트맵은 API 를 읽는다. 처음에
  정적으로 프리렌더돼서 빌드 환경의 값(= 비공개)이 굳어 `Disallow: /` 가 배포된 적이 있다.
- **JSON-LD** 는 `<JsonLd>` 가 **nonce 를 붙여** 넣는다. CSP 가 nonce 기반이고 브라우저는 type 이
  무엇이든 `<script>` 에 `script-src` 를 적용하므로, nonce 가 없으면 블록이 통째로 사라진다.
  타입: 코스 = `Course`, 모듈·레슨 = `LearningResource`, 자료실 = `CollectionPage`, 그 페이지들
  모두 `BreadcrumbList`.
- **익명 독자의 진행도 호출은 리다이렉트하지 않는다.** `apiGetOrNull` 은 세션 쿠키가 없을 때 401 을
  `null` 로 바꾼다 — 공개 페이지를 읽는 사람에게 진행도가 없는 것은 오류가 아니다. 세션이 있는데
  만료된 경우는 그대로 로그인으로 보낸다(그래서 쿠키 유무로 판단한다).
- **`/` 는 익명 방문자에게 랜딩 페이지다**(`<Landing>`, 공개 배포에서만). 전에는 누구에게나
  대시보드여서, 사이트의 첫 주소가 크롤러와 처음 온 사람에게 `noindex` 가 붙은 0% 타일이었다.
  랜딩은 코스·단계·모듈을 모두 링크하므로 공개 페이지 전부가 루트에서 두 번 안에 닿는다. 세션이
  있으면 같은 주소가 그 사람의 대시보드이고 색인되지 않는다. JSON-LD: `WebSite`, `Organization`,
  `ItemList`, 코스마다 `Course`.
- **설명은 평문으로 만든다**(`plainText`). 요약은 인라인 TeX 가 든 Markdown 이라, 그대로 두면 검색
  결과와 링크 미리보기에 `$\Phi(-r/2)$` 가 달러·역슬래시째 나온다. meta description, OpenGraph,
  JSON-LD 의 `description` 이 모두 이 변환을 거친다(`Φ(-r/2)`, `q/(1-q)`, `S⁻¹`).
- **`og:locale` 은 실제 렌더 언어를 따른다**(`localizedPageSeo`: `ko_KR` / `en_US`, 반대쪽이
  `og:locale:alternate`). 전에는 `?lang=en` 페이지도 `ko` 였다.
- **공유 이미지는 모든 페이지에 명시한다**(`public/og-image.png`, 1200×630, `summary_large_image`).
  `opengraph-image` 파일 규약에 맡기면 안 된다 — 자기 `openGraph` 를 정하는 페이지는 상속받은
  객체를 통째로 바꾸므로 루트 아래 모든 경로에서 이미지가 조용히 사라진다.
- **아이콘·매니페스트**: 사이트의 마크는 `app/icon.svg` 하나가 원본이고, 래스터 아이콘은 여기서
  만든다 — `app/favicon.ico`(16·32·48px), `app/icon1.png`(96), `app/icon2.png`(192),
  `app/apple-icon.png`(180), `public/icon-192.png`·`icon-512.png`(매니페스트와 Organization 의
  `logo`). 다시 만들 때는 `web/` 에서 `node scripts/make-icons.mjs && python3 scripts/make-favicon.py`.
  헤더의 `<BrandMark>` 도 같은 그림이다. 검색 결과에서 사이트 이름 옆에 나오는 것은 파비콘이고,
  구글은 한 변이 48px 의 배수인 정사각형만 쓴다(`app/icons.test.ts` 가 고정한다). `app/manifest.ts`
  는 홈 화면 이름·색을 준다. 컨테이너 이미지는 `public/` 을 따로 복사해야 한다(standalone 번들에
  들어가지 않는다 — `Dockerfile`).
- **크롤러에게는 메타데이터를 반드시 `<head>` 에 넣는다**(`next.config.ts` 의 `htmlLimitedBots`).
  Next 는 동적 페이지의 메타데이터를 본문으로 스트리밍하고, 내장 목록에 든 봇에게만 `<head>` 를
  보장한다. 그 목록에 Googlebot 과 카카오톡 스크래퍼가 없어서, 콜드 요청의 레슨 페이지에는
  `<head>` 에 title·description·canonical·robots 가 **하나도 없었다**(372개 URL 크롤로 확인).
  처음에는 목록 대신 일반 패턴(`bot|crawl|spider|scrap|preview|…`)을 썼으나, 2026-11-29 부터는
  **모든 클라이언트**(`/.*/`)에 적용한다. 패턴에 걸리지 않는 크롤러는 canonical·robots 가 본문에 있는
  문서를 받게 되고(검색 엔진은 `<head>` 밖의 두 태그를 무시한다), 운영에서 브라우저로 연 홈 화면은
  스크립트 실행 뒤에도 title·canonical 이 `<head>` 에 없었다. 크롤러와 브라우저가 같은 문서를 받는
  편이 단순하고 안전하다. 대가는 동적 페이지의 첫 바이트가 조금 늦어지는 것이다(SEO_AUDIT.md).
- **소유 확인 태그**: `RC_GOOGLE_SITE_VERIFICATION`, `RC_NAVER_SITE_VERIFICATION` 이 있으면
  `<meta>` 로 내보낸다(RUNBOOK §8.2).
- **사이트맵**은 `/` 를 포함하고, 기본 코스의 `/roadmap?course=<기본>` 은 넣지 않는다 — 그 주소의
  canonical 이 `/roadmap` 이라 같은 페이지를 두 번 알려 주는 셈이었다.
- **없는 모듈·레슨은 HTTP 404, `/lessons/{id}` 단축 주소는 308 이다**(`lib/content-status.ts`).
  페이지가 스트리밍되므로 `notFound()`·`redirect()` 가 불릴 때는 이미 200 이 나간 뒤다(소프트 404,
  메타 리프레시). 그래서 미들웨어가 **문서 요청일 때만**(RSC 내비게이션·프리페치 제외) API 에
  존재를 먼저 묻는다. 모듈 응답 하나로 모듈과 그 레슨을 모두 판정하고, 확실한 404 만 "없음"으로
  본다 — API 장애나 비공개 배포의 401 은 그대로 통과시킨다(추측하면 장애가 404 로 번진다).
- **검색어를 제목·본문에 넣는다.** 사람들이 찾는 말("로보틱스 강의", "learn robotics",
  "robotics tutorial")이 사이트 어디에도 없었다 — 제목은 "로보틱스 전문가 코스", 레슨 제목은
  주제 이름뿐이었다. 제목은 `composeTitle(주제, 종류, 브랜드)` 로 만든다:
  `정기구학 — 로보틱스 강의 | Learn Robotics`. 65자를 넘으면 브랜드, 그다음 종류를 떼고 주제는
  자르지 않는다. 문구는 `messages` 의 `seo` 네임스페이스에 있다.
- **랜딩(`/`)은 읽을 내용이 있는 페이지다**: 검색어가 든 H1 과 소개, 배우는 것(모듈 요약),
  강의 구성, 코스별 모듈 목록, 자주 묻는 질문(`FAQPage`). 숫자(레슨 수·예상 시간)는 API 에서 온다.
- **`/guide` "로보틱스 공부 방법"**: 아직 이 사이트를 고르지 않은 사람을 위한 글 — 사전 지식,
  단계별 학습 순서와 예상 시간(커리큘럼에서 계산), 레슨 하나를 공부하는 방법, FAQ.
  JSON-LD `Article` + `BreadcrumbList` + `FAQPage`.
- **푸터**(`<SiteFooter>`, 공개 배포에서만): 로드맵·공부 방법·자료실 링크가 모든 페이지에 있다.
- **설명이 한 문장뿐인 레슨·모듈**은 종류와 분량을 말하는 둘째 문장을 덧붙인다
  ("…모듈의 로보틱스 강의 레슨 — 예상 50분, 공부법과 퀴즈 포함").
- **`Course` JSON-LD** 에 `offers`(무료)와 `hasCourseInstance`(온라인, `courseWorkload`)가 있다.
  자기 진도 과정이라 날짜는 적지 않는다.
- `/roadmap` 은 익명일 때 `/courses/{id}`(구조만)로 만든다 — 로드맵 자체는 호출자의 진행도를 담아
  익명에 열리지 않는다(`toStageViewsFromCourse`).

## 5.2.1 방문 집계 (ADR 0017)

방문은 서버가 센다. 브라우저에 식별자를 만들지 않고 외부 스크립트도 없다.

- **전체 페이지 로드**는 미들웨어가 API 에 알린다(`lib/pageview.ts`, `event.waitUntil` 로 응답을
  기다리지 않는다). 리다이렉트·404 는 방문이 아니다.
- **앱 안의 이동**은 브라우저가 알린다(`<PageViewBeacon>` → `POST /api/pv` → API). 라우터가 캐시에서
  페이지를 바꾸면 서버에는 요청이 오지 않기 때문이다. 경로만 보내고, 첫 페이지는 서버가 이미
  셌으므로 보내지 않는다.
- **프리페치는 세지 않는다.** Next 는 미들웨어에 넘기기 전에 `rsc`·`next-router-prefetch` 헤더를
  지우므로 그것으로는 구분할 수 없다 — 처음 구현은 링크마다 생기는 프리페치를 전부 방문으로 셌다.
  브라우저의 `Sec-Fetch-Dest`(`document` 대 `empty`)로 가른다(`isDocumentRequest`).
- 관리자 화면·API 라우트·정적 파일은 세지 않는다(`countsAsPage`). 유입 경로가 자기 사이트면 버린다.

## 5.3 보안 헤더

API 가 자기 응답에 붙이는 헤더(`api/middleware.py`)는 브라우저가 받는 페이지에는 닿지 않는다
(nginx 가 `web` 을 직접 서빙한다). 그래서 web 이 자기 몫을 붙인다 — `lib/security-headers.ts` 에
정의, `middleware.ts` 가 응답에 설정.

- **CSP 는 nonce 기반**이다. `middleware.ts` 가 요청마다 nonce 를 만들어 정책에 넣고 요청 헤더
  `x-nonce` 로 넘기면, Next 가 자기 스크립트에 붙이고 루트 레이아웃이 직접 쓰는 인라인 스크립트
  (첫 페인트 전 테마 적용)에 붙인다. `'strict-dynamic'` 이 그 스크립트들이 불러오는 청크를 덮으므로
  해시 목록을 관리하지 않는다. `'unsafe-eval'` 은 개발 모드에만 들어간다.
- `style-src` 는 `'unsafe-inline'` 을 유지한다. 진행바 너비가 인라인 `style` 속성이고 Next 가 자기
  style 태그를 주입한다. 스타일 주입은 코드를 실행하지 못하므로, Next 업그레이드마다 깨지는 해시
  목록보다 이쪽이 낫다.
- `img-src` 는 `https:` 를 허용한다. 레슨이 다른 호스트의 그림을 링크할 수 있고, `src` 프로토콜은
  sanitize 스키마가 이미 http(s) 로 제한한다.
- **HSTS 는 HTTPS 요청에만** 보낸다(`x-forwarded-proto`). 평문 HTTP 에서는 브라우저가 무시하고,
  로컬 실행과 E2E 는 일부러 HTTP 다.
- 상수 헤더(`X-Content-Type-Options` 등)는 `next.config.ts` 의 `headers()` 에도 두어
  미들웨어 matcher 가 건너뛰는 `_next/static` 까지 덮는다.
- 회귀 방지: `lib/security-headers.test.ts`(정책 조립)와 smoke e2e(실제 응답 헤더 + nonce CSP 아래
  하이드레이션이 동작하고 콘솔 에러 0).

## 6. i18n과 접근성

**시간대**: 화면의 모든 날짜·시각은 서비스 시간대(`RC_TIMEZONE`, 기본 `Asia/Seoul`)로 표시한다
(`lib/timezone.ts`, `lib/format.ts`). 서버 프로세스의 시간대를 따르지 않는다 — 컨테이너가 UTC 로 떠도
화면의 시각이 9시간 밀리지 않아야 한다. 날짜 필터는 고른 날의 그 시간대 자정을 API 에 보낸다
(`dayToInstant`). API 가 주는 시각은 오프셋이 붙은 절대 시각이라 변환은 표시할 때 한 번만 한다.

- `next-intl`. 메시지 `messages/ko.json`, `messages/en.json`. 기본은 영어(`DEFAULT_LOCALE = 'en'`,
  ADR 0018) — 콘텐츠 원문은 한국어이고 영어는 번역이지만, 사이트는 누구에게나 영어로 열린다.
- 언어 결정: `?lang=` → 저장된 선택(쿠키 `NEXT_LOCALE`, 프로필 `users.locale`) → `en`.
  **브라우저의 `Accept-Language` 는 쓰지 않는다**: 한국어는 독자가 고르는 것이다(전환기, 프로필,
  `?lang=ko`). 프로필에서 변경하면 `PATCH /me`. 대표 주소(canonical)는 영어 페이지이고 한국어
  페이지의 대표 주소는 `?lang=ko` 다. `?lang=` 이 붙은 주소로 들어온 독자에게 저장된 선택이 없으면
  미들웨어가 그 언어를 쿠키에 적어 다음 페이지에서도 유지한다. 언어를 고정한 주소에서 전환기를
  쓰면 고정을 풀고 다시 읽는다.
- 레슨 콘텐츠는 번역 대상이 아니다(한국어 본문 + 영어 용어 병기).
- 날짜·시간은 `users.timezone` 기준으로 서식화.
- 접근성(WCAG 2.1 AA): 랜드마크(`header/nav/main/aside`), 헤딩 계층, 포커스 링 2px accent, 모달 포커스 트랩, 건너뛰기 링크, 표에 `th scope`, 진행률 바 `role="progressbar" aria-valuenow`, 아이콘 버튼 `aria-label`, `prefers-reduced-motion` 존중, 200% 확대에서 가로 스크롤 없음.
- 상태는 색만으로 전달하지 않는다(점 + 글자, 🔒 아이콘 병기).

## 7. 성능 목표 (PRD 7절)

| 항목 | 목표 | 방법 |
|---|---|---|
| 페이지 LCP | 2.5초 이내 | 레슨·로드맵은 서버 컴포넌트 + 정적 생성, 진도 의존 부분만 클라이언트 섬 |
| 읽기 API p95 | 300 ms | 서버 컴포넌트에서 병렬 fetch, 중복 호출 제거 |
| 번들 | 초기 JS 200 KB 이하(gzip) | Mermaid·KaTeX 동적 import, 관리자 화면 라우트 분할 |

## 8. 구현 순서와 현재 상태

1. ~~뼈대: 레이아웃(`<TopNav>`), 토큰 CSS, API 클라이언트 생성, 인증 미들웨어(401 리다이렉트).~~ 완료
2. ~~읽기 화면: 대시보드 → 로드맵 → 모듈 → 레슨(본문·공부법·자료).~~ 완료
3. ~~인증: 로그인·회원가입·이메일 인증·비밀번호 재설정·프로필.~~ 완료
4. ~~쓰기: 타이머·완료·퀴즈·복습.~~ 완료
5. ~~자료실·검색·리포트(모듈 리포트 화면 포함).~~ 완료
6. 관리자: ~~사용자·감사~~ 완료 / 콘텐츠·시스템 미구현
7. 다크 모드·i18n ~~기본~~ 완료 / ~~부하 테스트~~ 완료(docs/operations/perf-baseline.md) /
   Lighthouse 는 도구 미설치로 생략, LCP·CLS 는 Chromium 으로 직접 측정
   (docs/operations/lighthouse.md)

남은 것: `/admin/content`·`/admin/system`, Lighthouse 도구 도입(의존성 추가 결정 필요).

완료된 것 중 설계가 바뀐 것: OIDC 로그인 버튼은 `GET /api/v1/auth/providers`(설정된 제공자
목록)를 계약에 넣어 해결했고, 퀴즈 해설 Markdown 은 Server Action 이 렌더한 React 트리를
상태로 돌려주는 방식으로 해결했다(RSC 가 직렬화한다).

테스트: Vitest 단위·컴포넌트와 Playwright 두 스펙. `e2e/smoke.spec.ts` 는 **local**
모드 API 로(비로그인 화면 + axe), `e2e/journey.spec.ts` 는 **server** 모드 API 로
(AC-WEB.1 전체 흐름) 돌려야 한다. 자세한 것은 `web/README.md`.


### 레슨 이름과 API 응답 검증

복습, 학습 타이머, 완료 안내, 자료 목록은 `GET /api/v1/content/lesson-names`에서
필요한 레슨 이름을 고른다. 응답은 언어별로 캐시하며 기존 교육과정 공개 읽기 설정을
따른다. API와 웹을 따로 갱신하면 API를 먼저 배포한다. 구버전 API에서는 호출자가
기존의 이름 누락 표시를 사용한다.

웹 JSON 클라이언트는 OpenAPI에서 생성한 `responses.generated.json`으로 성공 응답을
검증한다. 실행 코드는 빌드 전에 생성하고 Edge에서는 컴파일 없이 실행한다.
런타임 계약은 `tests/test_api.py::test_openapi_snapshot`에서 확인하며,
계약 변경을 승인한 경우 기존 `RC_UPDATE_SNAPSHOTS=1` 절차로 함께 갱신한다.
CSV·이미지 같은 스트림은 별도 경로에서 처리한다.
