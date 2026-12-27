
import { memo } from "react";
import TokenSearchInput from "@/components/TokenSearchInput";
import AgentSearchInput from "@/components/agent-scan/AgentSearchInput";
import ScanScene from "@/components/scene/ScanScene";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const HeroSection = memo(() => {
  return (
    <section className="on-scene tone-brand relative isolate overflow-hidden [--horizon:74%]">
      <ScanScene focusX="50%" focusY="74%" sweep />

      <div className="container relative space-y-8 px-4 pb-32 pt-16 text-center md:px-6 md:pb-48 md:pt-24">
        {/* Notification Banner */}
        <div className="flex flex-wrap justify-center gap-2">
          <span className="glass inline-flex h-8 items-center gap-2 rounded-full px-4 text-sm font-medium">
            <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
            Built for protocol founders
          </span>
          <span className="glass inline-flex h-8 items-center rounded-full px-4 text-sm font-medium">Live data · Instant verdict</span>
        </div>
        <div className="mx-auto max-w-4xl space-y-4">
          <h1 className="text-5xl font-medium lg:text-6xl">
            Know exactly where your token stands.
          </h1>
          <p className="on-scene-muted mx-auto max-w-2xl text-base leading-relaxed">
            Five dimensions. One score. A ranked fix list — in 60 seconds. Free, no login.
          </p>
        </div>

        <div className="glass mx-auto max-w-xl rounded-xl p-4 text-left sm:p-6">
          <Tabs defaultValue="token" className="w-full">
            <TabsList className="mb-4 grid h-auto w-full grid-cols-2 rounded-full bg-white/10 p-1">
              <TabsTrigger value="token" className="min-h-[44px] whitespace-normal rounded-full text-white/80 data-[state=active]:bg-white data-[state=active]:text-black">Scan your protocol's token</TabsTrigger>
              <TabsTrigger value="agent" className="min-h-[44px] rounded-full text-white/80 data-[state=active]:bg-white data-[state=active]:text-black">Scan Agent</TabsTrigger>
            </TabsList>
            <TabsContent value="token">
              <TokenSearchInput large={true} placeholder="$PENDLE, $ARB, 0x1234…" />
              <p className="on-scene-muted mt-4 text-center text-xs">
                Free scan · Top 3 issues · No account needed · Pro unlocks full report
              </p>
            </TabsContent>
            <TabsContent value="agent">
              <AgentSearchInput large />
              <p className="on-scene-muted mt-4 text-center text-xs">
                Scan any ERC-8004 AI agent. 3 free scans included.
              </p>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </section>
  );
});

HeroSection.displayName = 'HeroSection';

export default HeroSection;
