// The Pulse Sweep mark (token-health-scan/_templates/brand-assets/ths-mark.svg). The curve keeps its overshoot and the small
// bump before it: do not tidy it into a plain heartbeat line.
export default function BrandMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" className={className} aria-hidden="true">
      <defs><clipPath id="ths-mark-clip"><circle cx="40" cy="40" r="32" /></clipPath></defs>
      <circle cx="40" cy="40" r="32" fill="#3B66FF" opacity=".32" />
      <g clipPath="url(#ths-mark-clip)">
        <path d="M-6 44 H22 C24 44 24.5 38 27 38 S29.5 44 32 44 C34 44 34.5 22 37.5 22 S41 60 45 60 C48.5 60 49 44 53 44 H86 V-6 H-6 Z" fill="#3B66FF" />
      </g>
      <path d="M-6 44 H22 C24 44 24.5 38 27 38 S29.5 44 32 44 C34 44 34.5 22 37.5 22 S41 60 45 60 C48.5 60 49 44 53 44 H86" fill="none" stroke="#FF7A45" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" clipPath="url(#ths-mark-clip)" />
    </svg>
  );
}
