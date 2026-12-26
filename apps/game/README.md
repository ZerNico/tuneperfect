# Tune Perfect Game

The desktop game: an Electron app with a Solid interface and a Rust addon for microphones, pitch detection and song files.

Set up the repository as described in the [root README](../../README.md#development), then:

```bash
bun run tuneperfect dev --filter game --filter api
bun run dev -- --songpath <folder>    # in this folder: only the game, with a song folder
bun run package                       # installers for this computer's system, in release/
```

How the code is organised is in [AGENTS.md](AGENTS.md).
