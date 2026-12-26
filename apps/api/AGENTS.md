# API: Agent Guide

Bun server with oRPC, Drizzle (PostgreSQL), Redis and Valibot. It serves the same router twice: `/rpc` for our own typed clients and `/v1.0` as OpenAPI (OAuth callbacks, email links, updates, images). `apps/app` and `apps/game` import its `Client` type.

## Commands

```bash
bun run dev                # port 3002, needs PostgreSQL and Redis (docker-compose.dev.yml) and .env
bun test                   # unit tests, no services needed
bun run db:generate        # writes a migration after a change to schema.ts
bun run db:studio
```

- Migrations in `drizzle/` run by themselves when the server starts. Never edit one that was released
- `*.integration.test.ts` only run with `TEST_POSTGRES_URL` set to a throwaway database, like in CI. The Redis outage test also needs `TEST_REDIS_URL`

## Structure

Each domain is a folder in `src/`: `router.ts` (routes), `service.ts` (logic, a class exported as a singleton), `models.ts` (Valibot schemas), and where needed `middleware.ts` and `jobs.ts`. `src/user/` is a good example.

```ts
export const thingRouter = os.prefix("/things").router({
  get: base
    .errors({ NOT_FOUND: { status: 404 } })
    .use(requireUser)
    .input(v.object({ id: v.pipe(v.string(), v.uuid()) }))
    .handler(async ({ context, errors, input }) => { ... }),
});
```

- Start routes from `base` (`src/base.ts`): it brings the rate limit, error reporting and `context.db`
- Declare expected failures with `.errors()` and throw them typed. Anything else is a 500 and gets reported
- Rate limits are per route, through `.meta({ rateLimit })`. Without Redis requests pass unlimited, right away. That holds for starting, a stopped Redis and one that doesn't answer: await nothing from Redis without a timeout
- Tables are in `src/lib/db/schema.ts`, relations in `relations.ts`. Use `timestampColumns` for every table
- Let the database decide races (unique constraints, `returning`, `for("update")`), not a check followed by a write
- A new environment variable goes in `src/config/env.ts`, `.env.example` and `test/setup.ts`
- A new client origin goes in `allowedOrigins` (`src/index.ts`): it's used for CORS and CSRF protection

## Auth

- The access token is a 5 minute JWT, the refresh token rotates. Both are HTTP-only cookies
- A `refresh_tokens` row is one login (device). Its `id` names it on the Devices page, `updatedAt` is when it was last used. It ends after 30 idle days, one year at most
- A replaced refresh token works for 30 more seconds, for other tabs refreshing at the same time: they only get an access token. Presenting it later ends that login
- Emailed tokens are stored hashed like refresh tokens. A new password ends every open reset link
- Send email with `sendEmailInBackground`: waiting for the mail server would tell whether an address has an account
- OAuth: `OAuthClient` (`src/auth/oauth/client.ts`) does everything shared, including the guard against taking over an unverified account. A provider only adds its endpoints and how to read a profile
- Responses that contain other users select `publicUserColumns`, never email or account fields

## Lobbies and WebRTC

- A game authenticates with its lobby token (`Authorization` header), a phone with its session. `requireLobbyOrUser` takes both
- Signaling is in memory, so the API can only run as one instance
- `webrtc.getIceServers` must keep returning an array: released games read it that way. TURN is only included once a game and a phone share a lobby, because creating a lobby needs no account
- TURN credentials are signed with `TURN_SECRET` and expire. Never hand out a static password. Helm generates the secret in production (`helm/tuneperfect/README.md`), locally it matches `docker-compose.dev.yml`

## Errors and admins

- `src/telemetry/` counts errors of the game, the phone app and this API: one row per kind of error, daily numbers next to it, never single events. `captureError` is for our own ones. `daily_counts` holds everything the game counts, one row per day, event, value and version. Downloads come from GitHub's totals once an hour (`downloads.ts`)
- Anyone can send reports, the game is public. New fields need a fixed list or a maximum length. `withinLimit` refuses without Redis, unlike the normal rate limit
- `requireAdmin` needs `role = 'admin'` on the user, set by hand in the database. It answers "not found" to everyone else

## Tests

`test/setup.ts` is preloaded and replaces `src/lib/db`, `redis`, `email` and the error capture with stubs. Call routes directly with `call(router.route, input, { context })` and the helpers in `test/helpers.ts`. Set what the database returns per test: `(db.query.users.findFirst as Mock).mockResolvedValue(user)`.

`src/released-games.test.ts` has the requests installed games send. When it fails, add something new next to the old route instead of editing the request.
