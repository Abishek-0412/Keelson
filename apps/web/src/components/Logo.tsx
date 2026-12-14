/** The Keelson symbol (assets/brand/keelson-symbol.svg), coloured from the theme. Decorative: the name sits next to it. */
export function Logo({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="51 120 410 260" className={className} aria-hidden="true" focusable="false">
      <g fill="none" stroke="var(--color-brand)" strokeLinecap="round">
        <path d="M91 187 Q255.5 271 420 187" strokeWidth="14" />
        <path d="M91 187 L173 335 M197 220 L233 335 M315 220 L278 335 M420 187 L338 335" strokeWidth="23" />
        <path d="M120 335 H391" strokeWidth="29" />
      </g>
      <g fill="var(--color-brand)">
        <circle cx="91" cy="187" r="25" />
        <circle cx="197" cy="220" r="23" />
        <circle cx="315" cy="220" r="23" />
      </g>
      <circle cx="420" cy="187" r="25" fill="var(--color-brand-node)" />
    </svg>
  );
}
