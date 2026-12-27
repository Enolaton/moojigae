import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatMemberNames,
  formatOutingStatus,
  formatShortDate,
  partitionGroups,
  pickUpcomingOuting,
  type GroupCardData,
  type GroupOutingSummary,
} from "./group-list.ts";

function outing(overrides: Partial<GroupOutingSummary> = {}): GroupOutingSummary {
  return {
    id: "r1",
    target_date: "2026-12-31",
    status: "collecting",
    created_at: "2026-12-27T01:00:00Z",
    request_participants: [],
    outing_items: [],
    ...overrides,
  };
}

function group(overrides: Partial<GroupCardData> = {}): GroupCardData {
  return {
    id: "g1",
    name: "모임",
    type: "friends",
    maxMembers: 8,
    memberCount: 3,
    isOwner: false,
    memberNames: "민수, 지은, 도현",
    outings: [],
    ...overrides,
  };
}

test("멤버 닉네임: 3명 이하는 전부, 3명 초과는 앞 3명과 외 N명", () => {
  assert.equal(formatMemberNames([]), "");
  assert.equal(formatMemberNames(["민수"]), "민수");
  assert.equal(formatMemberNames(["민수", "수빈"]), "민수, 수빈");
  assert.equal(formatMemberNames(["엄마", "아빠", "민수"]), "엄마, 아빠, 민수");
  assert.equal(formatMemberNames(["민수", "지은", "도현", "서연"]), "민수, 지은, 도현 외 1명");
  assert.equal(
    formatMemberNames(["유진", "태호", "하린", "민수", "지은", "도현"]),
    "유진, 태호, 하린 외 3명",
  );
  assert.equal(formatMemberNames([" ", "민수", ""]), "민수");
});

test("짧은 날짜: M.D (요일) 형식으로 바꾸고 잘못된 날짜는 그대로 둔다", () => {
  assert.equal(formatShortDate("2026-12-27"), "12.27 (일)");
  assert.equal(formatShortDate("2026-12-31"), "12.31 (목)");
  assert.equal(formatShortDate("2027-01-03"), "1.3 (일)");
  assert.equal(formatShortDate("2026-02-30"), "2026-02-30");
  assert.equal(formatShortDate("invalid"), "invalid");
});

test("일정 상태 문구: 입력 현황, 장소 투표 중, 확정 장소 이름을 맞춘다", () => {
  assert.equal(
    formatOutingStatus(
      outing({
        status: "collecting",
        request_participants: [
          { submitted_at: "2026-12-27T01:00:00Z" },
          { submitted_at: "2026-12-27T02:00:00Z" },
          { submitted_at: null },
          { submitted_at: "2026-12-27T03:00:00Z" },
        ],
      }),
    ),
    "입력 3/4명",
  );
  assert.equal(formatOutingStatus(outing({ status: "recommended" })), "장소 투표 중");
  assert.equal(
    formatOutingStatus(
      outing({
        status: "confirmed",
        outing_items: [
          { position: 2, kind: "restaurant", status: "confirmed", name: "국밥집" },
          { position: 1, kind: "place", status: "confirmed", name: "성수동" },
        ],
      }),
    ),
    "성수동 확정",
  );
  assert.equal(
    formatOutingStatus(
      outing({
        status: "confirmed",
        outing_items: [{ position: 1, kind: "place", status: "reacting", name: null }],
      }),
    ),
    "확정",
  );
});

test("다가오는 일정: 오늘 포함 이후 일정 중 가장 가까운 날짜를 고른다", () => {
  const picked = pickUpcomingOuting(
    [
      outing({ id: "past", target_date: "2026-12-26" }),
      outing({ id: "later", target_date: "2027-01-03" }),
      outing({ id: "today", target_date: "2026-12-27" }),
    ],
    "2026-12-27",
  );
  assert.equal(picked?.id, "today");

  // 같은 날짜면 더 최근에 만든 일정 우선
  const sameDay = pickUpcomingOuting(
    [
      outing({ id: "old", target_date: "2026-12-30", created_at: "2026-12-25T00:00:00Z" }),
      outing({ id: "new", target_date: "2026-12-30", created_at: "2026-12-27T00:00:00Z" }),
    ],
    "2026-12-27",
  );
  assert.equal(sameDay?.id, "new");

  // 지난 일정만 있으면 null
  assert.equal(
    pickUpcomingOuting([outing({ target_date: "2026-12-26" })], "2026-12-27"),
    null,
  );
});

test("그룹 분리: 예정된 일정 유무로 나누고 위 구역은 가까운 날짜 순으로 정렬한다", () => {
  const { active, idle } = partitionGroups(
    [
      group({ id: "no-outing", outings: [] }),
      group({ id: "jan3", outings: [outing({ id: "r-jan3", target_date: "2027-01-03" })] }),
      group({ id: "past-only", outings: [outing({ id: "r-past", target_date: "2026-12-20" })] }),
      group({ id: "dec29", outings: [outing({ id: "r-dec29", target_date: "2026-12-29" })] }),
      group({ id: "dec29-b", outings: [outing({ id: "r-dec29-b", target_date: "2026-12-29" })] }),
    ],
    "2026-12-27",
  );

  assert.deepEqual(
    active.map((g) => g.id),
    ["dec29", "dec29-b", "jan3"],
  );
  assert.deepEqual(
    idle.map((g) => g.id),
    ["no-outing", "past-only"],
  );
});
