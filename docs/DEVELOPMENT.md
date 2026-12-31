# 무지개 개발 문서

> 서비스 소개와 사용법은 [README](../README.md)에 있습니다. 이 문서는 개발·운영용입니다. 아래 명령은 저장소 루트에서 실행합니다.

서로 다른 성향의 사람들이 모여 하나의 그룹을 이루고, 서울시 실시간 공공데이터(날씨·혼잡도·카드 결제)를 근거로 오늘 갈 곳을 추천받는 서비스.

기획안: https://claude.ai/artifact/FbrSxA8Vvuw6xRo5UFxRAr

## citydata 검증 스크립트

서울시 실시간 도시데이터 API가 장소별로 혼잡도·날씨·결제·문화행사 필드를 실제로 채워 주는지 확인한다. Node.js 18 이상, 추가 패키지 없음.

```powershell
Copy-Item .env.example .env   # 그다음 .env 에 SEOUL_API_KEY 입력
node scripts/check-citydata.mjs                          # 기본 장소 4곳
node scripts/check-citydata.mjs 강남역 "홍대 관광특구"       # 장소 지정 (장소명 또는 POI 코드)
node scripts/check-citydata.mjs --sample                 # 키 발급 전 동작 확인 (항상 같은 예시 장소가 옴)
```

- 원본 XML: `data/raw/citydata/` (커밋 제외)
- 요약표: `data/citydata-check.md`

## 웹 앱 (Next.js)

Next.js(App Router) + TypeScript + Tailwind, 배포는 Vercel, 백엔드는 Supabase.

```powershell
npm install
Copy-Item .env.example .env.local   # 그다음 .env.local 에 Supabase 값, SUPABASE_SERVICE_ROLE_KEY(추천 계산용), KAKAO_REST_API_KEY 입력
npm run dev                         # http://localhost:3000
```

- `src/lib/supabase/client.ts`: 브라우저용 Supabase 클라이언트
- `src/lib/supabase/server.ts`: 서버 컴포넌트·Route Handler용 Supabase 클라이언트

브랜치 구조: `main` ← `dev` ← `feature/*`. 기능 브랜치의 PR은 `dev`를 대상으로 연다.

`dev`·`main` 대상 PR에는 GitHub Actions(`.github/workflows/ci.yml`, `check` 잡)가 자동으로 `npm run lint`, 타입 검사(`npx next typegen` + `npx tsc --noEmit`), `npm test`, `npm run test:db`를 실행한다. 비밀값이나 `.env.local` 없이 동작하며 빌드는 Vercel 프리뷰가 맡는다.

## 데이터베이스 (Supabase)

스키마는 `supabase/migrations/` 의 SQL 로 관리한다. 새 Supabase 프로젝트의 SQL Editor 에 순서대로 실행하거나, Supabase CLI 를 쓰면 `supabase db push` 로 적용한다.

| 구분 | 테이블 |
| --- | --- |
| 공공데이터 수집 (쓰기는 service role 만) | `places`, `snapshots`, `latest_snapshots`(view), `place_commerce_24h`(view, 최근 24시간 상권·결제 합산), `events` |
| 서비스 | `profiles`, `groups`, `group_members`, `outing_requests`, `request_participants`, `request_inputs`, `recommendations`, `votes` |
| 일정 항목 | `outing_items`(코스의 항목), `item_voters`(항목이 열릴 때 고정한 투표자), `item_cards`(카드 후보), `item_reactions`(카드 반응), `congestion_hourly`(혼잡도 요약) |

