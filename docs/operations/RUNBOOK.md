# 운영 런북 (서버 모드)

자체 호스팅 서버 모드를 운영하는 사람을 위한 절차서다. 설계 근거는
`docs/architecture/operations.md`, 수용 기준은 PRD 부록 C.5(AC-OPS.1~4)에 있다.
로컬 모드(`rc` CLI)만 쓰는 경우 이 문서는 필요 없다.

전제: Docker 와 compose 플러그인, 저장소 체크아웃. 모든 명령은 저장소 루트에서 실행한다.

## 1. 구성

| 서비스 | 프로파일 | 역할 |
|---|---|---|
| `db` | (기본) | PostgreSQL 16.16. 볼륨 `dbdata`, 포트는 `127.0.0.1:5432` 에만 바인딩 |
| `migrate` | (기본) | 일회성 `alembic upgrade head`. `api` 는 이 서비스가 성공 종료한 뒤에 뜬다 |
| `api` | (기본) | `rc api serve`(uvicorn). `127.0.0.1:8000`, 헬스체크는 `/readyz` |
| `cli` | `cli` | `rc` 일회성 실행용. `up` 에는 포함되지 않는다 |
| `backup` | `ops` | cron 용 `pg_dump` 컨테이너(§4) |

`web` 과 리버스 프록시는 P2-4 이후에 추가된다.

## 2. 기동과 정지

비밀값에는 기본값이 없다. 설정하지 않으면 compose 가 모든 명령(`cli` 포함)을 거부한다(§8):

```bash
export RC_DB_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
export RC_AUTH_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
# 운영에서는 같은 값을 .env(커밋 금지)나 Docker secret 으로 둔다.
```

API 는 서버 모드(계정·세션 필수)로 뜬다. 첫 관리자는 `RC_AUTH_ADMIN_EMAIL` 로 가입 후 메일의
인증 링크를 누르면 승격된다(관리자가 아직 없을 때만). 메일이 없으면 가입 후
`docker compose run --rm api api promote-admin you@example.org` 로 승격한다(감사 로그에 기록).
이 명령은 이메일 인증을 마친 계정만 승격한다. 메일 서버가 없어 인증 링크를 받을 수 없는
환경에서는 주소 소유를 확인한 뒤 `--force` 를 붙인다.

서버는 `rc api serve` 로 띄운다. `uvicorn ...:create_app` 처럼 직접 띄워도 앱 팩토리가 같은
가드를 적용하지만(로그인 없는 local 모드를 루프백이 아닌 주소에 바인드하면 기동 거부),
`rc api serve` 가 설정 오류를 사람이 읽을 수 있는 메시지로 보여 준다.

```bash
docker compose up -d --wait api     # db -> migrate -> api, 전부 healthy 될 때까지 대기
docker compose ps                   # 상태 확인
docker compose logs -f api          # JSON 로그 추적
docker compose down                 # 정지 (볼륨 유지)
docker compose down -v              # 정지 + 데이터 삭제 (주의)
docker compose run --rm cli validate   # 콘텐츠 검증 같은 일회성 작업
```

스모크 점검: `bash scripts/smoke.sh` — 이미지를 새로 빌드해 스택을 올리고 `/healthz`, `/readyz`,
`/version`, `/openapi.json`, 자격 증명 없는 `/api/v1/courses` 401, 가입→로그인→세션으로
`/api/v1/courses` 200, `/metrics`, 요청 ID 에코, JSON 로그를 확인하고 내려놓는다. 비밀값이 없으면
일회용 임의 값을 만든다. `KEEP_UP=1` 을 주면 띄운 상태로 남긴다. 같은 스크립트가 CI 의 `smoke`
잡에서 돈다.

컨테이너 보안(서버 리뷰 SRV-09): `api`·`migrate` 는 읽기 전용 루트 파일시스템(`/tmp` 만 tmpfs,
`/data` 볼륨), `cap_drop: [ALL]`, `no-new-privileges`, 비루트 uid 10001 로 돈다. 이미지에도
`HEALTHCHECK` 가 있다.

## 3. 상태 점검

| 확인 | 명령 | 정상 |
|---|---|---|
| 프로세스 생존 | `curl -fsS localhost:8000/healthz` | `{"status":"ok"}` |
| 요청 처리 준비 | `curl -fsS localhost:8000/readyz` | `{"status":"ready", ...}`, DB·콘텐츠 색인 각각 `ok: true` |
| 버전 | `curl -fsS localhost:8000/version` | 배포한 버전 |
| 메트릭 | `curl -fsS localhost:8000/metrics` | Prometheus 텍스트. `RC_API_METRICS=0` 이면 404 |
| DB | `docker compose exec db pg_isready -U rc -d rc` | `accepting connections` |

`/metrics` 는 기본적으로 인증이 없다(내부망 전용). 셋 중 하나로 보호한다: ① 리버스 프록시에서
`/metrics` 를 외부에 노출하지 않는다(권장, compose 는 8000 을 `127.0.0.1` 에만 공개), ②
`RC_API_METRICS_TOKEN` 을 설정해 `Authorization: Bearer <토큰>` 을 요구한다(Prometheus
`authorization` 설정과 맞춘다), ③ `RC_API_METRICS=0` 으로 끈다. Compose는 두 값을 API 컨테이너에 전달한다.
이 설정은 Prometheus 엔드포인트에 적용되며, 관리자 모니터링 수집은 `RC_OPS_METRICS`로 제어한다.

