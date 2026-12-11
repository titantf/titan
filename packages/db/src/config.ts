export interface DatabaseConfig {
	DATABASE_URL: string;
	/** `production` / `test` disable mongoose autoIndex + autoCreate (see ConnectOptions). */
	NODE_ENV?: string | undefined;
}

export interface ConnectOptions {
	/** Shown in `db.currentOp()` / server logs. Default "hype". */
	appName?: string;
	/**
	 * Override autoCreate (default: mongoose's, off under `NODE_ENV=test`). Off,
	 * collections are created by the first write or index build instead of a
	 * `createCollection` per model at connect.
	 */
	autoCreate?: boolean;
	/**
	 * Override autoIndex (default: on in development only). Production runs
	 * `db:sync-indexes`; tests (`NODE_ENV=test`) build the indexes they need
	 * and await them (`@hype/db/testing` `resetTestDatabase`) instead of racing
	 * a background build.
	 */
	autoIndex?: boolean;
	maxPoolSize?: number;
	/** Skip the replica-set assertion (only for tools that never write transactionally). */
	requireReplicaSet?: boolean;
	serverSelectionTimeoutMS?: number;
}