- 그룹 참여는 `join_group(code, likes, dislikes)` RPC 로만 한다(정원 검사 포함). 취향 두 값이 null 이면 저장된 성향을, 값이 있으면 이 그룹에서만 쓸 성향을 쓴다. 그룹별 성향은 `set_member_preferences(group_id, likes, dislikes)` 로 바꾼다.
- 그룹원에게는 `group_members_public(group_id)` 로 닉네임·연령대·취향(그룹별 성향이 있으면 그것)만 보인다.
- 그룹 목적은 `solo`(정원 1명), `family`, `friends`, `date` 네 가지다.
- 출발지(`request_inputs`)는 본인에게만 보인다. 추천 계산은 서버(service role)에서 한다.
- 결과 공유 링크는 MVP 에서 꺼 두었다(`SHARE_ENABLED`, `src/lib/site.ts`). `get_shared_recommendation(id)` 는 남아 있고 실행 권한만 거둔 상태다. 다시 켤 때는 설정값을 `true` 로 바꾸고 anon·authenticated 에 실행 권한을 주는 마이그레이션을 적용한다. 켜기 전에 공유 결과에서 개인의 답에서 나온 가중치 안내와 가장 긴 이동시간을 빼고, 처리방침에 이 기능을 적는다.
- 투표는 `cast_vote`, 다녀온 뒤 평가(좋았어요 1 / 별로예요 -1)는 `rate_outing(recommendation_id, rating)` 로만 쓴다. 평가는 참여자가, 일정이 확정된 요청에서, 나들이 날짜(서울 기준)가 된 뒤에만 할 수 있고 바꿀 수 있다. `votes` 의 직접 insert·update 권한은 거뒀다. 평가는 저장만 하고 추천 점수에는 아직 반영하지 않는다.
- **일정 항목 흐름**: 추천 3곳 투표 뒤 만든 사람이 `confirm_first_place` 로 첫 장소를 확정하고, `open_outing_item(request, kind, cards, deadline_hours)` 으로 카드 10장(카카오 후보는 서버가 골라 넘긴다)과 투표자 명단을 만든다(`react_card` 로 반응, 모든 카드에 반응한 사람만 `item_tally` 로 좋아요 수를 본다). 전원 반응 또는 마감(`deadline_at`, 읽을 때 판정)이면 `settle_outing_item` 이 닫고, 결과가 하나이고 인원의 절반 이상이면 자동 확정한다. 동률·미달이면 `confirm_outing_item`(최다 좋아요로 정하기) 또는 `reselect_outing_item`(이전 반응을 유지하고 새 10장, 합계 40장까지), 취소는 `cancel_outing_item`, 마지막 항목 빼기는 `remove_outing_item` 이다. 만든 사람만 `item_group_scores` 로 분류별 합계를 받아 다음 카드 순서를 정한다. 설계는 [ITEMS_DESIGN.md](./ITEMS_DESIGN.md).
- 마이그레이션은 파일명 순서대로 적용한다(`supabase db push`). 목록은 `supabase/migrations/` 를 본다. 흐름: 스키마·시드(`…init_schema`, `…seed_places`) → 수집 보존(`…snapshot_retention`) → 그룹·성향(`…group_purposes`, `…group_member_preferences`) → 장소 영역(`…place_areas`) → 나들이 요청(`…outing_requests`, `…travel_tolerance`, `…request_redesign`, `…outing_items`) → 계정 관리(`…account_management`) → 행사 보존·중복 처리(`…events_retention`, `…events_dedupe`) → DB 정리(`…db_cleanup`) → 평가 저장(`…outing_rating`) → 혼잡도 누적(`…congestion_hourly`) → 목적·예산 개편(`…purposes_and_budget_bands`) → 일정 시각(`…outing_times`) → 혼잡도 요약 함수(`…congestion_days`) → 산 삭제(`…remove_mountain_places`) → 항목 종류 확장(`…outing_item_kinds`) → 일정 추가하기(`…outing_items_flow`) → 카드·반응(`…item_cards`, `…react_card_lock`) → 마감·자동 확정(`…item_deadline`) → 옛 구조 정리(`…drop_legacy_items`, `…drop_meals`).
- `places` 시드(121곳)는 `supabase/migrations/20261204000100_seed_places.sql` 이다. 시드의 산 3곳(아차산·응봉산·청계산)은 `20261209000100_remove_mountain_places.sql` 이 뒤에서 삭제하므로 **운영은 118곳**이다. 출처는 citydata 페이지의 「서울시 주요 121장소 목록.xlsx」. 자치구·좌표는 목록에 없어 「영역.zip」으로 별도 마이그레이션에서 채운다.
- 출발 지역 선택용 행정동 목록(`src/lib/data/dongs.json`, 약 3,560곳)은 `scripts/build-dongs.mjs` 가 만든다. 받는 파일(`ver20261001`)과 사용법은 스크립트 머리말에 있다. 경계 전체가 아니라 동마다 대표점(소수점 3자리)만 쓴다.
  - **출처 표시(CC BY 4.0, 공공누리 제1유형):** 본 데이터는 통계청 통계지리정보서비스(SGIS, https://sgis.kostat.go.kr)에서 공공누리 제1유형(출처표시)으로 개방한 행정동 경계를 vuski/admdongkor(https://github.com/vuski/admdongkor)가 가공해 CC BY 4.0(https://creativecommons.org/licenses/by/4.0/deed.ko)으로 배포한 것이며, 무지개는 여기서 동마다 대표 좌표만 추출해 사용했다. 같은 문구를 동네 선택 화면에도 둔다(`DONG_ATTRIBUTION`).
  - 원저장소는 일부 지역 경계가 실제와 다를 수 있고 경계가 중요한 용도는 이용자가 직접 확인하라고 안내한다. 우리는 경계가 아니라 대표점만 쓴다.

## 데이터 수집 (Edge Function)

`supabase/functions/collect-citydata/` 가 `places` 의 118곳을 돌며 citydata 를 호출하고, 혼잡도·날씨·결제 필드만 파싱해 `snapshots` 에 저장한다. 30분마다 pg_cron 이 호출하고, 3일이 지난 행은 매일 삭제한다.

| 파일 | 역할 |
| --- | --- |
| `parse.ts` | XML → `snapshots` 컬럼. 오류 코드는 `CityDataError` |
| `collector.ts` | 호출·재시도·저장. 응답의 `AREA_CD` 가 요청과 다르면 저장하지 않는다. 20곳마다 저장하고, 100초가 지나면 새 호출을 시작하지 않는다(함수 150초·pg_net 120초 제한, 2026-12-22 에 전체가 버려진 사례). 일시 오류는 모든 장소를 한 번씩 부른 뒤 다시 시도하고, 오류 문구의 인증키는 가린다 |
| `index.ts` | Deno 진입점(인증, 환경 연결). 로직 없음 |

```powershell
npm test       # parse / collector / 추천 엔진 단위 테스트 (Node, 실제 응답을 줄인 fixture 사용)
npm run test:db  # DB 함수 검증: 마이그레이션 전체를 PGlite(메모리 Postgres)에 적용해 카드·마감·자동 확정·정리 결과를 확인한다. DB 함수를 고치면 반드시 돌린다(동시성은 재현하지 못한다).
```

배포 (Supabase CLI 필요):

```powershell
supabase functions deploy collect-citydata --no-verify-jwt
supabase secrets set SEOUL_API_KEY=<키> COLLECTOR_SECRET=<임의의 긴 문자열>
```

이후 `supabase/cron/collector.sql` 의 안내대로 SQL Editor 에서 스케줄을 건다. `--no-verify-jwt` 로 배포하므로 요청은 `x-collector-secret` 헤더로 인증한다. 수동 시험은 `?limit=3` 처럼 앞의 N곳만 수집할 수 있다.

> `index.ts` 는 Deno 에서만 실행되어 로컬에서 시험하지 못했다. 배포 후 `?limit=3` 으로 먼저 확인할 것.

## 행사 수집 (Edge Function)

`supabase/functions/collect-events/` 가 서울 열린데이터광장 「서울시 문화행사 정보」(`culturalEventInfo`, 공공누리 제1유형)를 하루 한 번 받아 아직 끝나지 않은 행사만 `events` 에 저장한다(`source = 'seoul_culture'`). 행사 번호(`cultcode`)로 중복을 막고, 좌표에서 1.5km 안에 있는 가장 가까운 주요 장소(121곳)의 `area_cd` 를 연결한다.

| 파일 | 역할 |
| --- | --- |
| `parse.ts` | JSON → `events` 행. 오류 코드는 `EventApiError` |
| `collector.ts` | 페이지 호출·필터·장소 연결·저장 |
| `index.ts` | Deno 진입점(인증, 환경 연결). 로직 없음 |

보존: 기간 7일 이하는 종료 1일 뒤, 8일 이상은 종료 7일 뒤에 지운다. 기간이 730일을 넘거나 종료일이 2년 이상 뒤인 상설 행사는 종료일을 믿지 않고, 외부 수집 행사는 14일 동안 수집되지 않으면(`last_seen_at`) 원본에서 사라진 것으로 보고 지운다(`private.purge_events()`).

배포와 스케줄은 `supabase/cron/events.sql` 의 안내를 따른다. 시크릿은 `collect-citydata` 와 같다. 콘서트(KOPIS)나 팝업은 이 API 에 거의 없어 별도 수집이 필요하다.

## 공연 수집 (KOPIS)

`supabase/functions/collect-kopis/` 가 KOPIS(공연예술통합전산망) 서울 공연(`signgucode=11`)을 앞으로 90일치 받아 `events` 에 저장한다(`source = 'kopis'`). 출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr). 서비스 화면에 출처를 표기해야 한다.

