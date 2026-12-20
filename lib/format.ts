/**
 * Display formatting for chain values. Pure functions — safe anywhere.
 */

/** Formats a 7-decimal base-unit amount as a decimal string, trimmed. */
export function fmtBase(amount: bigint | string, decimals = 7): string {
  const value = typeof amount === "bigint" ? amount : BigInt(amount);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = (abs % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** Formats for display with its unit: `0.0004 XLM`, `$0.001`. */
export function amountWithUnit(
  amount: bigint | string,
  asset: "XLM" | "USDC" | string,
): string {
  const value = fmtBase(amount);
  return asset === "USDC" ? `$${value} USDC` : `${value} ${asset || "XLM"}`;
}

/** Relative age from a unix-seconds timestamp: `12s ago`, `4m ago`, `3h ago`. */
export function relativeAge(unixSeconds: number, nowMs = Date.now()): string {
  const seconds = Math.max(0, Math.floor(nowMs / 1000 - unixSeconds));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
