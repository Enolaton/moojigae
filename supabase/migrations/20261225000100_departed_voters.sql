-- 모임에서 나간 사람이 새로 여는 항목의 투표자에 들어가 "전원 반응"이 채워지지 않던 문제를 고친다.
-- 첫 장소가 확정된 일정은 나간 뒤에도 참여자 기록이 남으므로, 지금도 모임원인 참여자만 투표자로 넣는다.
-- 이미 열려 있는 항목의 투표자 명단은 그대로 둔다(docs/ITEMS_DESIGN.md "투표자 고정").
-- 함수만 바꾼다(create or replace 라 권한은 그대로다).

create or replace function public.open_outing_item(p_request_id uuid, p_kind text, p_cards jsonb, p_deadline_hours integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_req   public.outing_requests%rowtype;
  v_n     integer;
  v_item  uuid;
begin
  if v_uid is null then
    raise exception '로그인이 필요합니다.' using errcode = '28000';
  end if;

  select * into v_req from public.outing_requests where id = p_request_id for update;
  if not found or v_req.created_by <> v_uid then
    raise exception '항목을 열 수 있는 사람이 아닙니다.' using errcode = 'P0002';
  end if;
  if v_req.status <> 'confirmed' then
    raise exception '첫 장소를 확정한 뒤에 항목을 열 수 있어요.' using errcode = 'P0001';
  end if;
  if p_kind is null or p_kind not in ('restaurant', 'cafe', 'park', 'shopping', 'culture', 'drink', 'activity') then
    raise exception '항목 종류를 골라 주세요.' using errcode = 'P0001';
  end if;
  if p_cards is null or jsonb_typeof(p_cards) <> 'array' or jsonb_array_length(p_cards) not between 1 and 20 then
    raise exception '후보 카드는 1~20장이어야 해요.' using errcode = 'P0001';
  end if;
  if p_deadline_hours is not null and p_deadline_hours not between 1 and 24 then
    raise exception '마감은 1~24시간 중에서 골라 주세요.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.outing_items where request_id = p_request_id and status <> 'confirmed') then
    raise exception '투표 중인 항목을 먼저 정하거나 취소해 주세요.' using errcode = 'P0001';
  end if;

  select count(*) into v_n from public.outing_items where request_id = p_request_id;
  if v_n < 1 then
    raise exception '첫 장소를 확정한 뒤에 항목을 열 수 있어요.' using errcode = 'P0001';
  end if;
  if v_n >= 12 then
    raise exception '일정은 12곳까지 담을 수 있어요.' using errcode = 'P0001';
  end if;

  insert into public.outing_items (request_id, position, kind, status, deadline_at)
  values (
    p_request_id, v_n + 1, p_kind, 'reacting',
    case when p_deadline_hours is null then null else now() + make_interval(hours => p_deadline_hours) end
  )
  returning id into v_item;

  -- 투표자 고정: 이 시점의 참여자 중 지금도 모임원인 사람(진행 중 합류한 사람은 다음 항목부터 들어간다).
  insert into public.item_voters (item_id, user_id)
  select v_item, p.user_id
  from public.request_participants p
  join public.group_members m on m.user_id = p.user_id and m.group_id = v_req.group_id
  where p.request_id = p_request_id;
  -- 참여자가 모두 나갔고 만든 사람을 이어받은 경우: 여는 사람이 투표자다(투표자가 없으면 항목이 닫히지 않는다).
  if not found then
    insert into public.item_voters (item_id, user_id) values (v_item, v_uid);
  end if;

  perform private.insert_item_cards(v_item, 1, p_cards);
  return v_item;
end;
$$;