- 목록(`pblprfr`)에는 좌표·가격·시간이 없어, **처음 보는 공연만** 상세(`pblprfr/{id}`)와 공연장(`prfplc/{id}`) 좌표를 추가로 받는다. 이미 좌표까지 채운 공연은 제목·기간만 갱신한다.
- 장르는 서울시 문화행사의 분류와 맞춘다(대중음악 → 콘서트, 서양음악(클래식) → 클래식 등).
- **KOPIS 는 요청이 몰리면 HTTP 400 으로 거부한다.** 동시 8개에서 82%, 순차 호출에서 0% 였다. 그래서 동시 2개, 호출 사이 0.12초, 실패 시 대기 후 재시도로 받는다. 기본 요청 도구의 User-Agent 도 400 으로 거부하므로 브라우저 형태의 값을 보낸다.
- 한 번에 상세를 받는 새 공연은 250건까지(약 1분). 첫 수집은 여러 번 나눠 호출해야 모두 채워지고, 이후에는 하루 새 공연만 채운다.
- 공통 코드(`EventRow`, 가까운 장소 연결)는 `supabase/functions/_shared/events.ts` 에 있다.

배포와 스케줄은 `supabase/cron/kopis.sql` 의 안내를 따른다(시크릿 `KOPIS_API_KEY`).

