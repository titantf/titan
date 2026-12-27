// ENV (env.server.ts) in a process that runs many test files (shared-process.ts).
// varlock reads the environment once, at the app's first load, so the settings a
// later test file makes in process.env would never reach the app, and that file
// would fail and run a second time on its own (#991).
type Settings = Readonly<Record<string, unknown>>;
type Strings = Readonly<Record<string, string | undefined>>;

/** A changed setting as varlock gives it: in the type its default has. */
function typed(value: string, loaded: unknown): unknown {
	if (value === "") {
		return;
	}
	if (typeof loaded === "boolean") {
		return value === "true";
	}
	return typeof loaded === "number" ? Number(value) : value;
}

/**
 * `loaded`, but a setting that `env` has another value for than now (at the
 * app's load) answers with that value. A setting the app keeps from its load
 * (`testing/shared-settings.ts`) stays as it was.
 */
export function liveEnv<T extends object>(
	loaded: T,
	kept: ReadonlySet<string>,
	env: Strings = process.env
): T {
	const atLoad = { ...env };
	return new Proxy(loaded, {
		get(target, key) {
			const own = (target as Settings)[key as string];
			if (typeof key !== "string" || kept.has(key)) {
				return own;
			}
			const value = env[key];
			return value === undefined || value === atLoad[key]
				? own
				: typed(value, own);
		},
	});
}
