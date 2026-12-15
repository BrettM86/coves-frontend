/** Read at transition start so changes take effect without a reload. */
export function motionDuration(milliseconds: number): number {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ? 0
    : milliseconds
}