## 관광 행사 수집 (TourAPI)

`supabase/functions/collect-tourapi/` 가 한국관광공사 국문 관광정보 서비스(KorService2)의 `searchFestival2` 로 서울 행사(`lDongRegnCd=11`)를 받아 `events` 에 저장한다(`source = 'tourapi'`). 출처: 한국관광공사. 서비스 화면에 출처를 표기해야 한다.

- 응답에 좌표(`mapx` 경도, `mapy` 위도)가 있어 추가 호출 없이 한 번에 끝난다. 서울 행사 약 190건 중 끝나지 않은 것은 수십 건이다.
- 인증키는 data.go.kr 의 일반 인증키를 `TOURAPI_KEY` 로 쓴다(디코딩 값을 그대로 넣으면 URL 인코딩은 코드가 한다).
- 시작일 조건이 "그 날 이후 진행 중"이 아니라서 1년 전부터 요청한 뒤 종료일로 거른다.
- 운영에 쓰려면 data.go.kr 에서 활용 사례 등록이 필요할 수 있다.

배포와 스케줄은 `supabase/cron/tourapi.sql` 의 안내를 따른다.

## 출처가 다른 같은 행사 묶기

서울시 문화행사, KOPIS, TourAPI 가 같은 행사를 각자 올리는 경우가 있어(마포아트센터 청소년극 페스티벌, 서울라이트 등) `private.dedupe_events()` 가 하나만 보이게 한다. 원본은 지우지 않고 `events.duplicate_of` 에 대표 행사의 id 를 적으며, 공개 조회(RLS)는 `duplicate_of` 가 비어 있는 행사만 돌려준다.

- 같은 행사로 보는 조건: 출처가 다르고, 기간이 겹치고, 장소가 500m 안이며, 제목에서 글자·숫자만 남겼을 때 한쪽이 다른 쪽에 들어 있다(짧은 쪽 6자 이상). 좌표가 없는 행사는 비교하지 않는다.
- 대표 우선순위: manual > kopis > seoul_culture > tourapi. KOPIS 가 가격·시간·연령 정보가 가장 풍부하다.
- 매번 전체를 다시 계산하므로 몇 번을 실행해도 같고, 대표가 삭제되면 다음 실행에서 가려졌던 쪽이 다시 보인다. 수집기는 `duplicate_of` 를 건드리지 않는다.
- 2026-12-07 운영 데이터 기준 1,415건 중 38건이 묶였다(서울시↔KOPIS 대부분, 서울시↔TourAPI 일부). 스케줄은 `supabase/cron/events.sql` 의 3) 이다.

## 추천 가중치 조정

점수식은 여섯 항목(혼잡도 C, 연령대 소비 A, 취향 P, 이동 D, 날씨 W, 예산 B)의 가중합이다. 기본 가중치는 모임 목적별 표(`WEIGHTS`, `src/lib/recommend.ts`)이고, `adjustWeights()` 가 선택된 조건에 따라 항목별 배수를 곱한 뒤 합이 1 이 되게 다시 맞춘다. 조정한 항목과 이유는 `recommendations.result.meta.adjustments` 에 저장되어 결과 화면에 보인다. 이유 문장은 개인을 가리키지 않는다(결과는 그룹원 모두와 공유 링크로 보이기 때문). 기본값은 사용자가 입력하는 취향 P·예산 B 에 더 큰 비중을 두고, 수집 데이터인 A·C·W 를 낮췄다(2026-12-21, 전후 비교는 `docs/PERSONAS.md`).

