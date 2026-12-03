// Plays card flights one after another. If new moves arrive while something is still flying, the current flight is finished at once
// (it jumps to its landing spot) and the old, not yet started flights are skipped (the table already shows their result); then the new
// moves play. Nothing here waits for the user or for a timer: it never blocks input or delays a turn.

export interface FlightHandle {
  /** Jump to the end right now. */
  finish(): void;
  /** Resolves when the flight has ended (by itself or through finish()). */
  done: Promise<void>;
}

export class AnimationQueue<M> {
  private pending: M[] = [];
  private current: FlightHandle | null = null;

  constructor(
    /** Starts one flight. `reduced` is true when the player prefers reduced motion: play a plain fade instead of a flight. */
    private readonly play: (move: M, reduced: boolean) => FlightHandle,
    private readonly reducedMotion: () => boolean,
    /** Called for each move that was dropped without playing (so the caller can tidy up). */
    private readonly onSkip: (move: M) => void = () => undefined,
  ) {}

  push(moves: M[]): void {
    this.settle();
    this.pending = [...moves];
    this.next();
  }

  /** Finish the running flight instantly and drop everything waiting. */
  settle(): void {
    const skipped = this.pending;
    this.pending = [];
    const running = this.current;
    this.current = null;
    running?.finish();
    skipped.forEach((m) => this.onSkip(m));
  }

  get busy(): boolean { return this.current !== null || this.pending.length > 0; }

  private next(): void {
    if (this.current) return;
    const move = this.pending.shift();
    if (move === undefined) return;
    const handle = this.play(move, this.reducedMotion());
    this.current = handle;
    void handle.done.then(() => {
      if (this.current === handle) { this.current = null; this.next(); }
    });
  }
}
