/**
 * Pay-per-scan flow shared by the HTTP endpoint (x402-scan) and the MCP tool (token-health-mcp).
 *
 * Order follows the x402 "authorization" flow: verify (read-only) -> run the scan -> settle.
 * USDC only moves after the scan succeeded. A payment that fails verification or a scan that
 * fails never reaches /settle, so the payer is not charged for a result they did not get.
 *
 * The 402 offers one quote per configured rail (Solana, Base and/or Monad); the payer picks one and the
 * verify/settle calls go to that rail's facilitator.
 *
 * Every attempt is written to public.x402_payments. payload_hash is unique, so a signed
 * payment can buy exactly one scan.
 */

import { serviceKey } from './keys.ts';
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.7";
import {
  buildPaymentRequired,
  buildRequirements,
  explorerUrl,
  networkLabel,
  loadX402Config,
  matchesRequirements,
  probeRail,
  settlePayment,
  sha256Hex,
  verifyPayment,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirements,
  type Rail,
  type ResourceInfo,
  type SettleResponse,
  type X402Config,
} from "./x402.ts";
import { asV3, verdictText, type V3Limit, type V3Score } from "./scoreText.ts";

const CHAIN_IDS: Record<string, string> = {
  ethereum: "0x1", eth: "0x1",
  polygon: "0x89", matic: "0x89",
  bsc: "0x38", bnb: "0x38",
  arbitrum: "0xa4b1",
  base: "0x2105",
  solana: "solana", sol: "solana",
};

export const SUPPORTED_CHAINS = ["ethereum", "bsc", "polygon", "arbitrum", "base", "solana"];

export interface ScanInput {
  address: string;
  chain: string;
}

export function normalizeScanInput(input: ScanInput): { address: string; chainName: string; chainId: string } | { error: string } {
  const chainName = String(input.chain ?? "").toLowerCase().trim();
  const chainId = CHAIN_IDS[chainName];
  if (!chainId) return { error: `Unsupported chain. Use one of: ${SUPPORTED_CHAINS.join(", ")}` };
  const raw = String(input.address ?? "").trim();
  if (chainId === "solana") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw)) return { error: "Invalid Solana address (expected base58, 32-44 chars)" };
    return { address: raw, chainName: "solana", chainId };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) return { error: "Invalid EVM address (expected 0x + 40 hex chars)" };
  return { address: raw.toLowerCase(), chainName, chainId };
}

export interface ScanResult {
  name: string | null;
  symbol: string | null;
  address: string;
  chain: string;
  overall_score: number | null;
  overall_reason: string | null;
  /** What was missing or came from one source. 3.x: the scan is still sold unless a data source was down (isFullScore). */
  partial: Array<{ dimension: string; input: string; why: string }> | null;
  scores: Record<string, number | null>;
  /** 3.x: the weighted average before any limit. The overall is this, or the strictest limit when that is lower. */
  average: number | null;
  /** 3.x: dangers that set a maximum for the overall, strictest first. Listed also when there is no overall. */
  limits: V3Limit[];
  /** 3.x: "ordinary", or the kind of token our scores do not apply to (stablecoin, wrapped, bridged, staked). */
  token_class: { class: string; label: string; note: string } | null;
  scoring_version: string | null;
  verdict: string;
  scan_duration_ms: number;
  /** Why each dimension scored what it did: the inputs used (value, points, max) and the inputs left out. */
  evidence: ScanEvidence | null;
}

export interface ScanEvidence {
  completeness_pct: number | null;
  average?: number | null;
  limits?: V3Limit[];
  dimensions: Record<string, {
    score: number | null;
    status: string;
    reason?: string;
    inputs_used: Record<string, { value: unknown; points: number; max: number }>;
    inputs_excluded: Record<string, string>;
    partial?: Record<string, { why: string; max: number }>;
    limit?: V3Limit;
  }>;
}

/**
 * run-token-scan stores the full score breakdown in token_scans in the same transaction as the scan, so the evidence
 * is read back from there (by scan_id, else the latest row for the token). Never fails the paid scan: null on error.
 */
