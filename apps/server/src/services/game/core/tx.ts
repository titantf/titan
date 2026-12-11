// The event transaction (ARCHITECTURE.md §5.3.1). `mongoose.connection.
// transaction()` + `transactionAsyncLocalStorage` (enabled by `@hype/db`) make
// every Mongoose call inside `fn` join the transaction, with or without
// `{ session }`, and `withTransaction` / `wallet.*` run inline in it
// (`ambientSession()`), so existing services compose exactly-once.
// Transient errors (WriteConflict, …) re-run `fn` (driver `withTransaction`).
//
// Bounded: the driver alone retries for up to 120 s, far past titan-api's
// 10 s request timeout (the plugin then re-sends rows the server is still
// working on). With a `deadline` (performance.now() ms, from the batch time
// budget) no new attempt starts after it — the event answers `retry
// BATCH_TIME_BUDGET` — and the whole transaction, commit included, carries a
// CSOT `timeoutMS` of the remaining time plus a short grace.
import { mongoose } from "@hype/db";

import { GameRetry } from "./errors";
import type { ClientSession } from "./types";

/** Time a started event may run past the batch deadline (one more attempt / the commit). */
export const EVENT_TX_GRACE_MS = 2000;

export interface EventTxOptions {
	/** performance.now() after which no new attempt starts. */
	deadline?: number;
}

/** Thrown when an event transaction runs out of its batch budget. */
export function budgetExhausted(): GameRetry {
	return new GameRetry(
		"BATCH_TIME_BUDGET",
		0,
		"Not processed in this request; send it again"
	);
}

export interface EventTxResult<T> {
	/** Cluster time of the commit (BSON Timestamp), used for section revs. */
	operationTime: unknown;
	value: T;
}

export async function runEventTransaction<T>(
	fn: (session: ClientSession) => Promise<T>,
	options: EventTxOptions = {}
): Promise<EventTxResult<T>> {
	let used: ClientSession | null = null;
	let attempts = 0;
	const { deadline } = options;
	const timeoutMS =
		deadline === undefined
			? undefined
			: Math.max(
					1000,
					Math.ceil(deadline - performance.now()) + EVENT_TX_GRACE_MS
				);
	const value = (await mongoose.connection.transaction(
		(session) => {
			used = session;
			attempts += 1;
			// A retry (WriteConflict) never starts once the budget is spent.
			if (
				attempts > 1 &&
				deadline !== undefined &&
				performance.now() > deadline
			) {
				throw budgetExhausted();
			}
			return fn(session);
		},
		{
			readConcern: { level: "snapshot" },
			readPreference: "primary",
			...(timeoutMS === undefined ? {} : { timeoutMS }),
			writeConcern: { w: "majority" },
		}
	)) as T;
	const operationTime = (used as ClientSession | null)?.operationTime ?? null;
	return { operationTime, value };
}
