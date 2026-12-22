import { execFileSync } from "node:child_process";

import { expect } from "@playwright/test";

import { solidDiagnostics, test, title } from "./game";

test("sign in, restore the session, join the TV, queue a song and leave", async ({ page, game }) => {
  // Include errors from the old document during reload and subscription teardown on leave.
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const diagnostics = solidDiagnostics(page);
  // Only the Compose service created for this invocation. Authentication still goes through the real API.
  const email = "singer@example.invalid";
  execFileSync(
    "docker",
    [
      "compose",
      "-f",
      "compose.yaml",
      "-p",
      process.env.E2E_PROJECT!,
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "tuneperfect_test",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      `hash=${process.env.E2E_PASSWORD_HASH}`,
      "-v",
      `email=${email}`,
    ],
    {
      input: `INSERT INTO users (username, email, password, email_verified, created_at, updated_at)
            VALUES ('Singer', :'email', :'hash', true, now(), now())
            ON CONFLICT (email) DO UPDATE SET lobby_id = NULL;`,
    },
  );
  const code = game.getByText(/^[A-HJ-NP-Z2-9]{8}$/);
  await expect(code).toBeVisible();
  await page.goto("/sign-in");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const lobbyCode = page.getByLabel("Lobby code");
  await expect(lobbyCode).toBeVisible();
  await page.context().clearCookies({ name: "access_token" });
  await page.reload();
  await expect(lobbyCode).toBeVisible();
  expect((await page.context().cookies()).some((cookie) => cookie.name === "access_token" && cookie.httpOnly)).toBe(
    true,
  );
  // The game looks for new members every few seconds. Someone faster than that must still get the songs.
  let noticed = false;
  await game.route("**/rpc/lobby/currentLobby", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (!noticed) body.json.users = [];
    await route.fulfill({ response, json: body });
  });
  await lobbyCode.fill((await code.innerText()).trim());
  await page.getByRole("link", { name: /Browse songs/ }).click({ timeout: 25_000 });
  await expect(page.getByPlaceholder("Search songs")).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByText("The game hasn't shared any songs yet")).toBeHidden();
  noticed = true;
  await expect(page.getByRole("button", { name: `Add ${title} to the queue` })).toBeVisible();
  const search = page.getByPlaceholder("Search songs");
  await search.fill("no matching chart");
  await expect(page.getByText("No songs match your search")).toBeVisible();
  await search.fill("rehearsal");
  await page.getByRole("button", { name: `Add ${title} to the queue` }).click();
  await expect(page.getByText("Queued", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Up next/ }).click();
  await expect(page.getByText("Requested by Singer", { exact: true }).first()).toBeVisible();
  await game.getByRole("button", { name: "Sing", exact: true }).click();
  const preview = game.getByRole("button", { name: /Up next/ }).filter({ hasText: title });
  await expect(preview).toContainText("Singer");

  // A new document must reopen its data channels and recover the same queue from the TV.
  await page.reload();
  await expect(page.getByText("Queued", { exact: true })).toBeVisible({ timeout: 25_000 });
  await page.getByRole("link", { name: "Lobby", exact: true }).first().click();
  await page.getByRole("button", { name: "Leave lobby" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Leave lobby" }).click();
  await expect(lobbyCode).toBeVisible();

  // A background session check may be refreshing cookies when the user signs out.
  await page.goto("/edit-profile");
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await expect(signOut).toBeVisible();
  await page.context().clearCookies({ name: "access_token" });
  const release = Promise.withResolvers<void>();
  const refresh = "**/rpc/auth/refreshToken";
  await page.route(
    refresh,
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const [pending] = await Promise.all([
    page.waitForRequest(refresh),
    page.evaluate(() => window.dispatchEvent(new Event("visibilitychange"))),
  ]);
  try {
    await signOut.click();
  } finally {
    release.resolve();
  }
  // Check only after both responses have had the chance to write their cookies.
  expect((await pending.response())?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/sign-in/);
  const cookies = await page.context().cookies();
  expect(cookies.filter(({ name }) => name === "access_token" || name === "refresh_token")).toHaveLength(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  expect(pageErrors).toEqual([]);
  expect(diagnostics).toEqual([]);
});

test.describe("settings", () => {
  test.use({ mode: "settings" });
  test("discards unsaved edits, saves a draft and recovers from a broken avatar", async ({ game }) => {
    const button = (name: string) => game.getByRole("button", { name, exact: true });
    const master = game.getByRole("slider", { name: "Master Volume" });
    await button("Settings").click();
    await button("Volume").click();
    await master.fill("35");
    await game.keyboard.press("Escape");
    await button("Volume").click();
    await expect(master).toHaveValue("100");
    await master.fill("65");
    await button("Save").click();
    await button("Volume").click();
    await expect(master).toHaveValue("65");
    await game.keyboard.press("Escape");

    await button("Local Players").click();
    await game.getByRole("button", { name: /Rehearsal Singer/ }).click();
    await button("Change Avatar").click();
    const error = game.getByText("This image could not be opened.");
    await expect(error).toBeVisible();
    await game.keyboard.press("Escape");
    await expect(error).toBeHidden();
    await button("Change Avatar").click();
    await expect(game.getByLabel("Crop Avatar")).toBeVisible();
    await game.keyboard.press("F7");
    await game.keyboard.press("Enter");
    await expect(button("Remove Avatar")).toBeVisible();
    await expect(game.getByAltText("Rehearsal Singer")).toHaveJSProperty("naturalWidth", 256);
  });
});

test.describe("saved scores", () => {
  test.use({ mode: "offline" });
  test("a local singer's highscore survives a fresh renderer", async ({ game }) => {
    const sing = game.getByRole("button", { name: "Sing", exact: true });
    await sing.click();
    await expect(game.getByText(title, { exact: true }).first()).toBeVisible();
    // Use the playground's in-memory pitch source in the ordinary dev renderer so the real
    // score screen runs. Nothing is stored that could enable simulated singing after reload.
    await game.evaluate(async () => {
      const moduleUrl = new URL("/src/lib/game/simulated-singer.ts", location.href);
      const { setSimulatedSinger } = await import(moduleUrl.href);
      setSimulatedSinger(1);
    });
    await game.keyboard.press("Enter");
    await game.getByRole("button", { name: /Add Player/ }).click();
    await game.getByRole("button", { name: /Rehearsal Singer/ }).click();
    await game.getByRole("button", { name: "Start", exact: true }).click();
    await expect(game.getByText("Score", { exact: true }).first()).toBeVisible({ timeout: 25_000 });
    await expect(game.getByText(/^100[,.\s]?000$/).first()).toBeVisible();
    await game.reload();
    await sing.click();
    await expect(game.getByText("Rehearsal Singer", { exact: true })).toBeVisible();
    await expect(game.getByText(/^100[,.\s]?000$/)).toBeVisible();
  });
});

test.describe("microphones", () => {
  test.use({ mode: "offline" });
  test("a song goes on without its microphone and says so", async ({ game }) => {
    // The profile's "Test input" doesn't exist, like a microphone that was unplugged.
    await game.getByRole("button", { name: "Sing", exact: true }).click();
    await expect(game.getByText(title, { exact: true }).first()).toBeVisible();
    await game.keyboard.press("Enter");
    await game.getByRole("button", { name: /Add Player/ }).click();
    await game.getByRole("button", { name: /Rehearsal Singer/ }).click();
    await game.getByRole("button", { name: "Start", exact: true }).click();
    await expect(game.getByText("“Test input” is disconnected.", { exact: false }).first()).toBeVisible();
    await expect(game.getByText("Mic disconnected", { exact: true })).toBeVisible();
    await expect(game.getByText("Score", { exact: true }).first()).toBeVisible({ timeout: 25_000 });
  });
});

test.describe("gameplay", () => {
  test.use({ mode: "playground" });
  test("play a local chart with the simulated singer through the end of the round", async ({ game }) => {
    const accuracy = game.getByLabel(/Simulated singer accuracy/);
    await accuracy.fill("1");
    await accuracy.blur();
    const song = game.getByRole("button", { name: new RegExp(title) });
    await song.click();
    await expect(game.getByText(title, { exact: true }).first()).toBeVisible();
    await expect(game.getByText(/^100[,.\s]?000$/).first()).toBeVisible();
    await expect(song).toBeVisible();
  });
});
