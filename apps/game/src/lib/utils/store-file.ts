import * as v from "valibot";

import { native } from "~/lib/native/client";
import { report } from "~/lib/report";

export interface StoreFile<T> {
  filename: string;
  schema: v.GenericSchema<unknown, T>;
  defaults: T;
}

function backupFilename(filename: string) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${filename.replace(/\.json$/, "")}_backup_${timestamp}.json`;
}

/** A missing file starts with defaults. Null means the original must not be overwritten. */
export async function readStoreFile<T extends object>({ filename, schema, defaults }: StoreFile<T>): Promise<T | null> {
  let data: Record<string, unknown> | null;
  try {
    data = await native.store.read({ file: filename });
  } catch (error) {
    console.error(`Couldn't read ${filename}, changes won't be saved:`, error);
    report("settings.read", error);
    return null;
  }

  if (!data || !Object.keys(data).length) return structuredClone(defaults);
  const result = v.safeParse(schema, data);
  if (result.success) return result.output;

  // Wait for the backup to reach disk before letting the store save defaults.
  const backup = backupFilename(filename);
  try {
    await native.store.writeNow({ file: backup, data });
  } catch (error) {
    console.error(`Couldn't back up ${filename}, changes won't be saved:`, error);
    return null;
  }
  console.warn(`${filename} is invalid, backed up to ${backup} and using defaults:`, result.issues);
  return structuredClone(defaults);
}

export async function saveStoreFile(filename: string, data: Record<string, unknown>) {
  try {
    await native.store.write({ file: filename, data });
  } catch (error) {
    console.error(`Couldn't save ${filename}:`, error);
    report("settings.save", error);
  }
}
