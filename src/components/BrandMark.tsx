// The Pulse Sweep mark (token-health-scan/_templates/brand-assets/ths-mark.svg, and ths-mark-light.svg on a light ground). The
// curve runs past the disc on both sides and keeps the small bump before the spike: do not clip it or tidy it into a plain
// heartbeat line. The browser tab uses the same drawing: public/icon.svg, icon-180.png and favicon.ico.
const CURVE = "M-6 44 H22 C24 44 24.5 38 27 38 S29.5 44 32 44 C34 44 34.5 22 37.5 22 S41 60 45 60 C48.5 60 49 44 53 44 H86";
export default function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" className={`overflow-visible ${className}`} aria-hidden="true">
      <defs><clipPath id="ths-mark-clip"><circle cx="40" cy="40" r="32" /></clipPath></defs>
      <circle cx="40" cy="40" r="32" className="fill-[#AFC0F5] dark:fill-[#3B66FF] dark:opacity-[0.32]" />
      <g clipPath="url(#ths-mark-clip)"><path d={`${CURVE} V-6 H-6 Z`} fill="#3B66FF" /></g>
      <path d={CURVE} fill="none" strokeLinecap="round" strokeLinejoin="round" className="stroke-[#E85A20] [stroke-width:4.4] dark:stroke-[#FF7A45] dark:[stroke-width:5]" />
    </svg>
  );
}
