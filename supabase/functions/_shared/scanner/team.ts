// Is a real team still building this? (scoring 3.0, Development.) The project's whole public GitHub over 90 days, people only: one
// repository was often the wrong one (PancakeSwap's token list, Arbitrum's docs) and bots wrote most of Pendle's commits.
import { type Field, ok, type SourceRef, unknown } from './field.ts';
import type { ScanContext } from './http.ts';

export interface TeamFacts {
  owner: Field<string>;
  people_90d: Field<number>;
  weeks_active_13: Field<number>;
  commits_90d: Field<number>; // by people; at most 100 read per repository
  bot_commits_90d: Field<number>;
  active_repos_90d: Field<number>;
}
const REPOS = 8;
const DAY = 86_400_000;
const BOT = /\bbots?\b|\[bot\]|^(github-)?actions(-user)?$|renovate|dependabot|semantic-release|-bot$|^bot-/i;
export const NO_CODE = 'no public code found';

export function emptyTeam(reason: any, detail: string, refs: SourceRef[] = []): TeamFacts {
  const u = <T>(unit?: string) => unknown<T>(reason, detail, refs, unit ? { unit } : {});
  return { owner: u(), people_90d: u('people'), weeks_active_13: u('weeks'), commits_90d: u('commits'), bot_commits_90d: u('commits'), active_repos_90d: u('repositories') };
}

export function githubOwner(url: string | null | undefined): string | null {
  return url?.match(/github\.com\/([A-Za-z0-9-]{1,39})/i)?.[1] ?? null;
}

/**
 * @param unread a source that could have listed the code but did not answer this time. Then "none found" is not a fact (LEO, 2026-12-27:
 *        its website timed out and it read as "no public code").
 * @param blocked a source that refuses automated reads (a website behind a bot wall). It will refuse next time too, so this is not a
 *        failure to retry: KAITO's page was held for it and rescanned every hour (2026-12-28). Development is then not scored.
 * @param urls GitHub links in trust order; the first account that exists is read, a later one only when it shows more people at work. */
export async function collectTeam(ctx: ScanContext, urls: string[], now: Date = new Date(), unread: string | null = null, blocked: string | null = null): Promise<TeamFacts> {
  const owners = [...new Set(urls.map(githubOwner).filter((o): o is string => !!o).map((o) => o.toLowerCase()))].slice(0, 2);
  const nothing = (detail: string) => (unread ? emptyTeam('provider_failed', `no code found yet, but ${unread} could not be read this time`)
    : blocked ? emptyTeam('blocked', `no code link found, and the project's ${blocked} blocks automated reads`) : emptyTeam('not_found', detail));
  if (!owners.length) return nothing(NO_CODE);
  const reads: TeamFacts[] = [];
  for (const o of owners) {
    let t = await readOwner(ctx, o, now);
    // A renamed account is gone under its old name, but GitHub still redirects its repositories (IQ: EveripediaNetwork).
    if (t.people_90d.reason === 'not_found') {
      const moved = await movedTo(ctx, urls.find((u) => githubOwner(u)?.toLowerCase() === o && /github\.com\/[^/]+\/[^/]+/i.test(u)));
      if (moved && moved.toLowerCase() !== o) t = await readOwner(ctx, moved, now);
    }
    reads.push(t);
  }
  const good = reads.filter((r) => r.people_90d.status === 'ok').sort((a, b) => (b.people_90d.value as number) - (a.people_90d.value as number));
  return good[0] ?? reads.find((r) => r.people_90d.reason !== 'not_found') ?? nothing(reads[0].people_90d.detail ?? NO_CODE);
}

