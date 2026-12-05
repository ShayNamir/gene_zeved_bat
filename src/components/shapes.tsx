export const ANSWER_COLORS = ["#e21b3c", "#1368ce", "#d89e00", "#26890c", "#864cbf", "#0aa2a8"];
export const TF_COLORS = ["#1368ce", "#e21b3c"];

export function colorFor(type: string, i: number) {
  return type === "tf" ? TF_COLORS[i] : ANSWER_COLORS[i];
}

export function Shape({ index, type, size = 32 }: { index: number; type?: string; size?: number }) {
  const i = type === "tf" ? (index === 0 ? 1 : 0) : index;
  const common = { width: size, height: size, viewBox: "0 0 32 32", "aria-hidden": true } as const;
  switch (i) {
    case 0:
      return (
        <svg {...common}>
          <path d="M16 3 L30 28 L2 28 Z" fill="#fff" />
        </svg>
      );
    case 1:
      return (
        <svg {...common}>
          <path d="M16 2 L30 16 L16 30 L2 16 Z" fill="#fff" />
        </svg>
      );
    case 2:
      return (
        <svg {...common}>
          <circle cx="16" cy="16" r="13" fill="#fff" />
        </svg>
      );
    case 3:
      return (
        <svg {...common}>
          <rect x="4" y="4" width="24" height="24" rx="2" fill="#fff" />
        </svg>
      );
    case 4:
      return (
        <svg {...common}>
          <path d="M16 2 L20 12 L31 12 L22 19 L25 30 L16 23 L7 30 L10 19 L1 12 L12 12 Z" fill="#fff" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M16 29 C4 20 1 13 5 7 C9 2 14 4 16 8 C18 4 23 2 27 7 C31 13 28 20 16 29 Z" fill="#fff" />
        </svg>
      );
  }
}