| 항목 | 조건 | 배수 |
| --- | --- | --- |
| 이동 D | 이동 허용도가 '적게'나 '보통'인 사람이 있음 | ×2 ('보통'만 있으면 화면 안내 없음) |
| 예산 B | 예산대 2 이하(4만원 이하) / 4 이상(7만원 이상) | ×2 / ×0.5 |
| 취향 P | 아무도 취향을 고르지 않음 / 한 명당 평균 4개 이상 | ×0.5 / ×2 |
| 혼잡도 C | '한적하게'를 고른 사람이 있음 / 모두 '활기차게' | ×2 / ×0.5 |

날씨 W 와 연령대 A 는 조정하지 않는다. W 는 점수 차이가 거의 없어(실내 0.8 고정) 비중을 바꿔도 순위가 안 바뀌고, A 는 이미 순위에 가장 큰 영향을 주며 연령대가 다양할수록 어느 쪽이 좋다는 근거가 없다. '모두 이동 상관없음'도 이동 점수가 모두 1 이라 조정하지 않는다.

이동 점수 D 는 사람마다 `가까움 × (1 − 허용 초과 비율)` 의 평균이다. 가까움은 허용 시간(적게 20분, 보통 45분) 안에서 1 → 0.2 로 줄고, '상관없음'은 항상 1 이다. 허용 안에서도 가까울수록 높아야 이동 비중을 올렸을 때 순위가 바뀐다(2026-12-07 실데이터에서 D 점수의 표준편차가 0.014 → 0.106).

### 일정 목적과 예산대 (2026-12-08)

용어: 사용자가 만드는 요청은 '일정', 추천 뒤 확정한 순서 있는 목록은 '코스'다.

- 일정을 만들 때 목적을 일곱 가지(식사·술, 카페, 산책·힐링, 전시·문화, 영화·공연, 액티비티·체험, 쇼핑) 중 최대 3개 고른다. 비우면 '골고루'다. 목적은 `PURPOSE_INTERESTS` 로 취향 목록의 항목에 연결되고, 취향 점수 P 의 35% 에 쓰인다. 여러 개를 고르면 목적별 점수의 평균이다. 가중치(배수)는 바꾸지 않는다.
- 목적은 두 층이다. 지역을 정하는 목적(산책·전시·공연·체험·쇼핑)은 점수에 온전히 반영하고, 일정 안에서 가게를 고르는 목적(식사·카페)은 약하게만 반영한다(`SLOT_FLOOR`). 식사·카페는 코스를 짤 때 주변 식당·카페 검색이 맡는다.
- 목적 대표(`coverPurposes`): 지역 목적을 골랐는데 상위 3곳에 맞는 곳이 없으면, 1위와 점수 차이가 0.2 이내인 가장 높은 대표 장소를 올린다. 목적 비중만 올려서는 연령·이동·혼잡 점수에 묻혀 순위가 안 바뀌었다(페르소나 5명 검증).
- 끼니·식사 구성은 요청 때 묻지 않는다(식당·카페·술은 "일정 추가하기"에서 하나씩 정한다). `outing_requests.meals` 컬럼은 정리 마이그레이션(`20261210000600`)에서 지웠다.
- 1인 예산은 5단계(2만 이하 / 2~4 / 4~7 / 7~10 / 10만 이상, 상한 2·4·7·10·20만원)다. 프로필의 예산도 같은 단계를 쓴다. 옛 4단계 값은 마이그레이션이 옮긴다(1→2, 2→3, 3→4, 4→5).
- 예산 점수: 결제 건수가 20건 미만인 곳은 평균 금액을 믿지 않고(`MIN_PAY_CNT`, 5건 표본이 7천원 장소를 만든 적이 있다), 상한을 넘으면 넘은 비율의 3배만큼 깎는다(상한의 4/3 이상이면 0점). 예산 항목 비중이 작아 이것만으로는 순위가 안 바뀌어서, 총점에서도 넘은 비율의 0.2배(최대 0.1)를 약하게 뺀다(`overBudgetPenalty`). 처음엔 0.6배(최대 0.3)였으나, 초과로 보이던 사례가 최신 스냅샷 1건의 노이즈로 드러나 낮췄다.
- 아직 안 한 것: 행사 정보를 장소별로 읽어 목적 점수에 넣는 일(`PlaceInfo.events` 는 엔진만 준비됨), 일정에서 '놀거리·체험' 주변 검색 추가(액티비티·체험은 지역 데이터만으로는 근거가 약하다).
- 이 변경은 DB 마이그레이션(`20261208000300_purposes_and_budget_bands.sql`)이 필요하고, 운영 DB 에는 승인 뒤에 적용한다. 컬럼과 함수 인자가 바뀌어 옛 코드와 새 코드가 서로 호환되지 않으므로, 마이그레이션 적용과 배포 사이에는 일정 만들기·추천이 잠깐 실패한다. 둘을 이어서 하고, 사용자가 적은 시간에 한다.

