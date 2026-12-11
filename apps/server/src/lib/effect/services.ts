// biome-ignore-all lint/style/noExcessiveClassesPerFile: the server's Effect service tags (Context.Service classes) live in one module
/**
 * The services service code depends on, as Effect services. They wrap the
 * existing modules (nothing is reimplemented): `ENV`, evlog through
 * `logEvent`, `withTransaction` / `ambientSession` from `@hype/db/lib/tx`.
 * The clock is Effect's own `Clock` (read it with `now`); tests replace it
 * with `fixedClock` from ./testing.
 */
import type { TxOptions } from "@hype/db/lib/tx";
import { ambientSession, withTransaction } from "@hype/db/lib/tx";
import { Clock, Context, Effect, Layer } from "effect";
import type { ClientSession } from "mongoose";

import type { ENV } from "../../env.server";
import type { LogLevel } from "../request-log";
import { logEvent } from "../request-log";
import { AsyncScope, WriteGuard } from "./context";
import { callback } from "./promise";

/* ---------------------------------- env ----------------------------------- */

export type ServerEnvShape = typeof ENV;

/** Typed server environment (`ENV` from `env.server.ts`). */
export class ServerEnv extends Context.Service<ServerEnv, ServerEnvShape>()(
	"hype/ServerEnv"
) {}

export const serverEnvLayer = (env: ServerEnvShape) =>
	Layer.succeed(ServerEnv)(env);

/* --------------------------------- clock ---------------------------------- */

/** The current time as a `Date`, from Effect's `Clock`. */
export const now: Effect.Effect<Date> = Effect.map(
	Clock.currentTimeMillis,
	(ms) => new Date(ms)
);

/* --------------------------------- logging -------------------------------- */

export interface RequestLogShape {
	/**
	 * `logEvent` (lib/request-log.ts): joins the request's wide event inside a
	 * request, a standalone event outside one.
	 */
	readonly event: (
		level: LogLevel,
		fields: Record<string, unknown> & { action: string },
		error?: unknown
	) => Effect.Effect<void>;
}

export class RequestLog extends Context.Service<RequestLog, RequestLogShape>()(
	"hype/RequestLog"
) {}

export const requestLogLayer = Layer.succeed(RequestLog)({
	event: (level, fields, error) =>
		Effect.flatMap(AsyncScope, (inScope) =>
			Effect.sync(() => inScope(() => logEvent(level, fields, error)))
		),
});

/** Shorthand for `RequestLog.event`. */
export const logEffect = (
	level: LogLevel,
	fields: Record<string, unknown> & { action: string },
	error?: unknown
): Effect.Effect<void, never, RequestLog> =>
	Effect.flatMap(RequestLog, (log) => log.event(level, fields, error));

/* -------------------------------- database -------------------------------- */

export interface DatabaseShape {
	/** `ambientSession()`: the ambient Mongoose transaction's session, if any. */
	readonly ambientSession: Effect.Effect<ClientSession | null>;
	/**
	 * `withTransaction(fn, options)` with an Effect body. Retries, the commit
	 * budget, nesting, the ambient transaction and the idempotency commit hook
	 * are `withTransaction`'s own. The whole call is uninterruptible: an
	 * interrupt (client disconnect, shutdown) waits until the transaction has
	 * committed or aborted, so it never cuts a transaction in half. The body
	 * may run more than once (TransientTransactionError retries): keep side
	 * effects outside the database out of it.
	 */
	readonly transaction: <A, E, R>(
		body: (session: ClientSession) => Effect.Effect<A, E, R>,
		options?: TxOptions
	) => Effect.Effect<A, E, R>;
}

export class Database extends Context.Service<Database, DatabaseShape>()(
	"hype/Database"
) {}

const markWriteStarted = Effect.flatMap(WriteGuard, (guard) =>
	Effect.sync(() => {
		if (guard) {
			guard.started = true;
		}
	})
);

export const databaseLayer = Layer.succeed(Database)({
	ambientSession: Effect.flatMap(AsyncScope, (inScope) =>
		Effect.sync(() => inScope(ambientSession))
	),
	transaction: <A, E, R>(
		body: (session: ClientSession) => Effect.Effect<A, E, R>,
		options?: TxOptions
	) =>
		Effect.uninterruptible(
			Effect.andThen(
				markWriteStarted,
				callback<A, E, R>((run) =>
					withTransaction((session) => run(body(session)), options)
				)
			)
		),
});

/** Shorthand for `Database.transaction`. */
export const transaction = <A, E, R>(
	body: (session: ClientSession) => Effect.Effect<A, E, R>,
	options?: TxOptions
): Effect.Effect<A, E, R | Database> =>
	Effect.flatMap(Database, (db) => db.transaction(body, options));

/* --------------------------------- layers --------------------------------- */

/** Every service the application runtime provides. */
export type AppServices = Database | RequestLog | ServerEnv;
