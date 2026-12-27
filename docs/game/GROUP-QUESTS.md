# Group contracts

Daily contracts that everyone on a server, a team or a party fills together
([#196](https://github.com/titantf/titan/issues/196)). Code:
`apps/server/src/services/game/quests-law/group-*.ts`, `titan-quests/group.sp` and
`titan-quests/group_menu.sp`, models in `packages/db/src/models/game-group-quests.ts`.

## Definition

A group contract is a `Quest` with `scope` `server`, `team` or `party`. No scope means `player`:
the daily contracts that drop to one player. A group contract never drops. It cannot be for
Titan+ members only, and its rule cannot have a streak or a timer, because those belong to one
player. At most 12 are open at once.

## Shared counter

One counter is a `GameGroupQuestRun` with a unique key:

| Scope | Key | Ends |
|---|---|---|
| server | `server:<questId>:<serverId>:<day>` | 00:00 UTC |
| team | `team:<questId>:<serverId>:<red\|blue>:<day>` | 00:00 UTC |
| party | `party:<questId>:<partyId>:<day>` | 00:00 UTC |

`day` is the UTC day of the event. The server comes from the signed-in game server and the party
from the player's `Party` (as in the server queue), never from the plugin. A run keeps the
goal, minimum part and reward it started with.

## Counting

The plugin sends `groupquest:<questId>`, for a team contract `groupquest:<questId>:<red|blue>`.

1. The event's transaction inserts a `GameGroupQuestDelta` and adds to the player's
   `GameGroupQuestPart`. It does not write the run: all players of a server would wait for it.
2. After the commit a fold adds the waiting rows to the run and deletes them, in one
   transaction. The fold that reaches the goal marks the run complete, once.
3. Every member with at least the minimum part is paid in a transaction of their own: it claims
   the part, then inserts the `GameGroupQuestPayout`, unique per quest, UTC day of the run and player.

The job `game-group-quests` (every 10 minutes) does what an interrupted fold or payout left.

## Who is paid

- The minimum part is 2 % of the goal for a server, 3 % for a team and 10 % for a party.
- Points stay with the run they were made for: after leaving, a team change, a map change or a
  server restart. The member is still paid when it is full.
- Points that were on their way when the run was full count to the own part for 60 seconds. A part
  under the minimum is closed after 120 seconds.
- Banned and deleted accounts are not paid. A run that is not full when it ends pays nothing.
