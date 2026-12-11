/**
 * Fiber-local facts every Effect run carries (docs/CONVENTIONS.md "Effect
 * (service layer)"):
 *
 * - `AsyncScope`: the async context (AsyncLocalStorage stores) of the code
 *   that started the run. The idempotency commit hook (`runWithCommitHook`),
 *   Mongoose's ambient transaction (`ambientSession()`) and evlog's request
 *   logger (`useLogger`) are AsyncLocalStorage stores read implicitly by
 *   promise code. Every call from an Effect into promise code runs inside
 *   this snapshot (`fromPromise`), so it sees the stores of the request that
 *   owns the fiber whatever the fiber scheduler does.
 * - `WriteGuard`: set by the Hono adapter. The first transaction of a request
 *   marks it `started`; from then on a client disconnect no longer interrupts
 *   the request (see `lib/effect/hono.ts`).
 * - `CurrentRequest`: the request facts a handler's Effect may read.
 */
import { AsyncLocalStorage } from "node:async_hooks";

import type { AuthUser } from "@hype/auth";
import { Context } from "effect";

import type { ProfileDoc } from "../http";

/** Runs `fn` inside a captured async context. */
export type AsyncScopeRunner = <T>(fn: () => T) => T;

const directly: AsyncScopeRunner = (fn) => fn();

export const AsyncScope = Context.Reference<AsyncScopeRunner>(
	"hype/effect/AsyncScope",
	{ defaultValue: () => directly }
);

/** Snapshot of the caller's AsyncLocalStorage stores. */
export const captureAsyncScope = (): AsyncScopeRunner => {
	const snapshot = AsyncLocalStorage.snapshot();
	return (fn) => snapshot(fn);
};

/** Mutable per-request flag: a transaction has started, stop honouring client aborts. */
export interface WriteGuardState {
	started: boolean;
}

export const WriteGuard = Context.Reference<WriteGuardState | null>(
	"hype/effect/WriteGuard",
	{ defaultValue: () => null }
);

/** The request a handler's Effect runs for (provided by `runEffect`). */
export class CurrentRequest extends Context.Service<
	CurrentRequest,
	{
		readonly profile: ProfileDoc | null;
		readonly requestId: string | null;
		/** Aborts when the client disconnects. */
		readonly signal: AbortSignal;
		readonly user: AuthUser | null;
	}
>()("hype/effect/CurrentRequest") {}
