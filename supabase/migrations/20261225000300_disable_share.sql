-- MVP 에서는 추천 결과 공유 링크를 끈다. 함수는 남기고 실행 권한만 거둔다(앱 설정은 src/lib/site.ts 의 SHARE_ENABLED).
-- 다시 켤 때: grant execute on function public.get_shared_recommendation(uuid) to anon, authenticated;
revoke execute on function public.get_shared_recommendation(uuid) from public, anon, authenticated;
