-- 장소별 최근 24시간 상권·결제 합산.
--
-- 원자료(LIVE_CMRCL_STTS)는 "최근 10분" 결제라 표본이 작다(10분당 결제 건수 중앙값 15건, 2026-12-22 측정).
-- 최신 1건만 쓰면 30분마다 추천 순위가 크게 흔들려서, 추천에는 24시간을 합산한 값을 쓴다.
--   - 업종 비중: 업종 대·중분류별 결제 건수를 더한다.
--   - 연령대 소비 비율: 결제 건수로 가중 평균한다.
--   - 객단가: 결제 건수와 결제 금액 범위를 각각 더한다.
-- 원본 갱신이 늦으면 같은 10분 구간(cmrcl_at)이 두 번 수집될 수 있어 한 번만 센다.

create view public.place_commerce_24h
with (security_invoker = true) as
with recent as (
  select distinct on (place_id, coalesce(cmrcl_at, collected_at))
         id, place_id, pay_cnt, pay_amt_min, pay_amt_max, cmrcl_age_rate, cmrcl_by_category
  from public.snapshots
  where collected_at > now() - interval '24 hours'
    and jsonb_typeof(cmrcl_by_category) = 'array'
  order by place_id, coalesce(cmrcl_at, collected_at), collected_at desc
),
totals as (
  select place_id,
         sum(pay_cnt)::integer   as pay_cnt,
         sum(pay_amt_min)::bigint as pay_amt_min,
         sum(pay_amt_max)::bigint as pay_amt_max
  from recent
  group by place_id
),
categories as (
  select place_id,
         jsonb_agg(jsonb_build_object('lrg', lrg, 'mid', mid, 'cnt', cnt) order by lrg, mid) as cmrcl_by_category
  from (
    select r.place_id, c ->> 'lrg' as lrg, c ->> 'mid' as mid, coalesce(sum((c ->> 'cnt')::numeric), 0) as cnt
    from recent r, jsonb_array_elements(r.cmrcl_by_category) as c
    group by r.place_id, c ->> 'lrg', c ->> 'mid'
  ) by_category
  group by place_id
),
ages as (
  select place_id, jsonb_object_agg(age, rate) as cmrcl_age_rate
  from (
    select r.place_id, a.key as age,
           round(sum(a.value::numeric * r.pay_cnt) / nullif(sum(r.pay_cnt), 0), 2) as rate
    from recent r, jsonb_each_text(r.cmrcl_age_rate) as a
    where jsonb_typeof(r.cmrcl_age_rate) = 'object' and r.pay_cnt > 0
    group by r.place_id, a.key
  ) by_age
  group by place_id
)
select t.place_id, a.cmrcl_age_rate, c.cmrcl_by_category, t.pay_cnt, t.pay_amt_min, t.pay_amt_max
from totals t
left join categories c using (place_id)
left join ages a using (place_id);

grant select on public.place_commerce_24h to anon, authenticated, service_role;