`/readyz` 가 503 이면 본문의 `checks` 를 본다: `database` 실패는 DB 가 내려갔거나
`RC_DATABASE_URL` 이 틀린 것, `content` 실패는 `curriculum/` 로드 실패다(`rc validate` 로 확인).

로그는 한 줄 JSON이며 모든 요청에 `request_id` 가 있고 응답 헤더 `X-Request-ID` 와 같다.
장애를 추적할 때는 사용자에게 받은 요청 ID 로 로그를 검색한다.
`docker compose logs api | grep <request-id>`.

알림 기준(초기, operations.md §4): 5xx 비율 > 1%(5분), p95 > 500ms(10분), readiness 실패,
디스크 사용률 80%.

## 4. 백업

목표는 RPO 24시간, RTO 4시간이다(PRD 7절).

```bash
bash scripts/ops/backup.sh                       # backups/rc-<KST 시각+0900>.dump
BACKUP_DIR=/srv/backups RETENTION_DAYS=30 bash scripts/ops/backup.sh
docker compose --profile ops run --rm backup     # 저장소 없이 cron 에서 돌릴 때
```

- 형식은 `pg_dump -Fc`(압축 custom). 덤프는 실행 중인 `db` 서비스 안에서 뜨므로 클라이언트와
  서버 버전이 항상 일치한다.
- 두 백업 경로 모두 덤프를 `0600`으로 생성하며, 덤프가 성공하고 내용이 있을 때 최종
  파일명으로 옮긴다. 호스트 스크립트는 새 백업 디렉터리를 `0700`으로 생성한다.
  Compose 백업이 root로 실행될 때에는 바인드 마운트 디렉터리의 소유권을 덤프에 적용한다.
- 기존 백업을 정비하기 전에 정기 백업·외부 전송·복원에 사용하는 계정과 소유권을 확인한다.
  운영 변경 승인 후 전용 디렉터리는 `0700`, 기존 덤프는 `0600`으로 맞추고, 같은 계정으로
  `pg_restore --list`와 외부 전송이 가능한지 확인한다. Compose 작업의 바인드 마운트는
  작업 실행 계정이 쓸 수 있도록 미리 준비한다.
- 일정: 매일 02:00, 30일 보존 + 월 1회 1년(`RETENTION_DAYS` 로 호스트에서 조정).
- **덤프를 호스트 밖으로 보내야 백업이다.** 객체 저장소(S3 호환)에 서버 측 암호화로 올린다.
  `backups/` 는 `.gitignore` 에 있어 커밋되지 않는다.
- 업그레이드 전에는 `alembic upgrade` 직전에 한 번 더 받는다(operations.md §5).
- 콘텐츠는 git 이 원본이고, 정적 사이트는 재빌드 가능하므로 백업 대상이 아니다.

cron 예시(매일 02:00, 호스트):

```cron
0 2 * * * cd /srv/robotics-curriculum && BACKUP_DIR=/srv/backups bash scripts/ops/backup.sh >> /var/log/rc-backup.log 2>&1
```

## 5. 복구

```bash
bash scripts/ops/restore.sh backups/rc-20261111T020000+0900.dump
```

덤프에 있는 객체를 모두 지우고 다시 만든다(`pg_restore --clean --if-exists --exit-on-error`).
스크립트가 복구 전에 `api` 를 멈추고 끝나면 다시 띄운다. 확인 프롬프트를 건너뛰려면 `FORCE=1`.

복구 후 점검: `/readyz` 200, 샘플 조회(`curl -fsS localhost:8000/api/v1/progress/lessons`),
로그에 오류 없음.

부분 복구 실패(`pg_restore` 오류)로 끝나면 데이터베이스가 중간 상태일 수 있다. 그때는 빈 DB로
다시 시작한다: `docker compose down -v && docker compose up -d --wait db` 후 다시 복구.

## 6. 복구 리허설

릴리스마다 한 번 실행하고 결과를 남긴다(AC-OPS.4).

```bash
bash scripts/ops/restore_drill.sh
```

진행도 마커를 API로 기록 → 백업 → `DROP SCHEMA public` 으로 데이터 파괴 → 복구 →
`/readyz` 와 마커 생존을 확인하고 `docs/ops/restore-drills.md` 에 한 줄을 추가한다.
**파괴적이므로 리허설 환경에서만 실행한다.** CI 의 `restore-drill` 잡에서도 같은 스크립트가
돌기 때문에 스크립트가 썩지 않는다.

## 7. 업그레이드

```bash
git pull
BACKUP_DIR=/srv/backups bash scripts/ops/backup.sh   # 1. 스냅샷
docker compose build api                             # 2. 새 이미지
docker compose up -d --wait api                      # 3. migrate 가 먼저 돌고 api 재기동
curl -fsS localhost:8000/version                     # 4. 확인
```

마이그레이션은 하위 호환(expand → migrate → contract) 원칙이라 한 릴리스 범위에서는 되돌릴 수
있다. 되돌릴 때는 `docker compose run --rm --entrypoint alembic api downgrade -1` 후 이전
이미지로 되돌린다. 컬럼 삭제가 포함된 릴리스는 스냅샷에서 복구하는 쪽이 안전하다.

## 7.1 지속 배포 (pull 방식)

단일 호스트(홈서버, 소형 VPS)는 `scripts/ops/deploy_pull.sh` 를 cron 이나 systemd 타이머로 돌린다.
호스트가 바깥으로만 요청하므로 포트를 열거나 GitHub 에 비밀을 둘 필요가 없다.

