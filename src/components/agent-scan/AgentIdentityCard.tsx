import { Copy, ExternalLink } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { AgentScanData } from "@/lib/agent-scoring";
import ScanScene from "@/components/scene/ScanScene";
import { toneClass } from "@/lib/scoreBand";

interface AgentIdentityCardProps {
  data: AgentScanData;
  score: number;
  color: string;
  label: string;
}

const CHAIN_LABELS: Record<string, { label: string; color: string }> = {
  base: { label: "Base", color: "#0052ff" },
  ethereum: { label: "Ethereum", color: "#627eea" },
  polygon: { label: "Polygon", color: "#8247e5" },
  arbitrum: { label: "Arbitrum", color: "#28a0f0" },
};

export default function AgentIdentityCard({ data, score, label }: AgentIdentityCardProps) {
  const { toast } = useToast();
  const chain = CHAIN_LABELS[data.agent.chain] || { label: data.agent.chain, color: "#6b7280" };

  function copyAddress(addr: string) {
    navigator.clipboard.writeText(addr);
    toast({ title: "Copied!", description: addr.slice(0, 20) + "..." });
  }

  // the agent bands (lib/agent-scoring TRUST_LEVELS): trusted from 60, caution and low trust from 20, unverified below
  const tone = score >= 60 ? "healthy" : score >= 20 ? "risk" : "critical";

  return (
    <div className={`on-scene ${toneClass(tone)} relative isolate overflow-hidden rounded-xl border [--horizon:70%]`}>
      <ScanScene rings={false} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2" style={{ background: "radial-gradient(80% 100% at 50% 100%, hsl(var(--tone) / 0.28), transparent)" }} />

      <div className="relative grid gap-8 p-6 md:grid-cols-2 md:items-end md:p-8">
        {/* the verdict */}
        <div className="min-w-0">
          <span className="glass inline-flex h-8 items-center gap-2 rounded-full px-4 text-sm font-medium">
            <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
            {label}
          </span>
          <p className="on-scene-muted mt-8 text-sm">{data.agent.name} trust score</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="display-number">{Math.round(score)}</span>
            <span className="display-unit">/100</span>
          </div>
        </div>

        {/* who the agent is, on glass */}
        <div className="glass min-w-0 space-y-4 rounded-xl p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/15 text-xl font-semibold">
              {data.agent.name.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-semibold">{data.agent.name}</h1>
              <div className="data on-scene-muted mt-1 flex items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: chain.color }} />
                  {chain.label}
                </span>
                <span>ID: {data.agent.agentId}</span>
              </div>
            </div>
          </div>

          {data.agent.description && (
            <p className="on-scene-muted line-clamp-3 text-sm">{data.agent.description}</p>
          )}

          {data.agent.serviceTypes && data.agent.serviceTypes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {data.agent.serviceTypes.map((type, i) => (
                <span key={i} className="rounded-full bg-white/10 px-3 py-1 text-xs">{type}</span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-white/15 pt-4">
            {data.agent.owner && (
              <button type="button" onClick={() => copyAddress(data.agent.owner!)} className="glass-chip data" aria-label="Copy owner address">
                <span className="on-scene-muted font-sans">Owner:</span>
                {data.agent.owner.slice(0, 6)}...{data.agent.owner.slice(-4)}
                <Copy className="h-4 w-4 opacity-70" />
              </button>
            )}
            <a className="glass-chip" href={`https://8004scan.io/agents/${data.agent.chain}/${data.agent.agentId}`} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" /> 8004scan
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
