/** Shared by the Worker and static preview. Prefer Brotli for equal weights. */
export function wasmEncoding(accept: string | null | undefined) {
  if (accept == null) return 'gzip'
  const quality = new Map<string, number>()
  for (const item of accept.toLowerCase().split(',')) {
    const [coding, weight] = item.trim().split(/\s*;\s*q\s*=\s*/u)
    quality.set(coding, weight === undefined ? 1 : Number(weight))
  }
  const wildcard = quality.get('*') ?? 0
  const br = quality.get('br') ?? wildcard
  const gzip = quality.get('gzip') ?? wildcard
  const identity = quality.get('identity') ?? 0
  if (br > 0 && br >= gzip && br >= identity) return 'br'
  if (gzip > 0 && gzip >= identity) return 'gzip'
  if ((quality.get('identity') ?? quality.get('*')) === 0) return null
  return 'identity'
}