```cron
*/5 * * * * umask 077 && /path/to/rc-deploy/scripts/ops/deploy_pull.sh >> /path/to/rc-deploy/deploy.log 2>&1
```

동작: `origin/main` 에 새 커밋이 있고 그 커밋의 GitHub Actions `CI` 가 `success` 일 때만 배포한다.
배포 전에 `scripts/ops/backup.sh` 로 백업하고, 빨리 감기로 받은 뒤 `docker compose up -d --build --wait web`
과 헬스 체크(`/readyz`, 웹 `/login`)를 통과해야 완료로 본다. 실패하면 이전 커밋으로 되돌려 다시 올린다.
설정은 스크립트 머리말의 `DEPLOY_*` 환경 변수를 본다(비공개 저장소는 `DEPLOY_GITHUB_TOKEN` 필요).
배포 체크아웃에는 `.env` 가 있어야 하고, 호스트별 덮어쓰기는 `docker-compose.override.yml` 에 둔다.

홈서버 운영 API는 호스트별 Compose 설정에서 `rc_app` 계정을 사용한다.
`RC_APP_DB_PASSWORD`는 권한이 `0600`인 운영 `.env`에 둔다. API 계정은
애플리케이션 테이블의 조회·추가·수정·삭제 및 시퀀스 사용 권한을 갖는다.
기동 검증에 필요한 `alembic_version`에는 조회 권한만 부여한다.
마이그레이션과 백업은 기존 운영 계정으로 실행한다. 운영 데이터베이스를 복구한
뒤에는 API를 재기동하기 전에 `rc_app`과 권한이 준비되었는지 확인한다.

## 8. 설정

주요 환경 변수(전체 표는 operations.md §6).

| 변수 | 기본값 | 설명 |
|---|---|---|
| `RC_DATABASE_URL` | compose 가 `postgresql://rc:***@db:5432/rc` 주입 | 미설정이면 로컬 SQLite |
| `RC_DB_PASSWORD` | **없음(필수)** | compose 의 DB 비밀번호. 미설정 시 compose 가 기동을 거부 |
| `RC_AUTH_SECRET` | **없음(필수)** | OIDC 진행 쿠키 서명 키. 모든 워커·레플리카에서 같은 값. OIDC 제공자가 설정돼 있는데 이 값이 없으면 기동을 거부한다 |
| `RC_AUTH_MODE` | 이미지·compose 에서 `server` | `local` 은 로그인 없이 모든 요청이 관리자 user 1 — 루프백 바인드에서만 허용 |
| `RC_API_ALLOW_REMOTE_LOCAL` | 미설정 | `1` 이면 local 모드를 루프백이 아닌 주소에 바인드하는 것을 허용(포트가 외부에 안 열린 경우만) |
| `RC_AUTH_ADMIN_EMAIL` | 비어 있음 | 이메일 인증을 마친 이 주소의 계정을 첫 관리자로 승격(관리자가 없을 때만) |
| `RC_PUBLIC_URL` | `http://localhost:3000` | 웹 주소(재설정 링크, OIDC 복귀) |
| `RC_AUTH_COOKIE_SECURE` | `1` | 세션 쿠키 `Secure`. `0` 은 HTTP 개발 전용 |
| `RC_SMTP_HOST` 외 `RC_SMTP_*` | 비어 있음 | 메일. 없으면 비밀번호 재설정·인증 메일 재전송 503, 이메일 인증 상태는 `unavailable` (§8.1) |
| `RC_AUTH_ALLOW_SIGNUP` | `1` | `0` 이면 공개 가입 요청을 거부 |
| `RC_AUTH_AUDIT_RETENTION_DAYS` | `90` | 감사 조회와 CSV에서 행위자 식별자를 숨기는 기준 일수 |
| `RC_AUTH_REQUIRE_VERIFIED_EMAIL` | `0` | `1` 이면 미인증 계정은 로그인·조회는 되고 학습 데이터 쓰기·PAT 발급이 403. SMTP 없이 `1` 이면 기동을 거부 |
| `RC_PUBLIC_CONTENT` | `0` | `1` 이면 커리큘럼(코스·모듈·레슨·자료·검색)의 GET 을 익명에 공개(ADR 0016). 진행도·노트·퀴즈·리포트·`/me`·`/admin`·`/roadmap`·모든 쓰기는 계속 세션 필요. 웹의 색인 허용도 이 값을 따른다 |
| `RC_PUBLIC_URL` (web 에도) | `http://localhost:3000` | canonical·hreflang·`sitemap.xml`·`robots.txt`·OpenGraph 의 기준 주소. api 와 web 양쪽에 같은 값을 준다 |
| `RC_OIDC_PROVIDERS` | 비어 있음 | OIDC 제공자 JSON(ADR 0010) |
| `RC_CURRICULUM_DIR` | 이미지의 `/app/curriculum` | 콘텐츠 경로 |
| `RC_DATA_DIR` | `/data` | 로컬 모드 데이터 디렉터리 |
| `RC_API_HOST` / `RC_API_PORT` | `0.0.0.0` / `8000` | 바인딩 |
| `RC_API_LOG_LEVEL` | `info` | 로그 수준 |
| `RC_API_METRICS` | `1` | `0` 이면 `/metrics` 404 |
| `RC_API_METRICS_TOKEN` | 비어 있음 | 설정하면 `/metrics` 가 해당 베어러 토큰을 요구(미설정 시 무인증) |
| `RC_DEFAULT_LANG` | `en` | 언어를 밝히지 않은 요청(`?lang=`·`Accept-Language` 없음)에 API 가 답하는 언어. `ko` 또는 `en` (ADR 0018). 웹 화면의 기본 언어는 영어로 고정이고 이 값과 무관하다 |
| `RC_TIMEZONE` | `Asia/Seoul` | 서비스 시간대(IANA 이름). 아래 "시간대" 참고. compose 가 모든 컨테이너의 `TZ` 에도 같은 값을 넣는다 |
| `RC_OPS_METRICS` | `1` | 요청 집계·실패 기록·방문 집계를 저장한다(`/admin/monitoring`, ADR 0017). `0` 이면 끄고 화면은 404 |
| `RC_API_TRUSTED_PROXIES` | `127.0.0.1,::1` (compose: 사설 대역 포함) | `X-Forwarded-For` 로 브라우저 주소를 알려 줄 수 있는 프록시(웹 컨테이너, 리버스 프록시)의 주소·CIDR 목록. 아래 "클라이언트 주소" 참고 |

