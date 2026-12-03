export interface RoyalAvatar {
  id: string;
  label: string;
  initials: string;
  accentClass: string;
  symbol: string;
}

export const ROYAL_AVATARS: readonly RoyalAvatar[] = [
  { id: "royal-king", label: "Maharaja", initials: "MK", accentClass: "from-amber-400 to-amber-700", symbol: "♔" },
  { id: "emerald-queen", label: "Maharani", initials: "MQ", accentClass: "from-emerald-400 to-emerald-800", symbol: "♕" },
  { id: "ruby-ace", label: "Ruby Ace", initials: "RA", accentClass: "from-rose-500 to-red-800", symbol: "♥" },
  { id: "spade-knight", label: "Spade Knight", initials: "SK", accentClass: "from-slate-500 to-zinc-800", symbol: "♠" },
  { id: "diamond-duke", label: "Diamond Duke", initials: "DD", accentClass: "from-sky-400 to-blue-800", symbol: "♦" },
  { id: "club-baron", label: "Club Baron", initials: "CB", accentClass: "from-teal-400 to-emerald-900", symbol: "♣" },
  { id: "golden-lotus", label: "Golden Lotus", initials: "GL", accentClass: "from-yellow-300 to-orange-600", symbol: "✦" },
  { id: "imperial-star", label: "Imperial", initials: "IM", accentClass: "from-amber-500 to-rose-700", symbol: "★" },
] as const;

export function getAvatar(avatarId?: string | null): RoyalAvatar {
  return ROYAL_AVATARS.find((a) => a.id === avatarId) ?? ROYAL_AVATARS[0]!;
}

export function formatChips(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}K`;
  return `${sign}${abs.toLocaleString("en-IN")}`;
}