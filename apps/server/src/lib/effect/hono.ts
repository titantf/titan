/**
 * The Hono adapter: route handlers run a service Effect with
 *
 *   async (c) => c.json(await runEffect(c, buyListing(actorOf(c), id)))
 *
 * The handler keeps building the response with `c.json(...)`, so status
 * codes, headers, Hono's inferred response types (`contract-conformance.ts`)
 * and the OpenAPI metadata stay exactly as they were.
 *
 * - Runs on the application runtime with the request's async context
 *   (`AsyncScope`: idempotency commit hook, evlog request logger) and
 *   `CurrentRequest` (user, profile, request id, abort signal).
 * - Failures are thrown as the original value (`thrownBy`): a typed
 *   `DomainError` failure or the original defect reaches the global `onError`,
 *   which renders and logs it exactly as before.
 * - Client disconnect (`c.req.raw.signal`): the Effect is interrupted only
 *   until the request opens its first transaction. From then on the request
 *   runs to completion, as every request did before Effect: a transaction is
 *   never cut in half (`Database.transaction` is uninterruptible), and a
 *   request that committed always finishes, so its idempotency record stores
 *   the response and a retry with the same key replays it. An interrupted
 *   request (nothing written) ends with `408 CLIENT_CLOSED_REQUEST`, which
 *   nobody receives; it is logged at `warn` and releases the idempotency key.
 */
import { Effect, Exit } from "effect";
import type { Context } from "hono";

import { HttpError } from "../errors";
import type { AppEnv } from "../http";
import type { WriteGuardState } from "./context";
import {
	AsyncScope,
	CurrentRequest,
	captureAsyncScope,
	WriteGuard,
} from "./context";
import { appRuntime, thrownBy } from "./runtime";
import type { AppServices } from "./services";

export const CLIENT_CLOSED_REQUEST = "CLIENT_CLOSED_REQUEST";

const requestIdOf = (c: Context<AppEnv>): string | null => {
	const id = c.get("log")?.getContext().requestId;
	return typeof id === "string" ? id : null;
};

export async function runEffect<A, E>(
	c: Context<AppEnv>,
	effect: Effect.Effect<A, E, AppServices | CurrentRequest>
): Promise<A> {
	const { signal } = c.req.raw;
	const guard: WriteGuardState = { started: false };
	const interrupt = new AbortController();
	const onAbort = () => {
		if (!guard.started) {
			interrupt.abort();
		}
	};
	const program = effect.pipe(
		// The viewer is read only when the Effect asks for it, so a handler that
		// ignores it stays viewer-independent (lib/session-free-reads.test.ts).
		Effect.provideService(CurrentRequest, {
			get profile() {
				return c.get("profile") ?? null;
			},
			requestId: requestIdOf(c),
			signal,
			get user() {
				return c.get("user") ?? null;
			},
		}),
		Effect.provideService(WriteGuard, guard),
		Effect.provideService(AsyncScope, captureAsyncScope())
	);
	signal.addEventListener("abort", onAbort, { once: true });
	try {
		if (signal.aborted) {
			onAbort();
		}
		const exit = await appRuntime().runPromiseExit(program, {
			signal: interrupt.signal,
		});
		if (Exit.isSuccess(exit)) {
			return exit.value;
		}
		if (interrupt.signal.aborted && Exit.hasInterrupts(exit)) {
			throw new HttpError(
				408,
				CLIENT_CLOSED_REQUEST,
				"The client closed the request before it finished."
			);
		}
		throw thrownBy(exit.cause);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}