비밀은 환경 변수 또는 Docker secret 으로 주입하고 저장소에 커밋하지 않는다. `.env` 는 읽지도
커밋하지도 않는다(`.env.example` 만 둔다).

### 감사 로그 원본 익명화

조회와 CSV는 설정한 기간이 지난 행위자 정보를 숨긴다. 원본의 행위자 ID와 IP도
지워야 하는 환경에서는 실행 전에 기존 일정과 보존 정책을 확인한다. 다음 명령은
API 컨테이너의 DB와 `RC_AUTH_AUDIT_RETENTION_DAYS` 설정을 사용한다.

```bash
docker compose exec -T api rc api anonymize-audit
docker compose exec -T api rc api anonymize-audit --apply
```

첫 명령은 대상 수를 출력한다. 적용 시 기준 시각보다 오래된 행의 행위자 ID와 IP만
지운다. 작업 시간·유형·대상 및 감사 행은 유지한다. 이미 처리된 행은 재실행해도
변경되지 않는다. 원본 식별자는 코드 롤백으로 되돌릴 수 없으므로 백업 보존 정책도
함께 확인한다.

정책에 따라 실행이 승인됐다면 기존 호스트 cron 또는 systemd 타이머에 등록하고
실패 종료를 모니터링한다. 다음은 매일 03:00에 실행하는 cron 예시다.

```cron
0 3 * * * cd /srv/robotics-curriculum && docker compose exec -T api rc api anonymize-audit --apply >> /var/log/rc-audit-retention.log 2>&1
```

### 시간대 (`RC_TIMEZONE`)

서비스 전체가 **한국 표준시(KST, `Asia/Seoul`)** 로 돈다. 값 하나(`RC_TIMEZONE`)가 정하는 것:

| 대상 | KST 로 바뀐 것 |
|---|---|
| 컨테이너(api·web·db·migrate·backup·cli) | `TZ` — 컨테이너 시계, `date`, 프로세스의 현지 시각 |
| PostgreSQL | `timezone`·`log_timezone` — 서버 로그와 `psql` 에서 보이는 시각 |
| API | 하루의 경계: 방문 집계의 날짜, 가입 추이, 주간 리포트의 주, 학습 연속일, 복습 "오늘", 30일 차트의 일 구분 |
| API 로그 | `ts` 필드가 `2026-11-22T19:11:34.120+09:00` 형식 |
| 감사 로그 CSV | `at` 열이 `+09:00` 시각 |
| 웹 화면 | 모든 날짜·시각 표시, 감사 로그 날짜 필터(고른 날의 KST 자정부터) |
| 운영 스크립트 | 백업 파일 이름(`rc-20261122T020000+0900.dump`), 배포·복구 리허설 로그 시각 |

바뀌지 않는 것: **DB 에 저장된 시각**(절대 시각이라 시간대가 없다), API 응답의 시각(ISO 8601, 오프셋 포함),
요청 집계의 시간 버킷(절대 시각 — KST 는 정시 단위 오프셋이라 화면의 시간 구분과 일치한다).

확인:

```bash
docker compose exec api date                      # … KST …
docker compose exec db psql -U rc -d rc -tAc "show timezone"   # Asia/Seoul
docker compose logs --tail 1 api                  # "ts":"…+09:00"
```

알아 둘 점:

- 다른 시간대로 운영하려면 `.env` 에 `RC_TIMEZONE=<IANA 이름>` (예: `UTC`, `America/New_York`). 약어(`KST`)나
  오프셋(`+09:00`)은 받지 않는다 — API 가 시작을 거부한다.
- 이 변경 전에 쌓인 방문 집계(`ops_page_views` 등)는 UTC 날짜로 저장돼 있다. 집계라서 다시 나눌 수
  없으므로, 전환 전후 하루 이틀은 날짜 경계에서 최대 9시간 어긋난다.
- 기존 백업 파일(`…Z.dump`)은 그대로 복구할 수 있다. 보존 기간 정리는 파일 이름이 아니라 수정 시각으로 한다.
- 호스트의 cron(배포, 백업)은 호스트 시간대로 돈다. 이 서버의 호스트는 이미 `Asia/Seoul` 이다
  (`timedatectl`).

### 클라이언트 주소 (`RC_API_TRUSTED_PROXIES`)

