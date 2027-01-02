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

이 문서는 `moojigae` 저장소에서 작업하는 에이전트가 지켜야 할 프로젝트 고유 규칙을 정리한다. Orca 역할 분담(Gemini Neon 3단계: 대화·코딩·검토 + 극단 최소형 자동화)의 공통 절차는 전역 `~/.gemini/GEMINI.md`를 따른다.

- 상단의 `nextjs-agent-rules`·`nextjs-agent-upgrade` 블록은 `next dev`가 자동 관리하므로 삭제하거나 수정하지 않는다.
- 아키텍처, DB 스키마·마이그레이션, 데이터 수집, 추천 로직 상세는 `docs/DEVELOPMENT.md`, 서비스 개요는 `README.md`를 참고한다.
- 비밀값(`.env.local`, `.env`, API 키, `SUPABASE_SERVICE_ROLE_KEY`)은 절대 커밋하거나 로그·문서에 노출하지 않는다.

## 1. 빌드·린트·테스트·개발 서버 명령

### Windows PowerShell 주의사항

- 이 환경의 Windows PowerShell에서는 실행 정책(`ExecutionPolicy`) 때문에 `npm` / `npx` 대신 **`npm.cmd` / `npx.cmd`**를 사용한다. (macOS·Linux 및 GitHub Actions CI에서는 `npm` / `npx` 사용)
- 새 Git/Orca 워크트리에는 `node_modules`가 없으므로 최초 1회 `npm.cmd ci`를 먼저 실행한다.

### 기본 검증 명령 (코딩 워커 필수 실행·보고)

코드나 설정을 바꾼 뒤에는 아래 명령을 실행하고 **실행한 명령어와 통과 여부**를 반드시 보고한다. 아래 검증 명령은 모두 **`.env.local`이나 비밀값 없이** 동작한다.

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
  - `dev`·`main` 대상 PR에서는 `.github/workflows/ci.yml`의 `check` 잡이 `lint`, `next typegen` + `tsc --noEmit`, `test`, `test:db`를 자동 실행하며, 프리뷰/운영 빌드는 `Vercel`이 담당한다.
  - `supabase/functions/*/index.ts`는 Deno 진입점이므로 로컬 Node 테스트 대상이 아니다. 로직은 `parse.ts`·`collector.ts`로 분리해 `npm.cmd test`로 검증하고, 배포 후 `?limit=3` 등으로 동작을 확인한다.
  - 운영 DB 마이그레이션 적용(`supabase db push`)은 사용자 승인 후 진행한다.

### 개발 서버 실행과 `.env.local` 경계 (웹 화면 확인용)

- 기본 실행: `npm.cmd run dev` (`http://localhost:3000`, 포트 충돌 시 `npx.cmd next dev -p <포트>`)
- **`.env.local` 필수 범위**: `src/proxy.ts`가 정적 자산을 제외한 모든 페이지 요청(`/`, `/login`, `/privacy` 등 공개 페이지 포함)에서 `src/lib/supabase/proxy.ts`를 거쳐 `NEXT_PUBLIC_SUPABASE_URL`·`NEXT_PUBLIC_SUPABASE_ANON_KEY`를 사용한다. 따라서 실제 웹 화면 구동·캡처는 `.env.local`이 유지되는 **기존 `dev` 기준 작업공간**에서 진행한다.
- 기능별 추가 서버 키(`.env.example` 참고): 추천 계산·회원 탈퇴는 `SUPABASE_SERVICE_ROLE_KEY`, 이동시간·주변 장소 검색은 `KAKAO_REST_API_KEY`, 24시간 이후 날씨·미세먼지 예보는 `KMA_API_KEY`, 공공데이터 검증 스크립트(`scripts/check-citydata.mjs`)는 `.env`의 `SEOUL_API_KEY`가 필요하다.

## 2. 작업공간 동기화·브랜치·`개발1팀` 연계 흐름

1. **작업 창구 및 브랜치 동기화(`.env.local` 유지)**:
   - 작업 창구는 항상 `.env.local`이 유지되는 `moojigae` 기존 `dev` 작업공간을 사용한다. 브랜치 구조는 `main` ← `dev` ← 작업 브랜치(`feature/*`, `fix/*`, `docs/*`, `chore/*`)이며, 기능·수정 PR은 `dev`를 대상으로 연다.
   - **새 작업 시작 전**: `git status --porcelain`으로 작업트리가 깨끗한지 확인 → `git checkout dev` → `git pull --ff-only origin dev` → 새 기능 브랜치 생성 순으로 진행한다. 미커밋 변경이 있으면 임의로 덮어쓰지 않고 사용자에게 알린다.
   - **PR 머지 후 정리**: 작업트리가 깨끗하고 머지된 브랜치에 머물러 있으면 `git checkout dev` → `git pull --ff-only origin dev` → `git branch -d <브랜치>`로 정리한다. 미커밋 변경이 있으면 덮어쓰지 않고 알린다.