async function loadEvidence(scanId: string | null, address: string, chainId: string): Promise<{ evidence: ScanEvidence; stored: unknown } | null> {
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey()!);
    let query = db.from("token_scans").select("dimension_scores, completeness_pct");
    query = scanId
      ? query.eq("id", scanId)
      : query.eq("token_address", address).eq("chain_id", chainId).order("scanned_at", { ascending: false });
    const { data } = await query.limit(1).maybeSingle();
    const dims = (data?.dimension_scores as any)?.dimensions;
    if (!dims) return null;
    const v3 = asV3(data?.dimension_scores);
    return { stored: data?.dimension_scores, evidence: { completeness_pct: data?.completeness_pct ?? null, ...(v3 ? { average: v3.average ?? null, limits: v3.limits ?? [] } : {}), dimensions: dims } };
  } catch {
    return null;
  }
}

/**
 * What is a verdict to pay for. 2.x: only a full score (Gabriel 2026-12-26: partial results stay free). 3.x (Gabriel 2026-12-28, "ok,
 * follow your recommendation"): any scan with an overall score, unless a data source was down for one of its checks. A 3.x score is
 * "partial" for most tokens only because nobody publishes their unlock schedule, or because one source lists the holders: those are
 * facts about the token and the result is still a verdict. X not being read does not void it either (40% of a 7.5% category).
 */
const SOURCE_DOWN = /did not answer|provider_failed|timeout|rate_limited|circuit_open|budget_exhausted/;
export const sourceDown = (partial: unknown[] | null | undefined): boolean => (partial ?? []).some((p: any) => SOURCE_DOWN.test(String(p?.why ?? "")));
export const isFullScore = (r: { overall_score: number | null; partial?: unknown[] | null; scoring_version?: string | null }): boolean =>
  typeof r.overall_score === "number" && (Number(String(r.scoring_version ?? "").split(".")[0]) >= 3 ? !sourceDown(r.partial) : !r.partial?.length);

/** Why a scan is not sold, in words the payer can act on. One text for the HTTP endpoint, the MCP tool and the partner endpoint. */
export function notChargedText(r: ScanResult): string {
  if (r.token_class && r.token_class.class !== "ordinary") return `Not scored: ${r.token_class.label.toLowerCase()}. The scores are for ordinary tokens.`;
  if (typeof r.overall_score !== "number") return `Not scored: not enough verified data for a verdict.${r.limits.length ? " The dangers we did find are in limits." : ""}`;
  return Number(String(r.scoring_version).split(".")[0]) >= 3 ? "Partial score only: a data source did not answer during this scan. The partial list names it. Try again in a few minutes." : "Partial score only: a security check has no agreed answer.";
}

function verdictFor(scores: Record<string, number | null>, overall: number | null, reason: string | null, partial: ScanResult["partial"] = null): string {
  if (typeof overall !== "number") return `Not scored: ${reason ?? "not enough verified data"}.`;
  const level = overall >= 80 ? "Healthy token" : overall >= 60 ? "Moderate risk token" : overall >= 40 ? "Elevated risk token" : "High risk token";
  const valid = Object.entries(scores).filter(([, v]) => typeof v === "number") as [string, number][];
  const weakest = valid.sort(([, a], [, b]) => a - b)[0];
  return `${partial?.length ? "Partial score. " : ""}${level} (${overall}/100).${weakest ? ` Weakest dimension: ${weakest[0]} at ${weakest[1]}/100.` : ""}`;
}