브라우저는 API 를 직접 부르지 않고 웹 서버가 대신 부른다. 그래서 API 가 연결의 상대 주소를 그대로
쓰면 **모든 요청이 웹 서버에서 온 것**이 된다 — 감사 로그와 "로그인한 기기"의 IP 가 전부 웹
컨테이너 주소가 되고, 주소별 로그인 실패 제한이 모든 방문자를 한 사람으로 센다.

- 웹은 받은 `X-Forwarded-For` 와 브라우저의 `User-Agent` 를 API 호출에 그대로 실어 보낸다.
- API 는 **연결 상대가 `RC_API_TRUSTED_PROXIES` 안에 있을 때만** 그 헤더를 믿고, 오른쪽에서부터
  읽어 우리 프록시가 아닌 첫 주소를 클라이언트로 본다. 클라이언트가 지어낸 값은 그 왼쪽에 있어
  닿지 않는다.
- compose 기본값은 루프백과 사설 대역(Docker 네트워크)이다. api 포트는 호스트 루프백에만
  열려 있으므로 이 호스트 밖에서는 API 에 직접 닿을 수 없다. API 를 다른 네트워크에 노출한다면
  이 값을 웹·프록시의 실제 주소로 좁혀야 한다.
- **웹 앞에는 `X-Forwarded-For` 를 쓰는 리버스 프록시가 있어야 한다**(Caddy, nginx, cloudflared
  모두 기본으로 쓴다). 웹을 인터넷에 직접 노출하면 방문자가 그 헤더를 지어낼 수 있다.

확인: 로그인한 뒤 프로필의 "로그인한 기기" 또는 `/admin/audit` 의 IP 가 자신의 공인 주소인지 본다.
`127.0.0.1` 이나 `172.x` 가 보이면 프록시 주소가 목록에 없거나 프록시가 헤더를 쓰지 않는 것이다.

## 8.1 이메일 인증 켜기

SMTP 를 설정하지 않은 서버는 인증 링크를 **보낼 수 없다**. 그래서 가입 응답과 `GET /api/v1/me` 의
`email_verification` 이 `unavailable` 이 되고, 웹은 "인증 메일을 보냈습니다" 안내·미인증 배너·재전송
버튼을 아예 보여 주지 않는다(없는 메일을 기다리게 하지 않는다). 계정은 그대로 쓸 수 있다.

메일을 켜려면:

1. SMTP 변수를 넣는다. 최소 `RC_SMTP_HOST`, 보통 함께 쓰는 것:

   | 변수 | 예 | 비고 |
   |---|---|---|
   | `RC_SMTP_HOST` | `smtp.gmail.com` | 필수. 이 값이 없으면 메일 기능 전체가 꺼진다 |
   | `RC_SMTP_PORT` | `587` | 기본 587(STARTTLS) |
   | `RC_SMTP_USER` | `robot@example.org` | 인증이 필요한 경우 |
   | `RC_SMTP_PASSWORD` | 앱 비밀번호 | Docker secret 또는 환경 변수로만. 저장소에 커밋하지 않는다 |
   | `RC_SMTP_FROM` | `no-reply@example.org` | 보내는 주소. 미설정 시 `no-reply@localhost` |
   | `RC_SMTP_STARTTLS` | `1` | `0` 은 평문 SMTP(사내망 릴레이) |
   | `RC_PUBLIC_URL` | `https://learnrobotics.example.com` | 메일 안의 링크가 가리킬 웹 주소. 틀리면 링크가 열리지 않는다 |

   - **Gmail:** 2단계 인증을 켜고 *앱 비밀번호*를 발급해 `RC_SMTP_PASSWORD` 에 넣는다. 계정
     비밀번호는 거부된다. `RC_SMTP_HOST=smtp.gmail.com`, `RC_SMTP_PORT=587`,
     `RC_SMTP_USER` 는 해당 Gmail 주소, `RC_SMTP_FROM` 도 같은 주소로 둔다(다른 주소는 스팸 처리된다).
   - **일반 SMTP / 메일 발송 서비스:** 제공자가 준 호스트·포트·사용자·비밀번호를 그대로 넣고,
     `RC_SMTP_FROM` 은 그 제공자에서 검증한 도메인의 주소로 한다(SPF·DKIM).

2. 설정을 확인한다. DB 에 아무것도 쓰지 않고 한 통만 보낸다:

   ```bash
   docker compose run --rm cli api send-test-email you@example.org
   # 또는 로컬에서: uv run rc api send-test-email you@example.org
   ```

   실패하면 호스트·포트·자격 증명·방화벽을 그 순서로 확인한다. 성공하면 가입·비밀번호 재설정
   메일도 나간다.

3. API 를 다시 시작한다. 이제 `email_verification` 이 `pending` 으로 바뀌고 웹이 미인증 배너와
   "인증 메일 다시 받기" 버튼을 보여 준다. 이전에 가입한 계정은 그 버튼으로 링크를 받는다.

4. (선택) 인증을 **강제**하려면 `RC_AUTH_REQUIRE_VERIFIED_EMAIL=1` 을 켠다. 미인증 계정은 로그인과
   조회는 되지만 학습 데이터 쓰기와 PAT 발급이 403(problem+json, 재전송 안내 포함)이 된다.
   SMTP 없이 이 값을 `1` 로 두면 아무도 통과할 수 없으므로 서버가 기동을 거부한다.