### 혼잡도 기준과 일정 날짜 (2026-12-08)

- **일정은 오늘부터 10일 안**으로만 만들 수 있다(`MAX_DAYS_AHEAD`, DB 함수 `create_outing_request` 도 같다). 기상청 단기·중기예보가 닿는 범위다. 30일에서 줄였다(90일 → 30일 → 10일).
- **날씨·미세먼지 예보의 순서**(2026-12-25, 12-27 확장): 오늘은 서울시 실시간 값(날씨·미세먼지·기상특보)을 쓴다. 오늘이 아닌 일정의 날씨는 서울시 24시간 예보에 들어오면 그 값, 그보다 멀면 기상청 단기·중기예보(`src/lib/kma.ts`)를 쓴다. 오늘이 아닌 일정의 서울 미세먼지는 한국환경공단 에어코리아 대기오염정보(`src/lib/air-forecast.ts`)를 조회해, 예보통보(내일~모레)가 나쁨·매우나쁨이면 야외 장소를 제외하고 주간예보(3~6일 뒤)가 높음이면 야외 점수만 낮춘다(`air_soft`). 둘 다 공공데이터포털 인증키 `KMA_API_KEY`를 함께 쓰며 키가 없으면 해당 예보를 반영하지 않는다. **2026-12-27 로컬에서 기상청 단기·중기예보와 에어코리아 대기오염 예보의 실제 응답을 확인했고, 2026-12-31 운영 환경에서도 키 등록과 실제 추천 반영을 확인했다.** **빈 날이 있을 수 있다:** 오전~18:30 에는 어제 18시 중기 발표를 써서 10일 뒤 날씨가 비고, 18:30 뒤에는 단기가 닿지 않으면 4일 뒤가 빌 수 있으며, 미세먼지 예보는 7일 뒤 이후가 빈다. 빈 날은 없는 항목만 빼고 계산한다.
- **화면 새로고침**(2026-12-25): 기다리는 화면은 브라우저가 Supabase 를 직접 읽어 요약(`live-signature.ts`)이 바뀐 때만 `router.refresh()` 한다. 놓치는 변화에 대비한 60초 보조 새로 읽기는 그대로다.
- **혼잡 단계는 서울시 기준을 그대로 쓴다**: 여유 · 보통 · 약간 붐빔 · 붐빔(`AREA_CONGEST_LVL`). 우리가 새 임계값이나 단계를 만들지 않고, 점수는 단계 번호(0~3)로 `1 − 단계/3` 을 낸다. 평균을 낼 때도 점수는 평균 단계로, 화면에 보일 이름은 가장 가까운 서울시 단계로 둔다.
- **서울시 12시간 예측(`snapshots.congest_fcst`)은 점수에 쓰지 않는다.** 수집은 계속하고, MVP 이후 "12시간 이내 혼잡도 지도"에서 쓴다. 예측으로 오늘 일정을 내던 코드(`forecastCongestion`)와 알파테스트 `--today` 는 제거했다.
- **혼잡도의 방향은 요일·시간대 평균이다.** 일정 날짜의 요일과 시간대에 과거 평균으로 낸다(현재 값을 다른 날짜의 값으로 쓰지 않는다). 설계는 [CONGESTION_MODEL.md](./CONGESTION_MODEL.md), 누적 표 `congestion_hourly` 는 운영에 적용되어 쌓는 중이다. **추천에 연결했다**(`feature/outing-times-congestion`): 일정의 시작·종료 시각(없으면 10~20시)과 날짜의 요일로 `congestion_days` RPC → `estimateFromDays` 를 거쳐 장소별 평균을 내고, 설명은 "토요일 14시~18시 혼잡도는 ‘여유’예요 (같은 요일 4일 관측)." 형식이다. 같은 요일 관측이 어디에도 없으면 혼잡도 항목을 점수에서 뺀다. 오늘이 아닌 날짜는 현재 날씨도 쓰지 않는다(`useWeather`, 기상청 예보 연동 전). 마이그레이션 `…000400`(시각)·`…000500`(RPC)은 `…000300` 다음에 같이 적용한다.
- 알파테스트(`scripts/alpha-test.ts`)는 혼잡도를 세 가지로 시험한다: `--hourly`(`hourly.json` 으로 최근 가중+관측 수 추정, 설계 방향), 기본(폴더에 `cong.json` 이 있으면 페르소나의 `when` 에 맞는 요일·시간대 평균), `--raw`(수집 시각의 값, 믿기 어렵다). 행사 신호는 `ev_<날짜>.json` 이 있으면 기본으로 켜진다(`--no-events` 로 끈다). 상세는 [PERSONAS.md](./PERSONAS.md).

