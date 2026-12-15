// biome-ignore lint/style/noExportedImports: mongoose is CJS (no named ESM exports) so re-export the default
import mongoose from "mongoose";

import type { ConnectOptions, DatabaseConfig } from "./config";
import { resolveAppName } from "./lib/mongo-url";

export type { ConnectOptions, DatabaseConfig } from "./config";

// Every Mongoose call made inside `mongoose.connection.transaction(fn)` joins
// that transaction (game events compose existing services exactly-once, see
// docs/game/ARCHITECTURE.md §5.3.1 and `ambientSession()` in ./lib/tx).
// Code that does not use `connection.transaction()` is unaffected.
mongoose.set("transactionAsyncLocalStorage", true);

export * from "./models";

let connecting: Promise<void> | null = null;

async function assertReplicaSet() {
	const hello = (await mongoose.connection
		.getClient()
		.db("admin")
		.command({ hello: 1 })) as { setName?: string; msg?: string };
	// `isdbgrid` = mongos (sharded clusters support transactions too).
	if (!hello.setName && hello.msg !== "isdbgrid") {
		throw new Error(
			"DATABASE_URL must point at a MongoDB replica set (economy writes use transactions). Add ?replicaSet=… or run mongod with --replSet."
		);
	}
}

/**
 * Connect mongoose once (memoised, safe under concurrent callers) and return
 * the native `Db` handle for Better Auth's mongodb adapter. Both share one
 * connection pool.
 * - autoIndex only in development: deploys run `db:sync-indexes`; tests
 *   (`NODE_ENV=test`, also no autoCreate) build and await theirs
 *   (`@hype/db/testing`) so no write races a background build and nothing
 *   recreates a dropped test database afterwards.
 * - Fails fast (10s) when the server is unreachable and when the URL is not
 *   a replica set.
 */
export async function createDb(
	env: DatabaseConfig,
	options: ConnectOptions = {}
) {
	if (mongoose.connection.readyState !== 1) {
		if (mongoose.connection.readyState === 0) {
			// Disconnected (never connected, or after mongoose.disconnect()): the
			// last connect promise is spent, so connect again.
			connecting = null;
		}
		const testing = env.NODE_ENV === "test";
		const autoIndex =
			options.autoIndex ?? (env.NODE_ENV !== "production" && !testing);
		// Production keeps mongoose's default (create every collection at boot).
		const autoCreate = options.autoCreate ?? (testing ? false : undefined);
		connecting ??= (async () => {
			await mongoose.connect(env.DATABASE_URL, {
				// An appName in DATABASE_URL is kept (client options override the URI).
				appName: resolveAppName(env.DATABASE_URL, options.appName),
				...(autoCreate === undefined ? {} : { autoCreate }),
				autoIndex,
				maxPoolSize: options.maxPoolSize ?? 50,
				serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 10_000,
			});
			if (options.requireReplicaSet !== false) {
				await assertReplicaSet();
			}
		})().catch((error: unknown) => {
			connecting = null;
			throw error;
		});
		await connecting;
	}
	return mongoose.connection.getClient().db();
}

export type Database = Awaited<ReturnType<typeof createDb>>;

// Re-export the default mongoose instance (CJS, no named ESM export).
export { mongoose };
