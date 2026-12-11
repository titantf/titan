/**
 * The application runtime: one `ManagedRuntime` built from `AppLayer`,
 * created when this module is evaluated (the layer itself is built on first
 * use, or eagerly by `startAppRuntime()` in `src/index.ts`) and disposed in
 * the shutdown path (`lib/shutdown.ts` → `disposeAppRuntime`).
 *
 * `bun --hot` re-evaluates this module: the previous runtime is kept on
 * `globalThis` and disposed when the new one replaces it, so reloads do not
 * leak runtimes (the same guard `src/index.ts` uses for the rev watcher).
 */
import { Cause, Effect, Exit, Layer, ManagedRuntime } from "effect";

import { ENV } from "../../env.server";
import { AsyncScope, captureAsyncScope } from "./context";
import type { AppServices } from "./services";
import { databaseLayer, requestLogLayer, serverEnvLayer } from "./services";

export const AppLayer: Layer.Layer<AppServices> = Layer.mergeAll(
	serverEnvLayer(ENV),
	requestLogLayer,
	databaseLayer
);

export type AppRuntime = ManagedRuntime.ManagedRuntime<AppServices, never>;

const registry = globalThis as { __hypeEffectRuntime?: AppRuntime | null };

const previous = registry.__hypeEffectRuntime;
registry.__hypeEffectRuntime = ManagedRuntime.make(AppLayer);
// Hot reload: the old runtime holds the old module's layer.
previous?.dispose().catch(() => undefined);

/** The application runtime (re-created after `disposeAppRuntime`). */
export function appRuntime(): AppRuntime {
	registry.__hypeEffectRuntime ??= ManagedRuntime.make(AppLayer);
	return registry.__hypeEffectRuntime;
}

/** Build the application layer now (start-up), so a broken layer fails the boot. */
export async function startAppRuntime(): Promise<void> {
	await appRuntime().context();
}

/** Shutdown: release the runtime's resources; running fibers are interrupted. */
export async function disposeAppRuntime(): Promise<void> {
	const runtime = registry.__hypeEffectRuntime;
	registry.__hypeEffectRuntime = null;
	await runtime?.dispose();
}

/**
 * The value an Effect failure is thrown as by promise callers and the Hono
 * adapter: the original typed failure (a `DomainError`), else the original
 * defect (any thrown error), so `onError` renders and logs it exactly as it
 * did before the service was converted.
 */
export const thrownBy = <E>(cause: Cause.Cause<E>): unknown =>
	Cause.squash(cause);

/**
 * Promise wrapper for callers outside Effect (other packages, jobs, tests):
 * runs `effect` on the application runtime in the caller's async context and
 * resolves with its value or rejects with what `thrownBy` gives.
 */
export async function runPromise<A, E>(
	effect: Effect.Effect<A, E, AppServices>
): Promise<A> {
	const exit = await appRuntime().runPromiseExit(
		Effect.provideService(effect, AsyncScope, captureAsyncScope())
	);
	if (Exit.isSuccess(exit)) {
		return exit.value;
	}
	throw thrownBy(exit.cause);
}