### 결제 단가의 한계와 누적 단가 검토 (2026-12-08)

**2026-12-23 변경:** 업종 비중·연령대 소비·객단가는 최신 1건이 아니라 `place_commerce_24h`(최근 24시간 합산)를 쓴다. 합산을 읽지 못하면 최신 1건으로 계속한다. 흔들림 측정은 `PERSONAS.md`. 아래는 합산 전(2026-12-08)의 검토이며, "결제 1건 단가는 1인 지출이 아니다"라는 한계는 그대로다.

당시 예산 점수는 최신 스냅샷 1건의 "결제 1건당 평균 금액"(`ticketOf`)을 썼다. 스냅샷 3.2일치(18,461행)로 검토한 결과:

- **최신 1건 단가는 불안정하다.** 스냅샷끼리 변동계수 중앙값이 0.74이고, 신림역 8.5만 → 누적 2.0만, 신논현역 22.8만 → 6.5만처럼 크게 바뀐다. 4만 상한에서 15곳, 7만 상한에서 8곳의 예산 판정이 갈린다. 누적(총 금액 ÷ 총 건수)이 더 안정적이다.
- **결제 1건 단가는 1인 지출이 아니다(구조적 한계).** 4명이 한 번에 결제하면 4배로 보이고, 몇 명이 낸 결제인지는 알 수 없다. 서울시 응답도 금액이 정확한 값이 아니라 최소·최대 구간이다. 그래서 "1인 예산"과 비교하는 근거가 약하다. 누적 단가를 요약 테이블로 만들어도 이 한계는 사라지지 않고, 누적하면 더 정확해 보이는 착시만 생긴다. 사용자에게는 '결제 평균'이 아니라 '대략적인 가격대'로 보여 주고, 예산 항목의 비중을 크게 키우지 않는다.
- 결제 데이터가 없는 곳(121곳 중 39곳, 주로 공원·광장)은 예산을 판정할 수 없다.
- 요약 테이블을 만들 때의 문제(스냅샷 구간 겹침 여부, 요약과 삭제의 순서, 중복 합산, 표본 부족, 시작 시점 편향 등)는 설계 전에 확인한다. 아직 만들지 않았다.
- 알파테스트 P02 의 "예산 초과"(송리단길 7.9만, 신림역 8.5만)는 이 노이즈였고 누적 단가로는 초과가 아니다. 그래서 예산 초과 총점 감점은 약하게(0.2배, 최대 0.1) 두었다.

배수는 실데이터 121곳 시뮬레이션으로 정한 시작값이며 사용자 테스트 뒤에 조정한다. `EngineInput.weightsOverride` 로 조정 없는 기본 가중치와 비교할 수 있다.

### 후보 선별과 다시 추천 (2026-12-07 시뮬레이션으로 검증)

실데이터 121곳과 무작위 시나리오(사람 2~6명, 출발지는 6 km 안에 모임, 이동시간은 카카오 값에 맞춰 `6 + 2×km` 분으로 가정)로 비교했다.

- **배수를 비율식으로 바꾸는 안은 채택하지 않았다.** '적게'·'한적하게'를 고른 인원 비율에 따라 배수를 연속으로 바꿔 봤지만 상위 3곳의 평균 이동시간·혼잡도와 결과 변화량이 단계식과 거의 같았다(예: '적게' 3/6명일 때 21.8분 대 23.8분). 이동 허용은 후보 제외 규칙이 결과를 거의 정하고, 한적함은 취향·기분 항목도 같이 움직이기 때문이다. 측정되는 이득이 없어 단계식을 유지한다.
- **같은 조건이면 같은 결과가 나오는 것은 의도다.** 점수에 무작위가 없어야 이유를 설명하고 테스트할 수 있다. 대신 "다시 추천받기"는 이전에 이 요청에서 추천한 곳을 빼고 고른다(`previouslyRecommended`). 3곳이 안 채워지면 제외 없이 다시 고른다.
- **후보 선별에 직선거리 어림을 넣었다.** 예전에는 이동을 뺀 점수로 상위 8곳을 골랐더니, 그 뒤 '적게 움직여요' 제외에 걸려 최종 후보가 3곳보다 적게 남는 일이 있었다(시뮬레이션에서 6.5%, 0곳 1.3%). 지금은 `estimateMinutes`(1 km 당 1.2분, 어떤 대중교통·도보보다 빨라 실제보다 길게 나오지 않는 하한)를 후보 선별 단계에만 넣는다. 3곳을 채우는 비율이 93.5% → 99.5%로, 이전 제외 후 다시 추천이 3곳을 채우는 비율이 85% → 96%로 올랐다. 카카오 조회 수(건당 약 30회)는 그대로이고 어림값은 저장하거나 보여주지 않는다. 후보를 12곳으로 늘리면 100%에 가깝지만 조회가 1.5배라 8곳을 유지한다.
- **가까운 후보 자리(2026-12-26).** 후보 8곳 중 3곳(`NEAR_SLOTS`)은 점수 순이 아니라 어림 시간이 짧은 순으로 채운다. 날씨·비선호·'적게'로 빠진 곳은 다시 넣지 않고, '상관없음'인 사람의 시간은 보지 않는다. 카카오 조회 수는 같다. 이동 비중 2배와 함께 넣었고 전후 비교는 `PERSONAS.md`.
- 시나리오는 실제 사용자 분포가 아니라 가정이다. 사용자 테스트로 이동시간 모델(`6 + 2×km`)과 비율을 다시 확인한다.

