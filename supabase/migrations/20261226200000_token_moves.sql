-- Tokens whose page points at a contract that is no longer the token (Gabriel 2026-12-26). `moved`: the page shows a notice instead of a
-- score and the daily refresh skips it. `bridged`: still scanned, with a note saying which copy of the token it is.
create table if not exists public.token_moves (
  token_symbol text primary key check (token_symbol = lower(token_symbol)),
  chain_id text not null,
  token_address text not null check (token_address = lower(token_address)),
  status text not null check (status in ('moved', 'bridged')),
  notice text not null,
  new_symbol text,
  new_chain text,
  new_address text,
  source_url text not null,
  moved_on date,
  created_at timestamptz not null default now()
);
alter table public.token_moves enable row level security;   -- no policy: read by the service role only (refresh-token-page, token-health-mcp)
revoke all on public.token_moves from anon, authenticated;

insert into public.token_moves (token_symbol, chain_id, token_address, status, notice, new_symbol, new_chain, new_address, source_url, moved_on) values
('aitech', '0x38', '0x2d060ef4d6bf7f9e5edde373ab735513c0e4f944', 'moved',
 'This token has moved. Solidus AI Tech is now AITECH Cloud Network, and its token moved from BNB Chain to Ethereum as ACN, one for one. We no longer score the old contract.',
 'ACN', '0x1', '0x3e76dd57e649a263a532cc9bcc58b32a065fb2a4', 'https://aitech.io/blogs/official-migration-announcement', '2026-04-30'),
('om', '0x38', '0xf78d2e7936f5fe18308a3b2951a93b6c4a41f5e2', 'moved',
 'This token has moved. MANTRA closed the move from its old OM token in January 2026, and each OM became 4 MANTRA on MANTRA''s own chain in March 2026. We cannot scan that chain yet, so this page has no score.',
 null, null, null, 'https://docs.mantrachain.io/mantra-token-background', '2026-01-15'),
('sei', '0x1', '0xbdf43ecadc5cef51b7d1772f722e40596bc1788b', 'bridged',
 'This page covers the copy of SEI bridged to Ethereum through LayerZero, not the main SEI token on the Sei network.',
 null, null, null, 'https://www.coingecko.com/en/coins/layerzero-bridged-sei', null)
on conflict (token_symbol) do nothing;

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
  where not exists (select 1 from public.token_moves m where m.token_symbol = lower(r.token_symbol) and m.status = 'moved')
$$;
revoke all on function public.token_refresh_due() from public, anon, authenticated;
grant execute on function public.token_refresh_due() to service_role;
