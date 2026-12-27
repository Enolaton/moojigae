// "내 그룹" 목록 화면용 순수 가공 함수(Next·Supabase 의존성 없음).

export interface GroupOutingSummary {
  id: string;
  target_date: string;
  status: string;
  created_at?: string | null;
  request_participants: readonly { submitted_at: string | null }[];
  outing_items: readonly {
    position: number;
    kind: string;
    status: string;
    name: string | null;
  }[];
}

export interface GroupCardData {
  id: string;
  name: string;
  type: string;
  maxMembers: number;
  memberCount: number;
  isOwner: boolean;
  memberNames: string;
  outings: readonly GroupOutingSummary[];
}

export interface ActiveGroupCardData extends GroupCardData {
  upcoming: GroupOutingSummary;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * 멤버 닉네임 목록을 카드 표시용 문자열로 묶는다.
 * 3명까지는 쉼표로 잇고, 3명을 넘으면 앞 3명 뒤에 "외 N명"을 붙인다.
 */
export function formatMemberNames(nicknames: readonly string[]): string {
  const clean = nicknames.map((n) => n.trim()).filter(Boolean);
  if (clean.length === 0) return "";
  if (clean.length <= 3) return clean.join(", ");
  return `${clean.slice(0, 3).join(", ")} 외 ${clean.length - 3}명`;
}

/** "YYYY-MM-DD" → "M.D (요일)". 형식이 맞지 않으면 원본 문자열을 돌려준다. */
export function formatShortDate(isoDate: string): string {
  const m = ISO_DATE.exec(isoDate);
  if (!m) return isoDate;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return isoDate;
  }
  return `${month}.${day} (${WEEKDAYS[date.getUTCDay()]})`;
}

/**
 * 일정 요청 상태를 목록 카드 문구로 바꾼다.
 * - collecting: "입력 n/m명" (그룹 상세 화면과 같은 표현)
 * - recommended: "장소 투표 중"
 * - confirmed: 확정된 첫 장소가 있으면 "○○ 확정", 없으면 "확정"
 */
export function formatOutingStatus(outing: GroupOutingSummary): string {
  if (outing.status === "collecting") {
    const total = outing.request_participants.length;
    const submitted = outing.request_participants.filter((p) => Boolean(p.submitted_at)).length;
    return `입력 ${submitted}/${total}명`;
  }
  if (outing.status === "recommended") {
    return "장소 투표 중";
  }
  if (outing.status === "confirmed") {
    const confirmedItems = outing.outing_items
      .filter((item) => item.status === "confirmed" && Boolean(item.name?.trim()))
      .sort((a, b) => a.position - b.position);
    const firstPlace =
      confirmedItems.find((item) => item.kind === "place") ?? confirmedItems[0];
    if (firstPlace?.name) {
      return `${firstPlace.name.trim()} 확정`;
    }
    return "확정";
  }
  return "진행 중";
}

/**
 * 서울 기준 오늘(today) 이후(오늘 포함) 일정 중 가장 가까운 날짜의 일정 하나를 고른다.
 * 같은 날짜에 여러 일정이 있으면 더 최근에 만든 것을 우선한다.
 */
export function pickUpcomingOuting(
  outings: readonly GroupOutingSummary[],
  today: string,
): GroupOutingSummary | null {
  const upcoming = outings.filter((o) => o.target_date >= today);
  if (upcoming.length === 0) return null;
  return [...upcoming].sort((a, b) => {
    const dateCmp = a.target_date.localeCompare(b.target_date);
    if (dateCmp !== 0) return dateCmp;
    return (b.created_at ?? "").localeCompare(a.created_at ?? "");
  })[0];
}

/**
 * 그룹 목록을 예정된 일정 유무로 두 구역으로 나눈다.
 * - active: 오늘 이후(오늘 포함) 일정이 있는 그룹. 가장 가까운 일정 날짜 오름차순(동률은 기존 순서 유지).
 * - idle: 지난 일정만 있거나 일정이 없는 그룹(기존 순서 유지).
 */
export function partitionGroups<T extends GroupCardData>(
  groups: readonly T[],
  today: string,
): { active: (T & { upcoming: GroupOutingSummary })[]; idle: T[] } {
  const active: (T & { upcoming: GroupOutingSummary; _idx: number })[] = [];
  const idle: T[] = [];

  groups.forEach((group, idx) => {
    const upcoming = pickUpcomingOuting(group.outings, today);
    if (upcoming) {
      active.push({ ...group, upcoming, _idx: idx });
    } else {
      idle.push(group);
    }
  });

  active.sort((a, b) => {
    const dateCmp = a.upcoming.target_date.localeCompare(b.upcoming.target_date);
    return dateCmp !== 0 ? dateCmp : a._idx - b._idx;
  });

  return {
    active: active.map(({ _idx: _ignored, ...rest }) => {
      void _ignored;
      return rest as unknown as T & { upcoming: GroupOutingSummary };
    }),
    idle,
  };
}
