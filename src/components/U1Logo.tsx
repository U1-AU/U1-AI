/** The approved square U1 artwork, rendered at the existing accessible size.
 * Keep it static: surrounding CSS controls motion and reduced-motion preferences. */
export function U1Logo({ size = 34, ready = true }: { size?: number; ready?: boolean }) {
  return <img
    className={`u1-logo${ready ? ' is-ready' : ' is-loading'}`}
    src={size <= 32 ? '/brand/u1-icon-64.png' : '/brand/u1-icon-128.png'}
    width={size} height={size} alt="U1 AI" draggable={false}
  />;
}