## 8.2 커리큘럼 공개하기 (SEO)

공개 배포는 `RC_AUTH_MODE=server` 라서 크롤러가 로그인 화면만 본다. 커리큘럼을 검색·링크 가능하게
하려면:

1. `.env` 에 `RC_PUBLIC_CONTENT=1` 과 `RC_PUBLIC_URL=https://<공개 주소>` 를 넣는다.
   `docker-compose.yml` 이 **두 값을 api 와 web 양쪽에** 넘긴다 — api 는 익명 읽기를 열고, web 은
   그 페이지를 색인 가능하게 만들고 canonical·hreflang·사이트맵을 그 주소로 만든다. 한쪽만 받으면
   어긋나므로(web 만 → 색인 허용인데 API 가 401), compose 를 쓰지 않고 직접 띄울 때는 **두 프로세스
   모두에** 두 변수를 주어야 한다. compose 전달은
   `tests/test_server_review.py::test_compose_passes_the_public_content_settings_to_api_and_web`
   가 고정한다.
   다음 명령으로 실제로 전달되는지 확인할 수 있다(컨테이너를 띄우지 않는다):

   ```bash
   docker compose config | grep -E 'RC_PUBLIC_(CONTENT|URL)'   # api·web 각각 한 줄씩, 총 4줄
   ```
2. 확인:

   ```bash
   curl -s https://<주소>/robots.txt          # Disallow: / 가 아니어야 한다
   curl -s https://<주소>/sitemap.xml | grep -c '<url>'   # 0 이 아니어야 한다
   curl -s https://<주소>/api/v1/progress/status -o /dev/null -w '%{http_code}\n'  # 401 이어야 한다
   ```

   마지막 줄이 200 이면 **개인 데이터가 공개된 것**이므로 즉시 `RC_PUBLIC_CONTENT` 를 내린다.
3. 끄려면 `RC_PUBLIC_CONTENT=0` 으로 되돌리고 재시작한다. `robots.txt` 가 `Disallow: /` 로 돌아가고
   모든 페이지가 `noindex` 가 된다. 이미 색인된 페이지는 검색 엔진이 다시 크롤링할 때까지 남는다.

4. **검색 엔진에 등록한다(선택이지만 색인 속도가 크게 달라진다).** 공개 후에도 검색 엔진은 이
   사이트를 모른다. 소유 확인 토큰을 `.env` 에 넣고 재시작한 뒤, 각 도구에서 사이트맵을 제출한다.

   | 변수 | 어디서 받나 | 넣을 값 |
   |---|---|---|
   | `RC_GOOGLE_SITE_VERIFICATION` | Google Search Console → 속성 추가(URL 접두어) → HTML 태그 | `<meta name="google-site-verification" content="…">` 의 `content` 값 |
   | `RC_NAVER_SITE_VERIFICATION` | 네이버 서치어드바이저 → 사이트 등록 → HTML 태그 | `<meta name="naver-site-verification" content="…">` 의 `content` 값 |

   ```bash
   curl -s https://<주소>/ | grep -o '<meta name="[a-z-]*site-verification"[^>]*>'   # 넣은 토큰이 보여야 한다
   ```

   확인이 끝나면 두 도구 모두에 `https://<주소>/sitemap.xml` 을 제출한다. 사이트맵은 영어 주소(기본,
   매개변수 없음)와 한국어 주소(`?lang=ko`)를 각각 싣는다(ADR 0018). 색인을 앞당기려면 Search Console 의
   URL 검사에서 `https://<주소>/`, `https://<주소>/tutorials`, `https://<주소>/guide` 와 각각의
   `?lang=ko` 주소의 색인을 직접 요청한다. 네이버 서치어드바이저에서는 "요청 → 웹 페이지 수집"에
   `?lang=ko` 주소를 넣는다. 토큰은 비밀이 아니다
   (페이지 소스에 그대로 나간다). 값을 비우면 태그가 사라지고, 그러면 소유 확인도 풀린다.
   **사이트맵의 수정일(`lastmod`, ADR 0022).** 배포 스크립트가 빌드 전에
   `python3 scripts/ops/content_dates.py` 로 파일별 마지막 커밋 날짜를 `curriculum/.lastmod.json` 에
   기록하고, 사이트맵과 레슨 화면이 그 날짜를 쓴다. 스크립트를 쓰지 않는 배포에서는 `lastmod` 가 빠질
   뿐 다른 영향은 없다. 확인:

   ```bash
   curl -s https://<주소>/sitemap.xml | grep -c '<lastmod>'            # 0 이 아니어야 한다
   curl -s https://<주소>/sitemap.xml | python3 -c "import sys,xml.dom.minidom as m; m.parse(sys.stdin); print('ok')"
   ```

   둘째 줄은 사이트맵이 올바른 XML 인지 본다. 2026-11-29 이전 버전은 매개변수가 둘인 주소
   (`?course=…&lang=ko`)의 `&` 를 이스케이프하지 않아 파일 전체가 잘못된 XML 이었다. 그 시기에 Search
   Console 이나 네이버에 사이트맵을 제출했다면 "읽을 수 없음"으로 남아 있을 수 있으니 다시 제출한다.

   **배포 뒤 크롤러 관점 점검.** 배포 스크립트가 `scripts/ops/seo_audit.py` 를 돌려 `deploy.log` 에
   `seo audit: ok` 또는 `FAILED` 를 남긴다(실패해도 배포는 되돌리지 않는다). 실패하면 배포 디렉터리의
   `seo-audit.log` 를 본다. 손으로 돌릴 때: `python3 scripts/ops/seo_audit.py --base-url https://<주소>`.
   바꾸기 전에 확인할 것은 `SEO_REGRESSION_CHECKLIST.md`, 2026-11-29 사고 기록은 `SEO_AUDIT.md`.

