/**
 * Percent-encodes a value for use as one URL path segment, keeping `:` and
 * `@` literal. Both are legal path characters (RFC 3986 `pchar`), and leaving
 * them raw keeps DIDs (`did:plc:…`) and `name@origin` readable in links.
 */
export function encodePathSegment(value: string): string {
  return encodeURIComponent(value).replaceAll('%3A', ':').replaceAll('%40', '@')
}
