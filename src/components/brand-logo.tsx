import { useId } from "react";

// Convo brand mark: a C that is also a chat bubble (square bottom-left tail)
// with a play button inside. Geometry comes from the brand kit's master SVGs;
// don't redraw or retype it. Triangle is white on dark backgrounds, navy on light.
const C_PATH =
  "M144.69 -138.07A200 200 0 0 0 -200 0V188A12 12 0 0 0 -188 200H0A200 200 0 0 0 144.69 138.07A12 12 0 0 0 143.72 120.6L100.7 84.5A12 12 0 0 0 84.53 85.17A120 120 0 1 1 84.53 -85.17A12 12 0 0 0 100.7 -84.5L143.72 -120.6A12 12 0 0 0 144.69 -138.07Z";
const PLAY_PATH =
  "M-31.67 -45.37A12 12 0 0 1 -13.73 -55.8L66 -10.43A12 12 0 0 1 66 10.43L-13.73 55.8A12 12 0 0 1 -31.67 45.37Z";
const WORDMARK_PATH =
  "M127.91 -127.65A75.63 75.63 0 1 0 127.91 -18.35A7.45 7.45 0 0 0 127.55 -29.44L114.33 -40.52A7.45 7.45 0 0 0 104.6 -40.38A43.63 43.63 0 1 1 104.6 -105.62A7.45 7.45 0 0 0 114.33 -105.48L127.55 -116.56A7.45 7.45 0 0 0 127.91 -127.65ZM143.21 -73A75.63 75.63 0 1 0 294.46 -73A75.63 75.63 0 1 0 143.21 -73ZM175.21 -73A43.63 43.63 0 1 1 262.46 -73A43.63 43.63 0 1 1 175.21 -73ZM313.46 -82.93A65.7 65.7 0 0 1 444.86 -82.93V-7.45A7.45 7.45 0 0 1 437.42 0H420.31A7.45 7.45 0 0 1 412.86 -7.45V-82.93A33.7 33.7 0 0 0 345.46 -82.93V-7.45A7.45 7.45 0 0 1 338.02 0H320.91A7.45 7.45 0 0 1 313.46 -7.45ZM465.08 -135.73A7.45 7.45 0 0 1 471.97 -146L489.77 -146A7.45 7.45 0 0 1 496.66 -141.38L524.78 -72.88A7.45 7.45 0 0 0 538.56 -72.88L566.69 -141.38A7.45 7.45 0 0 1 573.57 -146L591.38 -146A7.45 7.45 0 0 1 598.26 -135.73L543.57 -2.52A7.45 7.45 0 0 1 536.68 2.1L526.66 2.1A7.45 7.45 0 0 1 519.78 -2.52ZM614.48 -73A75.63 75.63 0 1 0 765.74 -73A75.63 75.63 0 1 0 614.48 -73ZM646.48 -73A43.63 43.63 0 1 1 733.74 -73A43.63 43.63 0 1 1 646.48 -73Z";

export function LogoMark({ size = 32, onLight = false, className }: { size?: number; onLight?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  const [from, to] = onLight ? ["#0072E8", "#0092A8"] : ["#3B9BFF", "#22D3EE"];
  return (
    <svg
      viewBox="-204 -204 354 408"
      height={size}
      width={(size * 354) / 408}
      className={className}
      role="img"
      aria-label="Convo"
    >
      <defs>
        <linearGradient id={`cg${id}`} gradientUnits="userSpaceOnUse" x1="-200" y1="200" x2="150" y2="-200">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <path fill={`url(#cg${id})`} d={C_PATH} />
      <path fill={onLight ? "#0A0E1A" : "#FFFFFF"} d={PLAY_PATH} />
    </svg>
  );
}

// Custom-drawn "convo" lettering; inherits the text colour via currentColor.
export function Wordmark({ height = 20, className }: { height?: number; className?: string }) {
  return (
    <svg viewBox="0 -150 766 154" height={height} width={(height * 766) / 154} className={className} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={WORDMARK_PATH} />
    </svg>
  );
}

// Horizontal lockup. Proportions follow the brand kit: the wordmark's x-height
// is 0.6 of the mark height, centred on it, with a 0.4 mark-height gap.
export function Logo({ size = 32, onLight = false, className }: { size?: number; onLight?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center ${className ?? ""}`} style={{ gap: size * 0.4 }} aria-label="Convo" role="img">
      <LogoMark size={size} onLight={onLight} />
      <Wordmark height={size * 0.6} className={onLight ? "text-[#0A0E1A]" : "text-foreground"} />
    </span>
  );
}
