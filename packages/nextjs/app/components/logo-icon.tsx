/**
 * Chess rook logo mark — used in the nav across all pages.
 * Rendered inside a small indigo rounded square.
 */
export function LogoIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="white"
      stroke="none"
      aria-hidden="true"
    >
      {/* Battlements: three teeth */}
      <rect x="2"  y="1" width="3" height="4" rx="0.5" />
      <rect x="8"  y="1" width="4" height="4" rx="0.5" />
      <rect x="15" y="1" width="3" height="4" rx="0.5" />
      {/* Tower body */}
      <path d="M3 5 h14 v9 H3 Z" />
      {/* Base */}
      <rect x="1" y="14" width="18" height="3" rx="1" />
      {/* Arrow slot in body */}
      <rect x="8.5" y="7.5" width="3" height="4" rx="0.5" fill="#6366f1" />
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
