-- 탈퇴가 중간에 실패해도 그룹장·일정만 먼저 넘어가지 않게, 인계를 프로필 삭제와 한 트랜잭션으로 옮긴다.
create function private.hand_over_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group uuid;
begin
  for v_group in select group_id from public.group_members where user_id = old.id loop
    perform private.hand_over_group(v_group, old.id);
  end loop;
  return old;
end;
$$;
revoke execute on function private.hand_over_before_delete() from public, anon, authenticated;

create trigger profiles_hand_over
  before delete on public.profiles
  for each row execute function private.hand_over_before_delete();

-- 앱은 계속 호출하므로 함수는 남기고 아무것도 하지 않게 한다(배포와 적용의 순서를 따지지 않아도 된다).
create or replace function public.prepare_account_deletion(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  null;
end;
$$;
