# Error Report: Agent Guide

Turns an error into what may leave a device: its kind, the place in our code, and nothing a person typed or stored.
Used by the game's main process and the API.

- **Allow, don't filter.** A message is only kept when it matches one JavaScript writes itself (`KNOWN_MESSAGES`). Never add
  one that can hold a path, a song, a name or an address
- `describeError` is for reports sent automatically. `describeForPlayer` keeps the message, for a report the player reads first
- Every kind of text that must not get out has a line in `index.test.ts`
