
import { Link } from "react-router-dom";
import { ConsentLink } from "@/components/ConsentBar";

export default function Footer() {
  return (
    <footer className="border-t">
      <div className="container flex flex-col items-center py-10 space-y-6">
        {/* Footer Content */}
        <div className="flex w-full flex-col items-center justify-between lg:flex-row lg:gap-x-8">
          <p className="whitespace-nowrap text-center text-sm text-muted-foreground">
            &copy; {new Date().getFullYear()} Token Health Scan. All rights reserved.
          </p>
          <nav className="mt-4 flex flex-col gap-0 text-center md:flex-row md:flex-wrap md:justify-center md:gap-x-6 md:gap-y-2 lg:mt-0 lg:justify-end">
            <Link to="/token-scan-guide" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Token Scan Guide
            </Link>
            <Link to="/token-sniffer-vs-tokenhealthscan" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              vs Token Sniffer
            </Link>
            <Link to="/solana-launchpads" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Solana Launchpads
            </Link>
            <Link to="/ethereum-launchpads" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Ethereum Launchpads
            </Link>
            <Link to="/pricing" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Pricing
            </Link>
            <Link to="/privacy" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Privacy
            </Link>
            <Link to="/terms" className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0">
              Terms
            </Link>
            <ConsentLink className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap text-sm text-muted-foreground underline-offset-4 hover:underline md:min-h-0" />
          </nav>
        </div>
        
        {/* Tagline */}
        <div className="max-w-4xl text-center">
          <p className="text-sm font-medium leading-relaxed mb-3">
            Data from 7+ live APIs. No cached results. Built for protocol teams.
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Token Health Scan provides automated token assessments using public data from third-party sources. This information is for informational purposes only and does not constitute financial, legal, or investment advice. Cryptoassets carry significant risk, including loss of capital. Always do your own research.
          </p>
        </div>
      </div>
    </footer>
  );
}
