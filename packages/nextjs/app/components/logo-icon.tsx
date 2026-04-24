/**
 * Signal/analysis waveform logo mark — used in the nav across all pages.
 * Rendered inside a small indigo rounded square.
 */
export function LogoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="white"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

/**
 * Full logo lockup: icon mark + wordmark.
 */
export function LogoLockup({ className }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className ?? ""}`}>
      <span className="w-7 h-7 rounded-lg bg-indigo-500 flex items-center justify-center shrink-0">
        <LogoIcon />
      </span>
      <span className="text-white font-semibold tracking-tight">Decision Copilot</span>
    </span>
  );
}
