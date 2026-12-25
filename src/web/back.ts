/** Browser build: Back (the button, or the gesture on a phone) closes what is open before it leaves the site. */
export interface Trail {
  readonly state: unknown;
  push(state: unknown): void;
  back(): void;
}
const MARK = 'atlas-open';

/**
 * Keeps one extra step in the history while something is open. Going back uses it up: then one thing closes, and the
 * step is laid down again if more is open. A step left over with nothing open is passed over.
 * Returns what to call whenever something opened or closed.
 */
export function backCloses(trail: Trail, isOpen: () => boolean, close: () => void, onPop: (f: () => void) => void): () => void {
  let laid = trail.state === MARK;
  const sync = () => {
    if (laid || !isOpen()) return;
    laid = true;
    trail.push(MARK);
  };
  onPop(() => {
    if (trail.state === MARK) laid = true; // Forward again
    if (!laid || trail.state === MARK) return;
    laid = false;
    if (isOpen()) {
      close();
      sync();
    } else trail.back();
  });
  return sync;
}

export const browserTrail: Trail = {
  get state() {
    return history.state as unknown;
  },
  push: (s) => history.pushState(s, ''),
  back: () => history.back(),
};