4-A. **바뀐 주소를 알린다(IndexNow, 선택, ADR 0021).** `.env` 에 `RC_INDEXNOW_KEY` 를 넣으면
   (`openssl rand -hex 16` 으로 만든다) 웹이 `/indexnow-key.txt` 로 키를 내보내고, 배포 스크립트가
   배포에 성공할 때마다 사이트맵의 주소를 네이버·Bing·Yandex 에 알린다. Google 은 IndexNow 를 받지
   않으므로 위 4번(Search Console)이 따로 필요하다.

   ```bash
   curl -s https://<주소>/indexnow-key.txt                      # 넣은 키가 보여야 한다
   RC_INDEXNOW_KEY=<키> python3 scripts/ops/indexnow.py --base-url https://<주소> --dry-run
   grep indexnow deploy.log | tail -3                           # 배포 뒤: "indexnow: announced"
   ```

   **순위에 대해.** 여기까지가 사이트가 할 수 있는 일이다(색인 허용, 제목·설명, 구조화 데이터,
   사이트맵, 내부 링크, 알림). 특정 검색어의 순위는 검색 엔진이 정하며, 주로 다른 사이트가 이 사이트를
   얼마나 링크하는지와 시간이 좌우한다. Search Console 의 "실적" 보고서에서 검색어별 노출·순위를 본다.

5. **공유 미리보기 확인.** 카카오톡·슬랙 등은 링크를 한 번 긁으면 결과를 캐시한다. 제목·설명·
   이미지(`/og-image.png`)를 바꾼 뒤 미리보기가 그대로면 각 서비스의 캐시 초기화 도구를 쓴다
   (카카오: 공유 디버거의 캐시 초기화).

익명 방문자의 `/` 는 대시보드가 아니라 **공개 랜딩 페이지**다(코스·모듈 목록, 색인 대상). 로그인한
사람에게는 그대로 자기 대시보드가 나온다.

API·`/metrics`·DB 는 이 플래그와 무관하게 계속 비공개다. 브라우저는 API 를 직접 부르지 않는다.

## 8.3 관리자 콘솔

`/admin` 은 `admin` 역할만 볼 수 있다(첫 관리자는 `RC_AUTH_BOOTSTRAP_ADMIN_EMAIL` 또는
`rc api promote-admin <email>`).

| 화면 | 쓰임 |
|---|---|
| `/admin` 개요 | 확인이 필요한 항목(로그인 실패, 미인증·비활성 계정, 메일 미설정, 콘텐츠 로드 실패), 계정·세션·로그인 집계, 최근 7일 학습 활동, 14일 가입 추이, 시스템 설정 |
| `/admin/users` | 이메일·이름 검색, 역할·상태·인증 필터. 필터는 URL 에 있어 그대로 공유할 수 있다 |
| `/admin/users/{id}` | 한 계정의 세션·API 토큰·외부 로그인·학습·최근 기록. 역할·상태 변경, 모든 기기 로그아웃, API 토큰 전부 폐기, 비밀번호 재설정 메일 발송 |
| `/admin/audit` | 동작 접두어(`user.`, `auth.login`)·행위자·대상·기간 필터와 CSV 내려받기(최대 10,000행) |

자주 하는 일:

- **"로그인이 안 돼요"** — `/admin/users` 에서 이메일로 찾아 상세로 들어간다. 상태가 비활성인지,
  로그인 실패(24시간)가 몇 건인지 본다. 필요하면 재설정 메일을 보낸다(메일이 설정된 서버만).
- **계정 탈취 의심** — 상세에서 "모든 기기 로그아웃"과 "API 토큰 모두 폐기"를 누르고, 필요하면
  상태를 비활성으로 바꾼다(비활성은 세션·토큰을 함께 끊는다). 그 뒤 "이 사용자의 기록 전체 보기".
- **누가 권한을 바꿨나** — `/admin/audit?action=user.role`.
- **무차별 대입 의심** — `/admin/audit?action=auth.login.failed` 에서 IP 를 본다.

개요의 숫자는 요청마다 DB 에서 읽는 요약이다. 알림과 시계열은 `/metrics`(Prometheus)를 쓴다.
관리자가 한 조회(개요, 사용자 검색·상세, 감사 로그 조회·내보내기)도 감사 로그에 남는다.

## 8.4 모니터링 (`/admin/monitoring`)

관리자 화면에서 서비스 상태와 지표를 본다. 무엇을 저장하고 무엇을 저장하지 않는지는 ADR 0017.

| 구역 | 보는 것 | 출처 |
|---|---|---|
| 확인이 필요한 항목 | 임계값을 넘은 지표 | 아래 전부 |
| 핵심 지표(KPI) | DAU·WAU·MAU와 고착도, 가입, 방문→가입, 활성화율, 1주차 유지율, 학습량, 퀴즈 정답률 | 세션·계정·진행도 |
| 시스템 자원 | CPU 부하·사용률, 메모리, 스왑, 디스크, 온도, 열린 파일, 가동 시간, DB 응답 시간·크기·연결 | 조회 시점에 `/proc`·`/sys`·DB 에서 읽음 |
| API 트래픽 | 요청 수, 성공률, p50·p95·p99, Apdex, 오류 예산(목표 99.9%), 라우트별 순위 | `ops_request_stats` (시간 단위) |
| 실패한 요청 | 5xx 로 끝난 요청의 시각·경로·예외·요청 ID | `ops_request_errors` |
| 방문 | 일별 조회 수·순 방문자, 봇 조회, 많이 본 페이지, 유입 경로, 언어 | `ops_page_views` 등 |

