<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

# moojigae 프로젝트 작업 규칙

이 문서는 `moojigae` 저장소에서 작업하는 에이전트가 지켜야 할 프로젝트 고유 규칙을 정리한다. Orca 역할 분담(Gemini Neon 3단계: 대화·코딩·검토)의 공통 절차는 전역 `~/.gemini/GEMINI.md`를 따른다.

- 상단의 `nextjs-agent-rules`·`nextjs-agent-upgrade` 블록은 `next dev`가 자동 관리하므로 삭제하거나 수정하지 않는다.
- 아키텍처, DB 스키마·마이그레이션, 데이터 수집, 추천 로직 상세는 `docs/DEVELOPMENT.md`, 서비스 개요는 `README.md`를 참고한다.
- 비밀값(`.env.local`, `.env`, API 키, `SUPABASE_SERVICE_ROLE_KEY`)은 절대 커밋하거나 로그·문서에 노출하지 않는다.

## 1. 빌드·린트·테스트·개발 서버 명령

### Windows PowerShell 주의사항

- 이 환경의 Windows PowerShell에서는 실행 정책(`ExecutionPolicy`) 때문에 `npm` / `npx` 대신 **`npm.cmd` / `npx.cmd`**를 사용한다. (macOS·Linux 및 GitHub Actions CI에서는 `npm` / `npx` 사용)
- 새 Git/Orca 워크트리에는 `node_modules`가 없으므로 최초 1회 `npm.cmd ci`를 먼저 실행한다.

### 기본 검증 명령 (코딩 워커 필수 실행·보고)

코드나 설정을 바꾼 뒤에는 아래 명령을 실행하고 **실행한 명령어와 통과 여부**를 반드시 보고한다. (아래 명령은 모두 `.env.local`이나 비밀값 없이 실행된다.)

| 목적 | Windows PowerShell 명령 | 비고 |
| --- | --- | --- |
| 의존성 설치(새 워크트리) | `npm.cmd ci` | `node_modules` 없을 때 1회 |
| 린트 | `npm.cmd run lint` | ESLint (`supabase/functions/**` 제외) |
| 타입 검사 | `npx.cmd next typegen` 후 `npx.cmd tsc --noEmit` | Next.js 라우트 타입 생성 포함 |
| 단위 테스트 | `npm.cmd test` | `src/lib/*.test.ts`, `supabase/functions/*/*.test.ts` |
| DB 함수 테스트 | `npm.cmd run test:db` | PGlite 메모리 Postgres로 전체 마이그레이션·RPC 검증 |
| 프로덕션 빌드 | `npm.cmd run build` | Next.js Turbopack 빌드·프리렌더 확인 |

- **필수 검증 범위**
  - 일반 앱 코드·UI·유틸 수정: `lint` → `next typegen` → `tsc --noEmit` → `test` → `build` 통과 필수.
  - `supabase/migrations/`, DB RPC, 일정 항목·추천·그룹 흐름 수정: 위 항목에 더해 **`npm.cmd run test:db` 통과 필수**.
  - 문서만 수정한 경우: 코드 파일을 건드리지 않았음을 명시하고, 검증을 생략했다면 사유를 보고한다.
- **참고(CI & 특수 영역)**
  - `dev`·`main` 대상 PR에서는 `.github/workflows/ci.yml`이 `lint`, `next typegen` + `tsc --noEmit`, `test`, `test:db`를 자동 실행하며, 프리뷰/운영 빌드는 Vercel이 담당한다.
  - `supabase/functions/*/index.ts`는 Deno 진입점이므로 로컬 Node 테스트 대상이 아니다. 로직은 `parse.ts`·`collector.ts`로 분리해 `npm.cmd test`로 검증하고, 배포 후 `?limit=3` 등으로 동작을 확인한다.
  - 운영 DB 마이그레이션 적용(`supabase db push`)은 사용자 승인 후 진행한다.

### 개발 서버 실행 (웹 화면 확인용)

- 기본 실행: `npm.cmd run dev` (`http://localhost:3000`, 포트 충돌 시 `npx.cmd next dev -p <포트>`)
- 로그인·Supabase 조회·추천 계산이 필요한 화면은 `.env.local`이 필요하다(`.env.example` 참고). 새 워크트리에 `.env.local`이 없으면 공개 화면 범위만 확인하거나, 필요한 경우 사용자에게 확인을 요청한다.

## 2. 브랜치·작은 기능 단위 커밋·검토·화면 확인 흐름

1. **브랜치 기준**: `main` ← `dev` ← 작업 브랜치(`feature/*`, `fix/*`, `docs/*`, `chore/*` 등). 기능·수정 PR은 기본적으로 `dev`를 대상으로 연다.
2. **작은 기능 단위 작업**: 한 번의 작업·커밋에는 하나의 명확한 기능이나 수정만 담는다. 커밋 메시지는 기존 이력에 맞춰 간결한 한국어 현재형 한 줄로 작성한다(예: `다크모드 날짜·드롭다운·버튼 UI와 일정 시각 선택 버그를 고친다`).
3. **웹 화면 확인(UI 변경 시)**: `src/app/`·컴포넌트·스타일 등 화면이 바뀌는 작업은 개발 서버(`npm.cmd run dev`)를 띄운 뒤 Orca 내장 브라우저(`orca-cli`)로 **모바일·데스크톱** 두 크기에서 캡처해 이상 여부를 확인한다. 환경변수·인증 제약 등으로 일부 화면을 확인하지 못하면 확인한 범위와 미확인 사유를 보고한다.
4. **커밋 전 diff 검토**: 커밋하기 전에 코딩에 참여하지 않은 **새 `Gemini Neon` 워커**에게 이번 `git diff`만 읽기 전용으로 검토(심각한 문제 최대 3건)받는다. 타당한 지적만 기존 코딩 워커가 수정하고 검증 명령을 다시 통과시킨 뒤 커밋한다.
5. **커밋·푸시·PR 제한**: 명시적인 지시가 없는 한 코딩·검토 워커는 `git commit`, `git push`, PR 생성을 수행하지 않고 작업트리에 변경분만 남긴다.

## 3. 5시간 한도 계정 교대 인수인계 (`HANDOFF.md`)

- `HANDOFF.md`는 저장소 루트의 **로컬 전용 인수인계 파일**로 운영한다(`.gitignore`의 `/HANDOFF.md`로 추적 제외 — 저장소에 커밋하지 않는다).
- **새 세션 이어받기**: 세션을 시작하면 루트의 `HANDOFF.md`(존재할 때), 현재 브랜치, `git status`, `git diff`를 먼저 확인해 맥락을 파악한다.
- **교대 전 작성·갱신**: 계정 교대나 세션 종료 전에는 기존 `HANDOFF.md` 내용을 함부로 지우지 말고 아래 5개 항목이 최신 상태가 되도록 정리한다.
  1. **현재 브랜치**: `git branch --show-current` 및 커밋/미커밋 변경 상태
  2. **한 일**: 완료한 작업과 수정·추가한 파일
  3. **실행한 검증 명령·결과**: 실행한 명령어, 통과/실패 여부, 웹 화면 캡처 확인 결과
  4. **남은 일**: 다음 세션에서 바로 이어서 해야 할 작업(우선순위 순)
  5. **주의할 점**: 미해결 이슈, 커밋 전 diff 검토 여부, DB 마이그레이션·`.env.local` 등 주의사항
