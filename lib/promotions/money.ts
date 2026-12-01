/** Integer-cent helpers. The engine never adds or rounds floating-point dollars. */

export const toCents = (dollars: number): number => Math.round(Number((Number(dollars) * 100).toFixed(6)));
export const fromCents = (cents: number): number => Math.round(cents) / 100;
export const formatMoney = (dollars: number): string => `$${dollars.toFixed(2)}`;
export const formatCents = (cents: number): string => formatMoney(fromCents(cents));

/**
 * Rounds exact (fractional) cent amounts to integers whose sum is exactly
 * round(sum of exact), using largest remainder. Each result is floor or ceil of its
 * input, so it never exceeds an integer cap the input respected.
 */
export function roundShares(exact: number[]): number[] {
  const clean = exact.map((e) => (e > 0 && Number.isFinite(e) ? e : 0));
  const target = Math.round(clean.reduce((s, e) => s + e, 0) + 1e-9);
  const floors = clean.map((e) => Math.floor(e + 1e-9));
  let remaining = target - floors.reduce((s, f) => s + f, 0);
  const order = clean
    .map((e, i) => ({ i, frac: e - floors[i] }))
    .filter((x) => x.frac > 1e-9)
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remaining <= 0) break;
    floors[i] += 1;
    remaining -= 1;
  }
  return floors;
}

/**
 * Splits `total` cents across items proportionally to `weights`, as integers that
 * sum exactly to min(total, sum(weights)). With weights = caps, no item exceeds its cap.
 */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const t = Math.min(Math.round(total), sum);
  return roundShares(weights.map((w) => (Math.max(0, w) * t) / sum));
}