임계값(주의 / 위험): 디스크 80% / 90%, 메모리 85% / 95%, 스왑 50% / 80%, 코어당 부하 1.0 / 2.0,
온도 80°C / 90°C, 열린 파일 70% / 90%, DB 연결 70% / 90%, 5xx 비율 1% / 5%, p95 1초 / 3초,
오류 예산 사용 75% / 100%.

읽는 법과 한계:

- **실패한 요청에서 원인 찾기** — 요청 ID 를 복사해 서버 로그에서 찾는다:
  `docker compose logs api | grep <요청 ID>`. 전체 스택은 로그에 있고 화면에는 예외 종류와 메시지만 있다.
- **성공률은 5xx 만 실패로 센다.** 4xx(틀린 비밀번호, 없는 페이지)는 옆에 따로 나온다. 공개 배포에서는
  익명 독자의 진행도 조회가 401 이라 4xx 가 늘 많다 — 정상이다.
- **날짜는 서비스 시간대(KST) 기준이다.** 하루는 KST 자정에 바뀐다.
- **순 방문자는 날짜별로만 정확하다.** 식별값이 매일 바뀌므로 "기간 순 방문자"가 아니라 일별 합이다.
  로그인 계정의 DAU·WAU·MAU 는 세션 사용 기록에서 따로 센다.
- **시스템 값은 컨테이너에서 읽는다.** 부하·메모리·온도는 호스트 값이고 디스크는 데이터 볼륨이다.
  온도 센서가 없는 서버(대부분의 VPS)에서는 "읽을 수 없음"으로 나온다.
- **요청 집계는 15초마다 저장된다.** API 가 비정상 종료하면 마지막 주기만큼 빠진다. 정상 종료(배포)는
  남은 것을 쓰고 끝난다.
- **알림은 없다.** 화면을 보는 사람이 있어야 한다. 알림이 필요하면 `/metrics` 를 Prometheus 로 긁는다.
- 보존: 요청 집계 90일, 실패 기록 30일(최대 5,000건), 방문 집계 400일, 방문자 해시 35일. 자동으로 지운다.
- 방문이 0 으로 나오면 `RC_API_TRUSTED_PROXIES` 에 웹 컨테이너 주소가 들어 있는지 본다(§8 "클라이언트
  주소") — 수집 엔드포인트는 신뢰하는 프록시에서 온 연결만 받는다.

## 9. 자주 겪는 문제

| 증상 | 원인 | 대응 |
|---|---|---|
| `api` 가 unhealthy 로 재시작 | `migrate` 실패 또는 DB 미기동 | `docker compose logs migrate db` |
| `migrate` 가 즉시 실패 | `RC_DATABASE_URL` 오류, DB 미준비 | `docker compose exec db pg_isready -U rc -d rc` |
| `/readyz` 503, `content` 실패 | 콘텐츠 로드 오류 | `docker compose run --rm cli validate` |
| `backup.sh` 가 "db 서비스가 실행 중이 아님" | 스택 미기동 | `docker compose up -d --wait db` |
| 포트 5432/8000 충돌 | 호스트에 다른 서비스 | compose 의 포트 매핑 변경 |
| 디스크 부족 | 덤프·로그 누적 | `RETENTION_DAYS` 조정, 덤프를 외부 저장소로 이전 |


### 런타임 이미지 보안 갱신

API·CLI·웹·PostgreSQL 이미지는 확인한 베이스에서 빌드하며 Debian 저장소가
제공하는 패키지 업데이트를 런타임 빌드에 적용한다. 패치 적용 여부를 다시 확인할
때는 빌드 캐시 없이 이미지를 만들고 후보 이미지 디제스트를 기준으로 검사한다.
PostgreSQL은 16 계열과 기존 데이터 볼륨 경로를 유지한다. DB 이미지 전환 전에
백업과 롤백에 사용할 이전 이미지 식별자를 확인하고, 복구 리허설은 격리 환경에서 실행한다.

2026-12-06 후보의 Critical 스캔 결과를 Debian 권고 및 이미지 패키지와 대조했다.
API·웹의 Bookworm `zlib1g` 탐지는 MiniZip 관련 CVE다. Debian Bookworm의
해당 소스 패키지는 MiniZip을 빌드하지 않으며, 후보 API·웹 이미지의 패키지와
라이브러리 경로에도 MiniZip이 없었다. API의 Bookworm SQLite 및 DB의 libxml2
항목은 해당 배포판에서 공급업체 수정판이 확인되지 않았다. 릴리스 전 잔여 위험의
적용 범위와 수용 여부를 릴리스 기록에 남기고 새 이미지에서 스캔을 다시 실행한다.
[MiniZip](https://security-tracker.debian.org/tracker/CVE-2023-45853) ·
[SQLite](https://security-tracker.debian.org/tracker/CVE-2025-7458) ·
[libxml2](https://security-tracker.debian.org/tracker/CVE-2026-6653)
