import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

/** Store files are flat names like `settings.json` or `settings_backup_<timestamp>.json`. */
const STORE_FILE = /^[\w.-]+\.json$/;

const WRITE_DELAY_MS = 100;

type StoreData = Record<string, unknown>;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code === "ENOENT";

/**
 * JSON files in the app's data directory, one object each. Reads are served from memory
 * after the first load; writes are debounced, written atomically and flushed on quit.
 */
export class JsonStores {
  readonly #dir: string;
  readonly #cache = new Map<string, StoreData | null>();
  readonly #pendingWrites = new Map<string, NodeJS.Timeout>();
  /** The last write per file; the next one waits for it, so two writes never overlap. */
  readonly #writing = new Map<string, Promise<void>>();
  /** Per file: the version in the cache (bumped by every write) and the newest version on disk. */
  readonly #version = new Map<string, number>();
  readonly #written = new Map<string, number>();
  #tmpCounter = 0;
  /** Set by `flushSync`: the process is ending, async writes must not touch the files anymore. */
  #closed = false;

  constructor(dir: string) {
    this.#dir = dir;
  }

  /**
   * The file's object, or `null` if it doesn't exist. A file that isn't a JSON object is moved
   * aside (kept for recovery) and reads as `null`. Throws when the file can't be read (e.g.
   * permissions), so the caller doesn't take it for a missing one and overwrite it.
   */
  async read(file: string): Promise<StoreData | null> {
    const filePath = this.#path(file);
    if (this.#cache.has(file)) return this.#cache.get(file) ?? null;

    let text: string | null = null;
    try {
      text = await fsp.readFile(filePath, "utf8");
    } catch (error) {
      if (!isMissing(error)) throw error;
    }

    let data: StoreData | null = null;
    if (text !== null) {
      data = parseObject(text);
      if (!data) await this.#moveAside(file, filePath);
    }

    // A write that happened while reading wins.
    if (!this.#cache.has(file)) this.#cache.set(file, data);
    return this.#cache.get(file) ?? null;
  }

  write(file: string, data: StoreData): void {
    this.#path(file);
    this.#cache.set(file, data);
    this.#version.set(file, (this.#version.get(file) ?? 0) + 1);

    const pending = this.#pendingWrites.get(file);
    if (pending) clearTimeout(pending);
    this.#pendingWrites.set(
      file,
      setTimeout(() => {
        this.#pendingWrites.delete(file);
        this.#startWrite(file);
      }, WRITE_DELAY_MS),
    );
  }

  /**
   * Writes the file now and resolves once it's on disk; fails if it couldn't be written. For data that must be safe
   * before anything else happens (a backup of a file about to be replaced).
   */
  async writeNow(file: string, data: StoreData): Promise<void> {
    this.write(file, data);
    clearTimeout(this.#pendingWrites.get(file));
    this.#pendingWrites.delete(file);
    // Behind a running write, whatever became of it; this one reports its own error.
    const previous = this.#writing.get(file) ?? Promise.resolve();
    const writing = previous.then(() => this.#writeLatest(file));
    const settled = writing.catch(() => {});
    this.#writing.set(file, settled);
    void settled.then(() => {
      if (this.#writing.get(file) === settled) this.#writing.delete(file);
    });
    await writing;
    if ((this.#written.get(file) ?? 0) < (this.#version.get(file) ?? 0)) {
      throw new Error(`Store ${file} wasn't written (the app is closing)`);
    }
  }

  /** Writes every file with unsaved changes now and waits for every write still running. */
  async flush(): Promise<void> {
    for (const [file, timer] of this.#pendingWrites) {
      clearTimeout(timer);
      this.#startWrite(file);
    }
    this.#pendingWrites.clear();
    await Promise.all(this.#writing.values());
  }

  /**
   * Writes every file with unsaved changes, including ones an async write is still busy with, then closes the
   * store. Synchronous, for when the process ends before an async flush could finish. Async writes still running
   * check again right before renaming and give up, so they can't replace the newer file. (Only a rename the OS had
   * already started in that very moment could still land.)
   */
  flushSync(): void {
    for (const timer of this.#pendingWrites.values()) clearTimeout(timer);
    this.#pendingWrites.clear();
    this.#closed = true;
    for (const [file, version] of this.#version) {
      const data = this.#cache.get(file);
      if (!data || version <= (this.#written.get(file) ?? 0)) continue;
      const filePath = this.#path(file);
      fs.mkdirSync(this.#dir, { recursive: true });
      const tmp = this.#tmpPath(filePath);
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, filePath);
      this.#written.set(file, version);
    }
  }

  /** Queues a write of the file's latest data behind the one running. */
  #startWrite(file: string): void {
    const previous = this.#writing.get(file) ?? Promise.resolve();
    const writing = previous
      .then(() => this.#writeLatest(file))
      .catch((error: unknown) => console.error(`Failed to write store ${file}:`, error));
    this.#writing.set(file, writing);
    // Forget it once done, unless another write queued behind it.
    void writing.then(() => {
      if (this.#writing.get(file) === writing) this.#writing.delete(file);
    });
  }

  async #writeLatest(file: string): Promise<void> {
    const version = this.#version.get(file) ?? 0;
    const data = this.#cache.get(file);
    if (!data || version <= (this.#written.get(file) ?? 0)) return;

    const filePath = this.#path(file);
    await fsp.mkdir(this.#dir, { recursive: true });
    const tmp = this.#tmpPath(filePath);
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
    // A quit flush may have written a newer version meanwhile, or closed the store.
    if (this.#closed || version <= (this.#written.get(file) ?? 0)) {
      await fsp.rm(tmp, { force: true });
      return;
    }
    await fsp.rename(tmp, filePath);
    this.#written.set(file, version);
  }

  async #moveAside(file: string, filePath: string): Promise<void> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const aside = path.join(this.#dir, `${file.replace(/\.json$/, "")}_unreadable_${timestamp}.json`);
    console.error(`Store ${file} isn't a JSON object, moved it to ${aside}`);
    await fsp.rename(filePath, aside);
  }

  #path(file: string): string {
    if (!STORE_FILE.test(file)) throw new Error(`Invalid store file name: ${file}`);
    return path.join(this.#dir, file);
  }

  /** A temp file of its own per write, so an async write and the quit flush can't clash. */
  #tmpPath(filePath: string): string {
    return `${filePath}.${process.pid}-${this.#tmpCounter++}.tmp`;
  }
}

function parseObject(text: string): StoreData | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as StoreData) : null;
  } catch {
    return null;
  }
}
