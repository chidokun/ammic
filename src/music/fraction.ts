/** Phân số chính xác dùng BigInt để chia nhịp không làm tròn. */
export type Frac = { readonly n: bigint; readonly d: bigint }

function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a
  if (b < 0n) b = -b
  while (b !== 0n) {
    const t = a % b
    a = b
    b = t
  }
  return a
}

export function frac(n: bigint | number, d: bigint | number = 1n): Frac {
  let nn = BigInt(n)
  let dd = BigInt(d)
  if (dd === 0n) throw new RangeError('mẫu số 0')
  if (dd < 0n) {
    nn = -nn
    dd = -dd
  }
  const g = gcd(nn, dd) || 1n
  return { n: nn / g, d: dd / g }
}

export const ZERO = frac(0)
export const ONE = frac(1)
export const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d)
export const sub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d)
export const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d)
export const mulInt = (a: Frac, k: number) => frac(a.n * BigInt(k), a.d)
export const divInt = (a: Frac, k: number) => frac(a.n, a.d * BigInt(k))
export const cmp = (a: Frac, b: Frac) => {
  const x = a.n * b.d - b.n * a.d
  return x < 0n ? -1 : x > 0n ? 1 : 0
}
export const min = (a: Frac, b: Frac) => (cmp(a, b) <= 0 ? a : b)
export const toNumber = (a: Frac) => Number(a.n) / Number(a.d)
export const toString = (a: Frac) => (a.d === 1n ? `${a.n}` : `${a.n}/${a.d}`)
