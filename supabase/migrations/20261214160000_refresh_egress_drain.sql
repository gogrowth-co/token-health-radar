-- Refresh egress drain (2026-12-14). The refresh cron ran every 2 minutes and, before deciding anything, read the latest scan of all
-- 54 tokens through the REST API (field_data + dimension_scores, about 2.7 MB a run, 58 calls a run, about 42,000 calls a day). From
-- 2026-11-22 every run failed (LunarCrush answered HTTP 402) but still paid the full read: the free organization's 5 GB egress ran out
-- and the project, and Web3 ROAST in the same organization, were restricted (HTTP 402 exceed_egress_quota, from about 2026-12-07).
-- The November gap retries also left 16,569 incomplete machine scans (246 MB) that took the database to 519 MB of the 500 MB cap.
--
-- 1. token_refresh_due(): the due check runs inside the database and returns a few bytes per token (no scan JSON leaves Postgres).
-- 2. The cron runs every 10 minutes (steady state needs about 3 rescans an hour; the hourly ramp cap of 12 still holds).
-- 3. ths_retention_purge(): daily, keeps the database far under the 500 MB cap (rules below); VACUUM FULL is run by hand once.

-- 1 ------------------------------------------------------------------------------------------------------------------------------
-- A scan lost inputs to a provider failure when any dimension's inputs_excluded reason starts with provider_failed, timeout or
-- rate_limited (same rule as transientGaps() in refresh-token-page).
create or replace function public.scan_has_transient_gaps(ds jsonb) returns boolean
language sql immutable as $$
  select coalesce(jsonb_path_exists(ds, '$.dimensions.*.inputs_excluded.* ? (@ like_regex "^(provider_failed|timeout|rate_limited)")'), false)
$$;

-- One row per token page: its latest scored scan, that scan's age (scanTime = field_data.scanned_at, else scanned_at), whether it lost
-- inputs, and the scan id the page currently shows. Same latest-scan rule as latestScan() in refresh-token-page.
create or replace function public.token_refresh_due()
returns table (token_symbol text, scan_id uuid, age_hours double precision, has_gaps boolean, page_scan_id text)
language sql stable security definer set search_path = public as $$
  select r.token_symbol, s.id,
         extract(epoch from (now() - coalesce((s.field_data->>'scanned_at')::timestamptz, s.scanned_at))) / 3600.0,
         public.scan_has_transient_gaps(s.dimension_scores),
         r.report_content->'metadata'->>'scanId'
  from public.token_reports r
  left join lateral (
    select ts.id, ts.scanned_at, ts.dimension_scores, ts.field_data
    from public.token_scans ts
    where ts.token_address = lower(r.token_address) and ts.chain_id = r.chain_id and ts.dimension_scores is not null
    order by ts.scanned_at desc limit 1
  ) s on true
$$;
revoke all on function public.token_refresh_due() from public, anon, authenticated;
grant execute on function public.token_refresh_due() to service_role;

-- 2 ------------------------------------------------------------------------------------------------------------------------------
select cron.alter_job((select jobid from cron.job where jobname = 'refresh-token-pages'), schedule := '*/10 * * * *');

-- 3 ------------------------------------------------------------------------------------------------------------------------------
-- Scans kept: every scan tied to a user; everything from the last 7 days (run-token-scan reuses community counts for 24 h and anonymous
-- scans for 1 h); per token and chain the latest scan, the latest scored scan without provider gaps, the latest with field_data and the
-- latest with a canonical address (the reads run-token-scan, ScanResult and refresh-token-page make). Everything else is deleted.
-- Run log 30 days; cron history 7 days.
create or replace function public.ths_retention_purge()
returns jsonb language plpgsql security definer set search_path = public as $$
declare d_scans int; d_runs int; d_cron int;
begin
  with keep as (
    select id from public.token_scans where user_id is not null or scanned_at > now() - interval '7 days'
    union select id from (select distinct on (token_address, chain_id) id from public.token_scans
                          order by token_address, chain_id, scanned_at desc) a
    union select id from (select distinct on (token_address, chain_id) id from public.token_scans
                          where dimension_scores is not null and not public.scan_has_transient_gaps(dimension_scores)
                          order by token_address, chain_id, scanned_at desc) b
    union select id from (select distinct on (token_address, chain_id) id from public.token_scans where field_data is not null
                          order by token_address, chain_id, scanned_at desc) c
    union select id from (select distinct on (token_address, chain_id) id from public.token_scans where canonical_address is not null
                          order by token_address, chain_id, scanned_at desc) e
  )
  delete from public.token_scans s where not exists (select 1 from keep k where k.id = s.id);
  get diagnostics d_scans = row_count;
  delete from public.token_page_refresh_runs where started_at < now() - interval '30 days';
  get diagnostics d_runs = row_count;
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  get diagnostics d_cron = row_count;
  return jsonb_build_object('scans', d_scans, 'refresh_runs', d_runs, 'cron_runs', d_cron,
                            'db_mb', round(pg_database_size(current_database()) / 1048576.0));
end $$;
revoke all on function public.ths_retention_purge() from public, anon, authenticated;

select cron.schedule('ths-retention-purge', '20 3 * * *', $job$ select public.ths_retention_purge(); $job$);