2. **작은 기능 단위 작업**: 한 번의 작업·커밋에는 하나의 명확한 기능이나 수정만 담는다. 커밋 메시지는 기존 이력에 맞춰 간결한 한국어 현재형 한 줄로 작성한다(예: `다크모드 날짜·드롭다운·버튼 UI와 일정 시각 선택 버그를 고친다`).
3. **웹 화면 확인(UI 변경 시)**: `src/app/`·컴포넌트·스타일 등 화면이 바뀌는 작업은 개발 서버(`npm.cmd run dev`)를 띄운 뒤 Orca 내장 브라우저(`orca-cli`)로 **모바일·데스크톱** 두 크기에서 캡처해 확인한다. 모바일 확인에는 `orca browser set device --name "iPhone 15"` 또는 `orca browser viewport --width 390 --height 844 --scale 3 --mobile`을 쓰고, 데스크톱 확인 전 `orca browser viewport --reset`으로 원복한다. 확인하지 못한 범위가 있으면 사유를 보고하며 UI 변경의 자동 머지는 보류한다.
4. **커밋 전 diff 검토**: 커밋하기 전에 코딩에 참여하지 않은 **새 `Gemini Neon` 워커**에게 이번 `git diff`만 읽기 전용으로 검토(심각한 문제 최대 3건)받는다. 타당한 지적만 기존 코딩 워커가 수정하고 검증 명령을 다시 통과시킨 뒤 커밋한다.
5. **커밋·푸시·PR 제한**: 명시적인 지시가 없는 한 코딩·검토 워커는 `git commit`, `git push`, PR 생성을 수행하지 않고 작업트리에 변경분만 남긴다.
6. **`개발1팀` (`bot:7e53e98f-de9b-470a-9b4f-b982c019cdd0`) 전용 봇 연계(A안)**:
   - 구현, 필수 검증, 웹 화면 캡처(UI 변경 시), 독립 `Gemini Neon` diff 검토("심각한 문제 없음")를 모두 통과해 `dev` 대상 PR을 생성하면, 즉시 `orca orchestration send --to bot:7e53e98f-de9b-470a-9b4f-b982c019cdd0 --type handoff`로 PR 감시(`watch-pr`), CI 실패 자동 수정(최대 2회), 4절 안전장치 통과 시 `dev` 자동 Squash 머지를 인계한다.
   - `개발1팀`이 CI 실패를 자동 수정할 때는 기존 `dev` 작업공간을 건드리지 않고 **별도 child worktree**에서 PR 브랜치를 체크아웃해 수정·푸시한다. (`lint`·`next typegen`·`tsc --noEmit`·`test`·`test:db`·`build`는 `.env.local` 없이 동작한다.)

## 3. 디자인 시안 3개 보관 및 자율 구현

화면의 모양이나 배치를 새로 만들거나 크게 바꿀 때 적용한다(단순 문구 수정·작은 버그 수정 제외).

- 방향이 다른 정적 HTML 시안 3개와 모바일·데스크톱 캡처는 저장소 밖 고정 폴더 `C:\Users\KCCISTC\Documents\moojigae-drafts\<YYYY-MM-DD>-<기능명>\`에 저장하며, 저장소에는 커밋하지 않는다.
- 중간 승인을 기다리지 않고 3개 중 가장 적합한 1개를 자율 선택해 바로 구현하되, PR 본문과 완료 보고에 **시안 폴더 경로와 선택 이유**를 반드시 기록한다.
- **내장 브라우저 캡처 실무 주의**:
  - `file://` 경로로 열 때 CORS·상대경로·Windows 경로 인코딩 문제를 피하도록 시안 HTML은 단일 self-contained HTML(인라인 CSS·SVG)로 작성하거나, 외부 리소스가 필요하면 시안 폴더에서 임시 로컬 HTTP 서버(`http://127.0.0.1:<포트>`)를 띄워 캡처한다.
  - `orca browser screenshot` / `full-screenshot`은 임시 경로에 PNG를 저장하고 파일 경로만 출력하므로, 캡처 직후 출력된 PNG를 위 시안 보관 폴더로 복사(`Copy-Item`)해 남긴다.

## 4. `dev` 자동 머지 6대 안전장치 (극단 최소형)

아래 6가지 중 하나라도 걸리면 자동 머지를 금지하고 사용자 승인을 요청한다.