/** run-token-scan accepts a user JWT or x-internal-secret only (the service-role key is rejected). */
export async function runScan(address: string, chainName: string, chainId: string): Promise<ScanResult> {
  const secret = Deno.env.get("INTERNAL_API_SECRET");
  if (!secret) throw new Error("INTERNAL_API_SECRET is not configured");
  const start = Date.now();
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/run-token-scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": secret },
    body: JSON.stringify({ token_address: address, chain_id: chainId, user_id: null, force_refresh: false }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) throw new Error(data?.error ?? `Scan failed (HTTP ${res.status})`);
  const stored = await loadEvidence(data.scan_id ?? null, address, chainId);
  const partial = Array.isArray(data.partial) && data.partial.length ? data.partial : null;
  const v3 = asV3(stored?.stored) ?? v3FromResponse(data);
  return {
    name: data.token_name ?? null,
    symbol: data.token_symbol ?? null,
    address,
    chain: chainName,
    overall_score: data.overall_score ?? null,
    overall_reason: data.overall_reason ?? null,
    partial,
    scores: data.scores ?? {},
    average: data.average ?? null,
    limits: Array.isArray(data.limits) ? data.limits : [],
    token_class: data.token_class ?? null,
    scoring_version: data.scoring_version ?? null,
    verdict: v3 ? verdictText(v3) : verdictFor(data.scores ?? {}, data.overall_score ?? null, data.overall_reason ?? null, partial),
    scan_duration_ms: Date.now() - start,
    evidence: stored?.evidence ?? null,
  };
}

/** The scan answered but its stored row could not be read back: the answer itself still carries the limits, so the verdict follows them. */
function v3FromResponse(data: any): V3Score | null {
  return asV3({ scoring_version: data.scoring_version, overall: data.overall_score ?? null, overall_reason: data.overall_reason, average: data.average ?? null, limits: data.limits ?? [], token_class: data.token_class ?? undefined,
    partial: data.partial ?? undefined, dimensions: Object.fromEntries(Object.entries(data.scores ?? {}).map(([k, score]) => [k, { score }])) });
}

export type PaidScanOutcome =
  | { kind: "invalid_input"; message: string }
  | { kind: "not_configured" }
  | { kind: "facilitator_down"; message: string }
  | { kind: "ledger_error"; message: string }
  | { kind: "payment_required"; required: PaymentRequired }
  | { kind: "scan_failed"; message: string }
  | { kind: "not_scored"; result: ScanResult }
  | { kind: "ok"; result: ScanResult; settle: SettleResponse; explorer: string };

export interface PaidScanRequest {
  payment: PaymentPayload | null;
  resource: ResourceInfo;
  channel: "http" | "mcp";
  input: ScanInput;
}

function ledger() {
  return createClient(Deno.env.get("SUPABASE_URL")!, serviceKey()!);
}