## 운영 스케줄 한눈에

모두 pg_cron 이고 시각은 KST 다. 등록 SQL 은 `supabase/cron/` 에 있고, 마이그레이션이 아니라 직접 한 번 실행한다.

| 작업 | 주기·시각 | 하는 일 | 등록 파일 |
| --- | --- | --- | --- |
| `collect-citydata` | 30분마다 | 118곳 실시간 데이터를 `snapshots` 에 저장 | `collector.sql` |
| `purge-snapshots` | 04:00 | 3일 지난 스냅샷 삭제 | `collector.sql` |
| `purge-congestion` | 04:05 | 366일 지난 혼잡도 요약(`congestion_hourly`) 삭제 | `collector.sql` |
| `collect-events` | 03:30 | 서울시 문화행사 수집 | `events.sql` |
| `collect-kopis` | 03:50 | KOPIS 서울 공연 수집 | `kopis.sql` |
| `collect-tourapi` | 04:00 | 한국관광공사 행사 수집 | `tourapi.sql` |
| `purge-events` | 04:10 | 보존 기간이 지난 행사 삭제 | `events.sql` |
| `dedupe-events` | 04:20 | 출처가 다른 같은 행사 묶기 | `events.sql` |
| `purge-cron-history` | 04:30 | 7일 지난 pg_cron 실행 기록 삭제 | `maintenance.sql` |

## 추천 결과에 행사 표시

추천을 계산할 때(`src/lib/recommend-run.ts` 의 `eventsNear`) 추천된 3곳 각각에 대해 요청 날짜(`target_date`)에 열리는 행사를 찾아 `recommendations.result.events`(place_id → 행사 목록)에 저장하고, 결과 카드에 "이 날 근처에서 열리는 행사"로 보여 준다.

- 연결 기준은 `events.area_cd`(수집 때 1.5 km 안 가장 가까운 장소로 연결한 값)다. 연결이 안 된 행사(약 190건)는 나오지 않는다.
- service role 은 RLS 를 건너뛰므로 `is_published` 이고 `duplicate_of` 가 비어 있는 행사만 직접 걸러 조회한다.
- 기간이 짧은 행사를 앞에 두고 장소마다 3개까지만 담는다. 상설·장기 전시보다 그날 열리는 행사가 더 의미 있다.
- 점수에는 반영하지 않는다. 행사 유무로 순위를 바꾸려면 "새로운 경험" 기분이나 놀거리 목적과 묶는 규칙이 필요한데, 근거 데이터가 쌓인 뒤에 정한다.
- 행사 조회가 실패해도 추천은 그대로 저장한다. 이 기능 이전에 저장된 결과에는 `events` 가 없어 행사 영역이 나오지 않는다.

## DB 점검

`supabase db advisors --remote` 로 보안·성능 점검을 돌린다. 2026-12-07 점검에서 나온 것과 처리는 다음과 같다.

- 중복 인덱스(`snapshots`): 마이그레이션 `…db_cleanup` 에서 제거.
- `rls_auto_enable()` 을 anon·authenticated 가 호출 가능: 같은 마이그레이션에서 실행 권한 회수.
- `cast_vote`, `join_group` 등 로그인 사용자용 RPC 의 SECURITY DEFINER 경고: 그룹 기능을 위한 의도된 공개다. 각 RPC 는 함수 안에서 호출자(`auth.uid()`)나 그룹 소속을 검사한다. 그대로 둔다.
- 유출된 비밀번호 보호(Auth) 꺼짐: Supabase 대시보드 설정이며 플랜 제한이 있다. 이메일 가입자가 늘기 전에 켠다.
