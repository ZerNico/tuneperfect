import { setTimeout as delay } from "node:timers/promises";

/** A dev script can own a whole process tree (Turbo, Vite, Electron). Only signal groups we created. */
async function stop(child: Bun.Subprocess, group: boolean) {
  if (process.platform === "win32" && group && child.exitCode === null) {
    await Bun.spawn(["taskkill", "/pid", String(child.pid), "/t", "/f"], { stdout: "ignore", stderr: "ignore" }).exited;
    return;
  }
  const kill = (signal: NodeJS.Signals) => {
    if (group && process.platform !== "win32") {
      try {
        process.kill(-child.pid, signal);
        return;
      } catch {
        // The script may already have exited.
      }
    }
    if (child.exitCode === null && !child.signalCode) child.kill(signal);
  };
  kill("SIGTERM");
  const exited = await Promise.race([child.exited, delay(3000, undefined, { ref: false })]);
  if (exited === undefined) kill("SIGKILL");
  await child.exited;
}

export function supervise() {
  const controller = new AbortController();
  const { signal } = controller;
  const children: { child: Bun.Subprocess; group: boolean }[] = [];
  const interrupt = () => controller.abort();
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);

  function track<T extends Bun.Subprocess>(name: string, child: T, group = false): T {
    children.push({ child, group });
    void child.exited.then((code) => {
      if (name === "game" && code === 0) interrupt();
      else controller.abort(new Error(`${name} exited with code ${code}.`));
    });
    return child;
  }

  function dev(name: string, cwd: string, env: Record<string, string | undefined>, args: string[] = []) {
    signal.throwIfAborted();
    track(
      name,
      Bun.spawn([process.execPath, "run", "dev", ...args], {
        cwd,
        env: { ...process.env, ...env },
        stdout: "inherit",
        stderr: "inherit",
        detached: process.platform !== "win32",
      }),
      true,
    );
  }

  async function close() {
    interrupt();
    await Promise.allSettled(children.map(({ child, group }) => stop(child, group)));
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
  return { signal, track, dev, close };
}
