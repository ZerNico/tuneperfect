# WebRTC: Agent Guide

What the game (host) and phones (guests) share: the oRPC contracts, oRPC over data channels, and connection helpers. Plain TypeScript without a framework or a build step. No game or app logic belongs here.

**Every change must work with released games and older phones.** New fields are optional, a new capability gets a `*_FEATURE` name that the game lists in `ping`, and unknown channels are ignored.

## How a phone connects

1. The phone creates the connection and its data channels and sends an offer through the API's signaling. The game answers
2. The phone calls `gameContract` (`src/contracts/`), the game serves it:
   - `game-rpc`: song lists, covers and everything else
   - `game-control`: ping, remote control and mic state, so they don't wait behind big replies. Only used once `ping` lists `CONTROL_CHANNEL_FEATURE`
   - `game-mic`: binary pitch frames while the phone is a microphone, no calls
3. Every signal of one attempt carries the same `session`, which the game echoes. Signals of older attempts are ignored. A second offer with the same session restarts ICE on the existing connection
4. The phone recovers by itself: an ICE restart when it's `disconnected`, a new connection when that fails, the heartbeat stops or an offer gets no answer

## Good to know

- TURN credentials expire after 24 hours. `createIceServerSource` refetches them hourly, and both sides set fresh ones before an ICE restart
- Messages over 16,000 characters are split and put back together in `src/orpc/data-channel.ts`, with limits on what a peer can make us keep in memory
- Timeouts and retry rules are in `src/utils/config.ts`
- `released/*.json` holds example messages of every released contract, and `released.test.ts` checks today's against them. When it fails, change the contract, never the file. **After each release** add its messages: `bun run record-release v1.2.3`
- `bun test` covers the transport. Connecting is tested in `apps/app` and in `packages/e2e`