export async function executePaidScan(req: PaidScanRequest): Promise<PaidScanOutcome> {
  const norm = normalizeScanInput(req.input);
  if ("error" in norm) return { kind: "invalid_input", message: norm.error };

  const cfg: X402Config | null = loadX402Config();
  if (!cfg) return { kind: "not_configured" };

  // Quote every configured rail. A rail whose facilitator is down is left out; only all-down is an outage.
  const memo = `ths:${norm.chainName}:${norm.address}`;
  const quotes: { rail: Rail; requirements: PaymentRequirements }[] = [];
  const failures: string[] = [];
  for (const rail of cfg.rails) {
    try {
      const feePayer = await probeRail(rail);
      quotes.push({ rail, requirements: buildRequirements(cfg, rail, feePayer || undefined, memo) });
    } catch (e) {
      failures.push(`${rail.network}: ${(e as Error).message}`);
    }
  }
  if (quotes.length === 0) return { kind: "facilitator_down", message: failures.join("; ") };
  const networks = quotes.map((q) => networkLabel(q.rail.network)).join(" or ");
  const required = (error?: string) => ({
    kind: "payment_required" as const,
    required: buildPaymentRequired(quotes.map((q) => q.requirements), req.resource, error ?? `Payment required: pay per scan in USDC on ${networks}`),
  });

  if (!req.payment) return required();
  // The client echoes the requirements it chose; it must be exactly one of the quotes.
  const chosen = quotes.find((q) => q.requirements.network === req.payment!.accepted?.network);
  if (!chosen || !matchesRequirements(req.payment.accepted, chosen.requirements)) return required("Payment does not match the requirements");
  const { rail, requirements } = chosen;
  // Bind the payment to the scan it was signed for: the client echoes the resource it was quoted.
  if (req.payment.resource?.url !== req.resource.url) return required("Payment was signed for a different resource");

  const db = ledger();
  const payloadHash = await sha256Hex(JSON.stringify(req.payment.payload));
  const base = {
    channel: req.channel,
    network: rail.network,
    asset: requirements.asset,
    amount_atomic: requirements.amount,
    pay_to: requirements.payTo,
    token_address: norm.address,
    chain: norm.chainName,
    payload_hash: payloadHash,
  };
  let { data: row, error: insertError } = await db.from("x402_payments").insert({ ...base, status: "pending" }).select("id").single();
  if (insertError?.code === "23505") {
    // Same signed payment again. Only a payment that never settled (verify failed, scan failed, or a transient
    // settle failure) may be retried; the claim is atomic so two concurrent retries cannot both win.
    const claim = await db
      .from("x402_payments")
      .update({ status: "pending", error: null })
      .eq("payload_hash", payloadHash)
      .in("status", ["void", "unsettled"])
      .select("id")
      .maybeSingle();
    if (claim.error) return { kind: "ledger_error", message: claim.error.message };
    if (!claim.data) return required("This payment was already used");
    row = claim.data;
    insertError = null;
  }
  if (insertError || !row) return { kind: "ledger_error", message: insertError?.message ?? "could not record payment" };
  const mark = (patch: Record<string, unknown>) => db.from("x402_payments").update(patch).eq("id", row.id);

  let verified: Awaited<ReturnType<typeof verifyPayment>>;
  try {
    verified = await verifyPayment(rail, req.payment, requirements);
  } catch (e) {
    // Nothing was settled: free the payment for a retry.
    await mark({ status: "void", error: `verify: ${(e as Error).message}`.slice(0, 500) });
    return { kind: "facilitator_down", message: "facilitator unreachable during verify" };
  }
  if (!verified.isValid) {
    await mark({ status: "void", error: `verify: ${verified.reason ?? "invalid"}` });
    return required(`Payment verification failed: ${verified.reason ?? "invalid payment"}`);
  }

  let result: ScanResult;
  try {
    result = await runScan(norm.address, norm.chainName, norm.chainId);
  } catch (e) {
    await mark({ status: "void", payer: verified.payer ?? null, error: `scan: ${(e as Error).message}`.slice(0, 500) });
    return { kind: "scan_failed", message: (e as Error).message };
  }

  // No overall score means the scanner could not verify enough data to give a verdict. The payer gets the
  // partial data for free and nothing is settled: you pay for a result you can act on. The same for a partial score.
  if (!isFullScore(result)) {
    await mark({ status: "void", payer: verified.payer ?? null, error: typeof result.overall_score === "number" ? "partial_score" : "not_scored", scoring_version: result.scoring_version });
    return { kind: "not_scored", result };
  }

  let settle: SettleResponse;
  try {
    settle = await settlePayment(rail, req.payment, requirements);
  } catch (e) {
    // The facilitator may or may not have broadcast. Keep the row retryable and flag it for reconciliation.
    await mark({ status: "unsettled", payer: verified.payer ?? null, error: `settle: no response (${(e as Error).message})`.slice(0, 500) });
    return { kind: "facilitator_down", message: "facilitator unreachable during settle" };
  }
  if (!settle.success) {
    await mark({ status: "unsettled", payer: settle.payer ?? verified.payer ?? null, error: `settle: ${settle.errorReason}` });
    return required(`Settlement failed: ${settle.errorReason}`);
  }

  // The payer has been charged and the scan is delivered. Record it, retrying once; if the ledger is down the
  // transaction signature is in the logs for reconciliation.
  const settledPatch = {
    status: "settled",
    settled_at: new Date().toISOString(),
    payer: settle.payer ?? verified.payer ?? null,
    tx_signature: settle.transaction,
    overall_score: result.overall_score,
    scoring_version: result.scoring_version,
    token_symbol: result.symbol,
    scores: result.scores,
    evidence: result.evidence,
  };
  let recorded = await mark(settledPatch);
  if (recorded.error) recorded = await mark(settledPatch);
  if (recorded.error) {
    console.error(`[x402] settled but ledger update failed: tx=${settle.transaction} payload_hash=${payloadHash} error=${recorded.error.message}`);
  }
  return { kind: "ok", result, settle, explorer: explorerUrl(settle.network, settle.transaction) };
}