async function movedTo(ctx: ScanContext, repoUrl: string | undefined): Promise<string | null> {
  const m = repoUrl?.match(/github\.com\/([^/]+)\/([^/?#]+)/i);
  const key = Deno.env.get('GITHUB_API_KEY');
  if (!m || !key) return null;
  const r = await ctx.fetchJson('github', `https://api.github.com/repos/${m[1]}/${m[2].replace(/\.git$/, '')}`, { headers: { Authorization: `token ${key}`, Accept: 'application/vnd.github.v3+json', 'User-Agent': 'TokenHealthScan/1.0' }, retries: 0, excerpt: (d) => ({ full_name: d?.full_name }) });
  return r.ok ? r.data?.owner?.login ?? null : null;
}

async function readOwner(ctx: ScanContext, owner: string, now: Date): Promise<TeamFacts> {
  const key = Deno.env.get('GITHUB_API_KEY');
  if (!key) return emptyTeam('provider_failed', 'GITHUB_API_KEY not configured');
  const headers = { Authorization: `token ${key}`, Accept: 'application/vnd.github.v3+json', 'User-Agent': 'TokenHealthScan/1.0' };
  const since = new Date(now.getTime() - 90 * DAY).toISOString();
  const list = await ctx.fetchJson('github', `https://api.github.com/users/${owner}/repos?sort=pushed&per_page=100`, { headers, retries: 1, excerpt: (d) => ({ owner, repos: Array.isArray(d) ? d.length : null }) });
  if (!list.ok) return emptyTeam(list.reason, list.reason === 'not_found' ? `GitHub account ${owner} does not exist` : `github.com/${owner}: ${list.detail ?? list.reason}`, [list.ref]);
  if (!Array.isArray(list.data)) return emptyTeam('provider_failed', `github.com/${owner}: unexpected answer`, [list.ref]);
  const active = list.data.filter((r: any) => r && !r.fork && !r.archived && Date.parse(r.pushed_at) >= Date.parse(since));
  const read = active.slice(0, REPOS);
  const got = await Promise.all(read.map((r: any) => ctx.fetchJson('github', `https://api.github.com/repos/${owner}/${encodeURIComponent(r.name)}/commits?since=${since}&per_page=100`, { headers, retries: 1, excerpt: (d) => ({ repo: r.name, commits: Array.isArray(d) ? d.length : null }) })));
  // A busy repository fills the first page (100 commits) in days, and would read as one active week: read up to three more pages.
  await Promise.all(got.map(async (g, i) => {
    if (!g.ok || !Array.isArray(g.data) || g.data.length < 100) return;
    const more = await Promise.all([2, 3, 4].map((p) => ctx.fetchJson('github', `https://api.github.com/repos/${owner}/${encodeURIComponent(read[i].name)}/commits?since=${since}&per_page=100&page=${p}`, { headers, retries: 1 })));
    for (const m of more) if (m.ok && Array.isArray(m.data)) g.data.push(...m.data);
  }));
  // an empty repository answers 409: nothing written there, not a failure
  const failed = got.filter((g) => !g.ok && g.status !== 409 && g.status !== 204);
  if (failed.length && failed.length * 2 > got.length) return emptyTeam(failed[0].ok ? 'provider_failed' : failed[0].reason, `github.com/${owner}: ${failed.length} of ${got.length} repositories did not answer`, [list.ref, failed[0].ref]);
  const people = new Set<string>();
  const weeks = new Set<number>();
  let commits = 0, bots = 0;
  for (const g of got) {
    if (!g.ok || !Array.isArray(g.data)) continue;
    for (const c of g.data) {
      const who = String(c?.author?.login ?? c?.commit?.author?.email ?? c?.commit?.author?.name ?? '').toLowerCase();
      // the committer date is when it landed; an author date can be years old after a rebase
      const at = Date.parse(c?.commit?.committer?.date ?? c?.commit?.author?.date ?? '');
      if (!who || !Number.isFinite(at)) continue;
      if (c?.author?.type === 'Bot' || BOT.test(who) || BOT.test(String(c?.commit?.author?.name ?? ''))) { bots++; continue; }
      commits++;
      people.add(who);
      const w = Math.floor((now.getTime() - at) / (7 * DAY));
      if (w >= 0 && w < 13) weeks.add(w);
    }
  }
  const refs = [list.ref, ...got.map((g) => g.ref)];
  const detail = `github.com/${owner}: the ${read.length} most recently updated of ${active.length} active repositories, 90 days, bots left out${failed.length ? `; ${failed.length} did not answer` : ''}`;
  const n = (v: number, unit: string) => ok(v, refs, { unit, confidence: failed.length ? 'low' as const : 'medium' as const, detail });
  return { owner: ok(owner, list.ref), people_90d: n(people.size, 'people'), weeks_active_13: n(weeks.size, 'weeks'), commits_90d: n(commits, 'commits'), bot_commits_90d: n(bots, 'commits'), active_repos_90d: n(active.length, 'repositories') };
}
