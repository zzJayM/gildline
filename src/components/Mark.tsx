export function Mark({ size = 36, tone = "tile" }: { size?: number; tone?: "tile" | "plain" }) {
  return (
    <svg width={size} height={size} viewBox={tone === "plain" ? "7 13 42 42" : "0 0 64 64"} aria-hidden="true">
      {tone === "tile" ? (
        <>
          <rect x="2" y="2" width="60" height="60" rx="16" fill="#221E19" />
          <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" fill="none" stroke="#C6A15B" strokeWidth="1.5" />
        </>
      ) : null}
      <path
        d="M41.4 19.6 A16.2 16.2 0 1 0 41.6 42.8"
        fill="none"
        stroke="#E4C98A"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <path d="M30.4 32.2 H46.2" stroke="#C6A15B" strokeWidth="5.2" strokeLinecap="butt" />
      <path d="M46.2 32.2 V40.2" stroke="#C6A15B" strokeWidth="5.2" strokeLinecap="round" />
      <path d="M20 50.2 H44" stroke="#C6A15B" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
