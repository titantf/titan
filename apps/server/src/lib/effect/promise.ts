/**
 * Calls between Effect code and promise code.
 *
 * - `fromPromise(f)`: call promise code (Mongoose, wallet, other packages).
 *   A rejection is a defect: it keeps the original error instance, so the
 *   global `onError` renders it exactly as before (MongoDB labels,
 *   `InsufficientFunds`, `CommitOutcomeUnknownError` ...).
 * - `tryFromPromise(f, isExpected)`: the same, but rejections that match
 *   `isExpected` become typed failures the caller can recover from.
 * - `callback(use)`: hand promise code a `run` function that runs Effects
 *   with the current fiber's services (a callback API such as
 *   `withTransaction(fn)` or `cached(key, ttl, fn)`). A typed failure of a
 *   child Effect crosses the promise code as an opaque marker error and comes
 *   back typed; a defect crosses as the original thrown value, so promise
 *   code that inspects errors (`withTransaction` retrying on
 *   `TransientTransactionError`) sees what it saw before.
 *
 * Every call runs inside the run's `AsyncScope` (see ./context).
 */
import { Cause, Effect, Exit } from "effect";

import { AsyncScope, captureAsyncScope } from "./context";

export const fromPromise = <A>(
	evaluate: () => PromiseLike<A>
): Effect.Effect<A> =>
	Effect.flatMap(AsyncScope, (inScope) =>
		Effect.promise(() => inScope(evaluate))
	);

export const tryFromPromise = <A, E>(
	evaluate: () => PromiseLike<A>,
	isExpected: (error: unknown) => error is E
): Effect.Effect<A, E> =>
	Effect.flatMap(AsyncScope, (inScope) =>
		Effect.tryPromise({
			catch: (error) => error,
			try: () => inScope(evaluate),
		})
	).pipe(
		Effect.catch((error) =>
			isExpected(error) ? Effect.fail(error) : Effect.die(error)
		)
	);

/**
 * Synchronous code that throws expected errors (`cursorFilter` throws
 * `400 INVALID_CURSOR`): matching throws become typed failures, any other
 * throw is a defect.
 */
export const trySync = <A, E>(
	evaluate: () => A,
	isExpected: (error: unknown) => error is E
): Effect.Effect<A, E> =>
	Effect.try({ catch: (error) => error, try: evaluate }).pipe(
		Effect.catch((error) =>
			isExpected(error) ? Effect.fail(error) : Effect.die(error)
		)
	);

/** Runs a child Effect from promise code; rejects as described above. */
export type RunChild<E, R> = <X, EX extends E>(
	effect: Effect.Effect<X, EX, R>
) => Promise<X>;

/** Thrown through promise code in place of a typed failure. */
class EffectFailureMarker extends Error {
	constructor() {
		super("Effect failure crossing promise code");
		this.name = "EffectFailureMarker";
	}
}

export const callback = <B, E = never, R = never>(
	use: (run: RunChild<E, R>) => PromiseLike<B>
): Effect.Effect<B, E, R> =>
	Effect.gen(function* () {
		const context = yield* Effect.context<R>();
		const inScope = yield* AsyncScope;
		const carried = new WeakMap<object, Cause.Cause<E>>();
		const runFork = Effect.runPromiseExitWith(context);
		const run: RunChild<E, R> = async (effect) => {
			// Each child sees the async context it was started in (inside the
			// promise code, e.g. a Mongoose ambient transaction).
			const exit = await runFork(
				Effect.provideService(effect, AsyncScope, captureAsyncScope())
			);
			if (Exit.isSuccess(exit)) {
				return exit.value;
			}
			if (!Cause.hasFails(exit.cause) && Cause.hasDies(exit.cause)) {
				throw Cause.squash(exit.cause);
			}
			const marker = new EffectFailureMarker();
			carried.set(marker, exit.cause);
			throw marker;
		};
		const exit = yield* Effect.promise(() =>
			new Promise<B>((resolve) => {
				resolve(inScope(() => use(run)));
			}).then(
				(value): Exit.Exit<B, E> => Exit.succeed(value),
				(thrown: unknown): Exit.Exit<B, E> => {
					const cause =
						typeof thrown === "object" && thrown !== null
							? carried.get(thrown)
							: undefined;
					return cause ? Exit.failCause(cause) : Exit.die(thrown);
				}
			)
		);
		return yield* exit;
	});
