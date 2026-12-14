import { native } from "~/lib/native/client";

export type RecordingOptions = Parameters<typeof native.recording.start>[0];

export interface RecordingLease {
  /**
   * Resolves once this lease's recording is running: `true` if it was started, `false` if a newer
   * lease or a release came first. Rejects when the recorder failed to start.
   */
  ready: Promise<boolean>;
  /** Stops the recording, unless a newer lease has taken the recorder over since. */
  release: () => Promise<void>;
}

/**
 * The native recorder is global, while its owners (the game, the settings' level meter) come and
 * go across screens. Starting and stopping crosses the Electron boundary, so one owner's teardown
 * can still be in flight when the next one starts. Every change is serialized here, and only the
 * newest lease may stop the recorder: an older owner's late release leaves a newer recording alone.
 */
function createRecorder() {
  let queue: Promise<unknown> = Promise.resolve();
  /** The newest lease, until it's released. */
  let owner: symbol | undefined;
  /** Whether the recorder is (or may be) running. */
  let recording = false;

  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  };

  const acquire = (options: RecordingOptions): RecordingLease => {
    const token = Symbol("recording");
    owner = token;

    const ready = serialize(async () => {
      // Superseded or released before it got its turn: nothing to start.
      if (owner !== token) return false;
      // A start replaces a running recording by itself.
      recording = true;
      try {
        await native.recording.start(options);
      } catch (error) {
        if (owner === token) owner = undefined;
        throw error;
      }
      return true;
    });

    const release = () =>
      serialize(async () => {
        if (owner !== token) return;
        owner = undefined;
        if (!recording) return;
        recording = false;
        await native.recording.stop().catch((error: unknown) => console.error("Failed to stop recording:", error));
      });

    return { ready, release };
  };

  return { acquire };
}

export const recorder = createRecorder();
