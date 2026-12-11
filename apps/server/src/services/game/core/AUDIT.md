# Event transaction audit (ARCHITECTURE.md §5.3.1)

Every game event runs its effect in `runEventTransaction` (`./tx.ts`):
`mongoose.connection.transaction()` with `transactionAsyncLocalStorage` (set by
`@hype/db`). Every **Mongoose model call** inside the handler joins the
transaction, with or without `{ session }`, and `withTransaction` / `wallet.*`
run inline in it (`ambientSession()` in `packages/db/src/lib/tx.ts`). A write
outside the transaction would survive an abort and run again on retry, so
anything below must be handled explicitly before a domain composes it.

The fault-injection test (`exactly-once.test.ts`, "a handler failing after
composed writes…") proves the ambient path for `wallet.credit` (no session),
`grantItems` (explicit session) and a plain `Model.create` (no session).

## Not covered by the ambient session

| Path | Why | Rule |
|---|---|---|
| `Model.collection.*`, `mongoose.connection.db.*` (raw driver) | bypasses Mongoose | never inside a handler; pass `{ session: ctx.session }` explicitly if unavoidable |
| a Mongoose call given **`{ session: undefined }`** explicitly | Mongoose only fills the ambient session when the option is *absent* | call such services with `ctx.session` (e.g. `grantItems(owner, itemId, qty, ctx.session)`; its 4th parameter otherwise becomes `{ session: undefined }`) |
| Better Auth internal adapter (`auth.$context.internalAdapter`) | own driver calls | `ensureGamePlayer` runs it as a **pre-step** before the transaction; idempotent through the unique email/steamId (E11000 → re-find) |
| code that catches E11000 and then reads (commerce `purchaseOnce`) | inside a transaction an E11000 already aborted it | game handlers never call such paths; `store.purchase` calls commerce `executePurchase` directly with `session: ctx.session` (the `GameEvent` id is the idempotency key, requestId `game:<eventId>`) |
| `postMessage` (chat) | hard-codes `web: true` | `chat.message` uses `services/game/players-chat/chat.ts` |
| `getOrCreateSecret` | compare-and-set, idempotent on retry | benign; listed for completeness |
| HTTP, Discord, notifications to external systems | not transactional | only through `ctx.afterCommit(fn)` |

## Services known to compose

| Service | Notes |
|---|---|
| `@hype/db/lib/wallet` (`credit`, `debit`, `transfer`, `applyDeltas`) | inline in the event transaction; use the reward kernel for grants (`ctx.rewards.grant`) so ledger refs, hot values and budgets are recorded |
| `services/inventory/items.ts#grantItems` | pass `ctx.session` (see above) |
| `sellItem`, `openChest`, `applyItem`, `deleteItem`, `equipItem` | own `withTransaction` → inline in the ambient session |
| commerce `executePurchase` (`store.purchase`) | `spec.session = ctx.session`; records `paidPrice`, `sold`, `ShopPurchase`; `onDone` returns the granted inventory ids |
| inventory `consumeAndRelease` (`store.use`, `items.sell`) and `pruneLoadout` (`store.consume`) | pass `ctx.session`; unequips the last copy everywhere |
| inventory `randomizeSlot` | pass `ctx.session` (its slot upsert would otherwise get `{ session: undefined }`) |

Domains add a row here (foundation PR) before composing any other service with
writes outside Mongoose models.
