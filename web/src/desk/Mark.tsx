/** Three rungs of a price ladder. */
export function Mark3({ size = 1 }: { size?: number }) {
  return <svg width={18 * size} height={14 * size} viewBox="0 0 18 14" aria-hidden="true"><path d="M0 1h18v3H0zM0 6h11v3H0zM0 11h14v3H0z" fill="currentColor" /></svg>;
}
