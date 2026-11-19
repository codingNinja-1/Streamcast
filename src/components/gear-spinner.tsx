// A gear that keeps turning while something loads, so a slow form never shows
// as a blank box. Same shape as the "settings" icon; the embed snippet carries
// its own copy (GEAR_SVG_PATH) since it runs on the host's page, not in React.
export const GEAR_SVG_PATH =
  "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915";

export function GearSpinner({ size = 36, color, label = "Loading" }: { size?: number; color?: string; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex items-center justify-center text-primary">
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color ?? "currentColor"}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="animate-spin [animation-duration:1.4s]"
        aria-hidden
      >
        <path d={GEAR_SVG_PATH} />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </div>
  );
}
