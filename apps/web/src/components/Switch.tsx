/** An on/off switch: a button with role="switch", so screen readers announce its state. */
export function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-border bg-surface-2 transition-colors aria-checked:border-accent aria-checked:bg-accent disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className="ml-0.5 size-4.5 rounded-full bg-white shadow-sm transition-transform group-aria-checked:translate-x-5"
      />
    </button>
  );
}
