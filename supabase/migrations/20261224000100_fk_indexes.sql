-- 외래 키에 색인을 더한다(Supabase 성능 점검 unindexed_foreign_keys 7건).
-- 탈퇴(계정 삭제)처럼 부모 행을 지울 때 자식 테이블 전체를 읽지 않게 한다. 데이터는 바꾸지 않는다.
create index if not exists item_reactions_user_id_idx on public.item_reactions (user_id);
create index if not exists item_voters_user_id_idx on public.item_voters (user_id);
create index if not exists outing_items_place_id_idx on public.outing_items (place_id);
create index if not exists outing_requests_created_by_idx on public.outing_requests (created_by);
create index if not exists request_inputs_user_id_idx on public.request_inputs (user_id);
create index if not exists request_participants_user_id_idx on public.request_participants (user_id);
create index if not exists votes_user_id_idx on public.votes (user_id);
