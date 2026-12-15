// Writing the note the user is in. A keystroke schedules the write, so that a
// burst of typing costs one file write, and the panel hiding or another note
// opening writes at once: the app can quit right after either.

const WRITE_DELAY_MS = 400;

export type Saver = {
  /** schedule writes the note once the user stops typing for a moment. */
  schedule: () => void;
  /** flush writes now, and cancels the scheduled write. */
  flush: () => Promise<void>;
};

export function createSaver(write: () => Promise<void>, onError?: (err: unknown) => void): Saver {
  let timer = 0;
  let inFlight: Promise<void> | null = null;

  function cancel() {
    window.clearTimeout(timer);
    timer = 0;
  }

  async function run(): Promise<void> {
    const previous = inFlight;
    const current = (async () => {
      if (previous) await previous.catch(() => {});
      await write();
    })();
    inFlight = current;
    try {
      await current;
    } finally {
      if (inFlight === current) inFlight = null;
    }
  }

  return {
    schedule() {
      cancel();
      timer = window.setTimeout(() => {
        timer = 0;
        void run().catch((err) => onError?.(err));
      }, WRITE_DELAY_MS);
    },
    async flush() {
      cancel();
      await run();
    },
  };
}
