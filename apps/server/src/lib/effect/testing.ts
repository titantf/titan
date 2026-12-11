/**
 * Test helpers for services written in Effect.
 *
 *   const result = await runTest(buyListingEffect(actor, id));
 *   const exit = await runTestExit(effect, testLayer({ now: new Date("2026-01-01") }));
 *
 * `testLayer` provides the live database layer (the suite's own MongoDB, as
 * every server test uses: `bun src/scripts/test-run.ts bun test ...`), the
 * evlog-backed `RequestLog`, `ENV`, and optionally a fixed clock; pass
 * `database` / `log` to replace them (for example a `RequestLog` that records
 * events, `recordingLog()`).
 */
import { Clock, Duration, Effect, Exit, Layer } from "effect";

import { ENV } from "../../env.server";
import { AsyncScope, captureAsyncScope } from "./context";
import { thrownBy } from "./runtime";
import type {
	AppServices,
	DatabaseShape,
	RequestLogShape,
	ServerEnvShape,
} from "./services";
import {
	Database,
	databaseLayer,
	RequestLog,
	requestLogLayer,
	ServerEnv,
} from "./services";

/** A clock that always reads `at` (sleep still waits in real time). */
export const fixedClock = (at: Date): Clock.Clock => {
	const millis = at.getTime();
	const nanos = BigInt(millis) * 1_000_000n;
	return {
		currentTimeMillis: Effect.sync(() => millis),
		currentTimeMillisUnsafe: () => millis,
		currentTimeNanos: Effect.sync(() => nanos),
		currentTimeNanosUnsafe: () => nanos,
		monotonicTimeNanos: Effect.sync(() => process.hrtime.bigint()),
		monotonicTimeNanosUnsafe: () => process.hrtime.bigint(),
		sleep: (duration) =>
			Effect.promise(
				() =>
					new Promise<void>((resolve) => {
						setTimeout(resolve, Duration.toMillis(duration));
					})
			),
	};
};

export interface TestLayerOptions {
	database?: DatabaseShape;
	env?: Partial<ServerEnvShape>;
	log?: RequestLogShape;
	/** Freeze `now` (Effect's Clock) at this instant. */
	now?: Date;
}

export const testLayer = (
	options: TestLayerOptions = {}
): Layer.Layer<AppServices> => {
	const services = Layer.mergeAll(
		Layer.succeed(ServerEnv)({ ...ENV, ...options.env }),
		options.log ? Layer.succeed(RequestLog)(options.log) : requestLogLayer,
		options.database ? Layer.succeed(Database)(options.database) : databaseLayer
	);
	return options.now
		? Layer.merge(services, Layer.succeed(Clock.Clock)(fixedClock(options.now)))
		: services;
};

/** A `RequestLog` that keeps every event in `events`. */
export const recordingLog = () => {
	const events: {
		error?: unknown;
		fields: Record<string, unknown> & { action: string };
		level: string;
	}[] = [];
	const log: RequestLogShape = {
		event: (level, fields, error) =>
			Effect.sync(() => {
				events.push({ error, fields, level });
			}),
	};
	return { events, log };
};

const inTestScope = <A, E>(
	effect: Effect.Effect<A, E, AppServices>,
	layer: Layer.Layer<AppServices>
) =>
	effect.pipe(
		Effect.provide(layer),
		Effect.provideService(AsyncScope, captureAsyncScope())
	);

/** Run to a promise; a failure rejects with the original error (like `runPromise`). */
export const runTest = <A, E>(
	effect: Effect.Effect<A, E, AppServices>,
	layer: Layer.Layer<AppServices> = testLayer()
): Promise<A> =>
	Effect.runPromiseExit(inTestScope(effect, layer)).then((exit) => {
		if (Exit.isSuccess(exit)) {
			return exit.value;
		}
		throw thrownBy(exit.cause);
	});

/** Run to its `Exit` (assert on typed failures). */
export const runTestExit = <A, E>(
	effect: Effect.Effect<A, E, AppServices>,
	layer: Layer.Layer<AppServices> = testLayer()
): Promise<Exit.Exit<A, E>> =>
	Effect.runPromiseExit(inTestScope(effect, layer));
