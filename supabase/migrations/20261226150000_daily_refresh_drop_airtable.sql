-- Gabriel 2026-12-26: "we need once a day, all pages refreshed" and "drop airtable".
--
-- 1. Token pages: every page is rescanned once a day (24 h age limit, was 20 h). The cron still looks every 10 minutes because one call
--    refreshes one page (about 20 s, a call may run 150 s): 54 pages do not fit in one call. A look with nothing due costs a few KB.
-- 2. Airtable: the sync has been refused since 2025-10-30 (the functions began to require a key, the trigger and the cron never sent one).
--    The two triggers, their function and the nightly cron go; the edge functions airtable-sync, airtable-full-sync and debug-airtable
--    are deleted from the repo and the project in the same change.

select cron.alter_job(jobid, command := replace(command, '"max_age_hours": 20', '"max_age_hours": 24'))
from cron.job where jobname = 'refresh-token-pages';

select cron.unschedule(jobid) from cron.job where jobname = 'airtable-full-sync-daily';
drop trigger if exists trigger_airtable_sync_insert on public.token_reports;
drop trigger if exists trigger_airtable_sync_update on public.token_reports;
drop function if exists public.trigger_airtable_sync();