1. **금지 영역 (`moojigae` 실제 경로 기준)**:
   - `main` 대상 PR (`dev → main` 운영 배포)
   - DB 스키마·마이그레이션·RPC·스케줄·Edge Function 진입점: `supabase/migrations/**`, `supabase/cron/**`, `supabase/functions/*/index.ts`, `supabase db push`
   - 인증·세션·권한·보안·계정 탈퇴·개인정보처리방침: `src/proxy.ts`, `src/lib/supabase/**`(`admin.ts`, `auth.ts`, `proxy.ts`, `server.ts`, `client.ts`), `src/lib/auth.ts`, `src/lib/account.ts`, `src/app/auth/**`, `src/app/login/**`, `src/app/profile/actions.ts`, `src/app/privacy/**`
   - 결제·빌링(현재 결제 코드 없음 — 향후 도입 시 즉시 금지 영역 적용)
   - 환경변수·CI/CD 워크플로우: `.env*`, `.github/workflows/**`
2. **전 관문 통과 필수**: 로컬 필수 빌드·테스트 통과 + 새 `Gemini Neon` diff 검토 워커 "심각한 문제 없음" + GitHub CI `check` 및 `Vercel` 상태 체크 전원 통과(`SUCCESS`) + UI 변경 시 내장 브라우저 캡처 성공.
3. **변경 규모 상한**: 변경 파일 **15개 초과** 또는 총 변경 라인(추가+삭제) **800줄 초과** 시 자동 머지 금지. (`gh pr view <번호> --repo Enolaton/moojigae --json additions,deletions,changedFiles` 또는 `git diff --numstat origin/dev...HEAD`로 확인한다.)
4. **CI 수정 루프 상한**: CI 실패 자동 수정은 **최대 2회**까지만 수행한다(2회 실패 시 즉시 중단·보고).
5. **Squash Merge 고정**: `gh pr merge <번호> --repo Enolaton/moojigae --squash --delete-branch`만 사용한다.
   - `moojigae` 저장소는 `delete_branch_on_merge=false`이므로 `--delete-branch`가 필수다.
   - 저장소 `default_branch`가 `main`이므로 PR 브랜치가 체크아웃된 로컬 작업트리에서 로컬 브랜치 삭제를 함께 시도하면 `main` 전환이나 worktree 충돌이 발생할 수 있다. 봇은 PR 브랜치가 체크아웃되지 않은 위치에서 원격 머지·원격 브랜치 삭제를 수행하고, 로컬 작업공간의 `dev` 동기화·로컬 브랜치 삭제는 2절 절차로 분리 처리한다.
6. **사후 보고 필수**: 자동 머지 후 변경 요약, 시안 3개 보관 폴더 경로·선택 이유(해당 시), 화면 캡처 확인 결과, PR·머지 커밋 링크를 보고한다.

## 5. 5시간 한도 90% 자동 계정 교대 & 인수인계 (`HANDOFF.md`)

- **90% 자동 계정 교대**:
  - 코딩·검토 워커를 실행하기 전에 `orca account list --json`으로 `antigravityAccounts`의 `gemini-5h` `usedPercent`와 `resetsAt`을 확인한다.
  - 활성 계정의 5시간 사용률이 **90% 이상**이면 다른 계정의 여유를 확인하고(비활성 계정의 `resetsAt`이 현재 시각 이전이면 0%로 간주), 여유가 있으면 `orca account select --agent antigravity --account <다른 이메일>`로 자동 전환한 뒤 워커를 실행한다.
  - 90% 미만에서 시작한 워커가 도중 한도 오류로 실패하면 즉시 다른 계정으로 전환하고, 같은 작업트리에서 새 워커를 띄워 `HANDOFF.md`·`git status`·`git diff`를 읽고 이어받게 한다.
  - 두 계정 모두 90% 이상이고 리셋 전이면 작업을 중단하고 가장 빠른 `resetsAt` 시각을 사용자에게 알린다.
- **`HANDOFF.md` 운영 규칙**:
  - `HANDOFF.md`는 저장소 루트의 **로컬 전용 인수인계 파일**로 운영한다(`.gitignore`의 `/HANDOFF.md`로 추적 제외 — 저장소에 커밋하지 않는다).
  - **새 세션 이어받기**: 세션을 시작하면 루트의 `HANDOFF.md`(존재할 때), 현재 브랜치, `git status`, `git diff`를 먼저 확인해 맥락을 파악한다.
  - **교대 전 작성·갱신**: 계정 교대나 세션 종료 전에는 기존 `HANDOFF.md` 내용을 함부로 지우지 말고 아래 5개 항목이 최신 상태가 되도록 정리한다.
    1. **현재 브랜치**: `git branch --show-current` 및 커밋/미커밋 변경 상태
    2. **한 일**: 완료한 작업과 수정·추가한 파일
    3. **실행한 검증 명령·결과**: 실행한 명령어, 통과/실패 여부, 웹 화면 캡처 확인 결과
    4. **남은 일**: 다음 세션에서 바로 이어서 해야 할 작업(우선순위 순)
    5. **주의할 점**: 미해결 이슈, 커밋 전 diff 검토 여부, DB 마이그레이션·`.env.local` 등 주의사항
