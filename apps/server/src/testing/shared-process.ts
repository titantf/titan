// Many test files in one process with the modules loaded once (test-shared.ts, #966).
// `--isolate` loads the whole app again for each file, which is most of the time of
// a server shard. This keeps the files apart where they meet: at each test file's
// load the database is emptied, request limits start at zero, and environment, spies
// and clock are put back. The app sees the settings a file makes (live-env.ts), but
// for those it keeps from its load (shared-settings.ts). What stays shared is state inside modules. A file that trips over it fails here and
// runs again on its own, so a red result always comes from an isolated run.
import { jest, mock } from "bun:test";
import { mongoose } from "@hype/db";
import {
	assertTestDatabaseName,
	clearTestDatabase,
	resetTestDatabase,
} from "@hype/db/testing";
import { file, plugin } from "bun";

import { liveEnv } from "./live-env";
import { FIRST_SETTINGS, sharedSettings } from "./shared-settings";

const TEST_FILE = /\.test\.tsx?$/;
const SERVER_ENV = /[\\/]src[\\/]env\.server\.ts$/;

/** The environment as `before` had it, whatever a test file changed. */
export function restoreEnv(
	before: Readonly<Record<string, string | undefined>>,
	env: Record<string, string | undefined> = process.env
): void {
	for (const key of Object.keys(env)) {
		if (!(key in before)) {
			delete env[key];
		}
	}
	for (const [key, value] of Object.entries(before)) {
		if (env[key] !== value) {
			env[key] = value;
		}
	}
}

/**
 * The app keeps the client it got at its first import, so the connection stays
 * open after a file's `disconnect()`. A file that asks for a database of its own
 * (`testDatabaseUrl("scope")`) gets this one, just emptied, with all indexes; when
 * it drops the database at its end, only the documents go, or the next file would
 * build every index again.
 */
export function keepConnection(sharedUrl: string): void {
	const { connection } = mongoose;
	const connect = mongoose.connect.bind(mongoose);
	mongoose.connect = async (uri, options) => {
		assertTestDatabaseName(new URL(uri).pathname.slice(1));
		return connection.readyState === 1
			? mongoose
			: await connect(sharedUrl, { ...options, autoIndex: false });
	};
	mongoose.disconnect = async () => {
		await Promise.all(
			mongoose.connections.filter((c) => c !== connection).map((c) => c.close())
		);
	};
	connection.close = () => Promise.resolve();
	connection.dropDatabase = () => clearTestDatabase(connection);
}

/** Loads env.server.ts with an ENV that follows process.env, but for `kept`. */
async function followEnv(kept: readonly string[]): Promise<void> {
	plugin({
		name: "live-env",
		setup(build) {
			build.onLoad({ filter: SERVER_ENV }, async () => {
				await import("varlock/auto-load");
				const { ENV } = await import("../env");
				return {
					exports: { ENV: liveEnv(ENV, new Set(kept)) },
					loader: "object",
				};
			});
		},
	});
	await import("../env.server");
}

/** Calls `clean` before each test file loads. */
export function beforeEachTestFile(clean: () => Promise<void>): void {
	plugin({
		name: "one-process",
		setup(build) {
			build.onLoad({ filter: TEST_FILE }, async ({ path }) => {
				await clean();
				return {
					contents: await file(path).text(),
					loader: path.endsWith("x") ? "tsx" : "ts",
				};
			});
		},
	});
}

/** For the preload (test-setup.ts): `settings` sets the switches every suite starts with. */
export async function shareProcess(
	sharedUrl: string,
	settings: () => void
): Promise<void> {
	keepConnection(sharedUrl);
	const kept = await sharedSettings();
	Object.assign(process.env, FIRST_SETTINGS, kept);
	await followEnv(Object.keys(kept));
	const { forgetBanLockouts } = await import("../lib/ban-gate");
	const { resetDrain } = await import("../lib/drain");
	const { memoryRateLimits } = await import("../lib/rate-limit");
	const { invalidateStoreCatalog } = await import(
		"../services/inventory/catalog-cache"
	);
	const { resetItemCounterCache } = await import(
		"../services/inventory/item-counter"
	);
	const { clearCache } = await import("../services/stats/cache");
	const env = { ...process.env };
	beforeEachTestFile(async () => {
		mock.restore();
		jest.useRealTimers();
		restoreEnv(env);
		settings();
		memoryRateLimits.clear();
		// A file that shut a server down leaves every held request answered at once.
		resetDrain();
		// The database is empty again, so its item numbers start again too.
		resetItemCounterCache();
		if (mongoose.connection.readyState === 1) {
			await resetTestDatabase();
		}
		// Copies of what the last file had in the database.
		invalidateStoreCatalog();
		clearCache();
		// Suites number their players alike: a ban would lock out the next file's.
		forgetBanLockouts();
	});
}
