/** 1900 -> "$1.9k", 52920 -> "$52.9k", 500 -> "$500". */
export function formatPrice(dollars: number): string {
  if (dollars < 1000) return `$${dollars}`;
  const thousands = Math.round(dollars / 100) / 10;
  return `$${thousands}k`;
}
