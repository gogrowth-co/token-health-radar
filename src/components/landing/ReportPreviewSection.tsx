
import { memo } from "react";

const ReportPreviewSection = memo(() => {
  return (
    <section className="py-12 md:py-16">
      <div className="container px-4 md:px-6">
        <div className="text-center mb-8 md:mb-10">
          <h2 className="text-2xl md:text-3xl font-bold tracking-tighter">Here's What Your Token Report Looks Like</h2>
        </div>
        
        <div className="mx-auto max-w-sm lg:max-w-4xl">
          <div className="relative overflow-hidden rounded-xl border">
            {/* a phone gets the phone capture: the desktop one shrunk to 390 px is unreadable */}
            <picture>
              <source media="(max-width: 1023px)" srcSet="/lovable-uploads/token-health-scan-product-phone.png" width="780" height="1530" />
              <img 
                src="/lovable-uploads/token-health-scan-product.png" 
                alt="Token Health Scan result for Chainlink: the health score out of 100 with its verdict, and the scores for security, tokenomics, liquidity, community and development" 
                className="w-full h-auto"
                loading="lazy"
                width="1600"
                height="656"
            />
            </picture>
          </div>
          <p className="text-center text-sm text-muted-foreground mt-4">
            Real report showing smart contract flags, liquidity, and token data
          </p>
        </div>
      </div>
    </section>
  );
});

ReportPreviewSection.displayName = 'ReportPreviewSection';

export default ReportPreviewSection;
