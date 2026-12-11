# Long-poll reads of the game API

Two reads of `/api/game/v1` can be held by the API until there is something to answer, so a game
server hears of a change within a second without asking every few seconds. The schemas and limits
are in `packages/game-contract/src/long-poll.ts` (`LONG_POLL`), the server code in
`apps/server/src/services/game/long-poll/` (`hold.ts`, `wake.ts`). A plugin that sends no `wait`
is served as before.

## `POST /players:revs?wait=<0..20>&since=<cursor>`

The revs sweep of ARCHITECTURE.md §7.2. With `wait` and `since` the call answers when a rev of a
listed player on the calling server changes, when the published build changes, or after `wait`
seconds. Every answer carries all revs plus `cursor`, `version` (the bootstrap `version` section)
and `wait`.

It answers at once when `since` is missing, when `wait` is 0 or absent, or when the cursor is not
the current one.

## `GET /rcon?wait=<0..20>`

The claim of queued console commands (`RconClaimResponseSchema`). The call is held until a command
for the calling server is inserted, or `wait` seconds passed. A command is claimed by the read that
answers the call, never while the call waits and never for a connection that is gone (a claim whose
connection dropped during the read is given back), at most 10 per answer. Without `wait` the call
answers at once with `wait: 0`. The rate limit is 120 calls per minute.

## Wake-ups and limits

- Held calls are woken by the commit: the API replica's change stream runs the routes of
  `services/live/game-wake.ts`, which wake the calls the change concerns (a queued command by its
  server, a rev by its player, the build for every server). The held call then reads again itself.
- While that stream is down, a held call looks again every 5 s, so it is late, never deaf. A call
  that was already held when the stream went down is woken once and goes on the same way.
- When the API instance shuts down (a deploy), every held call answers at once with what it has,
  and a call that still reaches the instance is not held. Nothing is claimed for an answer that is
  not sent, so the plugin's next call, to the instance that takes over, gets what was queued.
- At most 2 open calls of each kind per server; one more gets 429.
- `wait` in the answer tells the plugin that this API holds calls. An API that does not know the
  parameter answers at once and without it.
