/**
 * Chess knight logo mark — used in the nav across all pages.
 * Rendered inside a w-7 h-7 rounded-lg bg-indigo-500 container.
 */
export function LogoIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="white"
      stroke="none"
      aria-hidden="true"
    >
      {/* Chess knight silhouette facing right */}
      <path d="
        M 7 21
        L 17 21
        L 17 19
        L 15.5 19
        L 14.5 16
        C 16.5 14.8 18 12.5 18 10
        C 18 8 17.2 6.5 16 5.5
        L 17 4
        L 15 3.5
        L 14 5
        C 13.4 4.7 12.7 4.5 12 4.5
        C 9.2 4.5 7 6.8 7 10
        C 7 11.2 7.4 12.4 8 13.3
        L 7.5 15
        L 9 15.5
        L 8.5 19
        L 7 19
        Z
      " />
      {/* Eye */}
      <circle cx="14" cy="9" r="0.8" fill="#6366f1" />
    </svg>
  );
}

/**
 * Full logo lockup: icon mark + wordmark. Accepts className for the wrapper.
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
