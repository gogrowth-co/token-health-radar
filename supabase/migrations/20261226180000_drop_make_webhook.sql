-- Gabriel 2026-12-26 ("go ahead with all ten"): Make is switched off. The trigger called make-webhook on every token page update and got
-- 503 each time (54 a day), because MAKE_WEBHOOK_URL was never set in this project. The functions make-webhook and test-webhook-send are
-- deleted from the repo and the project in the same change. Nothing changes in the Make account.
drop trigger if exists token_reports_make_webhook_trigger on public.token_reports;
drop function if exists public.trigger_make_webhook();
