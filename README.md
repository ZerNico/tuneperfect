# Tune Perfect

A free and open source karaoke game for your living room. Sing alone or with friends, with real microphones or just your phones, on Windows, macOS and Linux.

**[Download](https://tuneperfect.org)** · [Report a bug](https://github.com/byzeni/tuneperfect/issues)

<img src="apps/web/public/images/shots/sing-group.webp" alt="Four players singing" width="800" />

## Features

- 🎤 **Sing with up to four players**, each with their own lane and live feedback on every note
- 📱 **Use your phone** to join, queue songs or sing, no microphone needed
- 🎵 **Bring your own UltraStar songs**, or sign in to USDB and sing from there
- 🎶 **Sing duets and medleys**, and save your favourite songs in playlists
- 🎉 **Party modes**: go one on one in Versus or play Tic Tac Toe in teams
- 🏆 **Clubs with shared highscores** to compete with your friends

<img src="apps/web/public/images/shots/select.webp" alt="Choosing a song" width="800" />

## Development

You need [Bun](https://bun.sh/docs/installation), [Rust](https://rustup.rs/), [Node.js](https://nodejs.org/) 24+, [Docker](https://docs.docker.com/compose/install/), [Caddy](https://caddyserver.com/docs/install) and [mkcert](https://github.com/FiloSottile/mkcert#installation).

Once, after cloning:

```bash
bun install
rustup target add wasm32-unknown-unknown
bun run --cwd packages/pitch build   # pitch detection for the phone app
bun run tuneperfect setup            # creates the .env files
mkcert -install
echo "127.0.0.1 tuneperfect.localhost api.tuneperfect.localhost app.tuneperfect.localhost" | sudo tee -a /etc/hosts
```

Then start the database and all apps:

```bash
docker compose -f docker-compose.dev.yml up -d
bun run tuneperfect dev     # or only some: --filter game --filter api
```

The game opens by itself. The phone app is at [app.tuneperfect.localhost](https://app.tuneperfect.localhost) and the website at [tuneperfect.localhost](https://tuneperfect.localhost).

Testing with a real phone, running the tests and the environment variables are in [docs/development.md](docs/development.md).

## Contributing

Issues and pull requests are welcome. Run the [checks](docs/development.md#checks) before opening one. [AGENTS.md](AGENTS.md) explains how the code is organised, for people too.

## License

[MIT](LICENSE)
