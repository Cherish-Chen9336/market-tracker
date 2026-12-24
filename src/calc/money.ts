/** Round to 8 decimal places to remove computer arithmetic dust (see docs/calculations.md, section 0). */
export function round8(x: number): number {
  // Integers (including every huge finite number) have no decimals to remove; x * 1e8 could overflow.
  if (Number.isInteger(x)) return x
  // Where doubles are spaced 1e-8 or wider, x has no finer dust to remove and the * 1e8 round trip is not exact.
  if (Math.abs(x) >= 2 ** 26) return x
  return Math.round(x * 1e8) / 1e8
}

/** Whole cents in an amount of RMB. */
export function toCents(rmb: number): number {
  return Math.round(rmb * 100)
}

export function fromCents(cents: number): number {
  return cents / 100
}

/** Split `totalCents` into `n` whole-cent parts; the last part takes the remainder. */
export function splitCents(totalCents: number, n: number): number[] {
  const each = Math.floor(totalCents / n)
  const parts = Array<number>(n).fill(each)
  parts[n - 1] = totalCents - each * (n - 1)
  return parts
}
