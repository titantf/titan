/**
 * Test database helpers shared by every package's DB-backed suites.
 *
 * - Names: `hype_test_<scope>_p<pid>` — unique per process, so two checkouts
 *   on one mongod, `bun test --parallel` workers (one process each) and
 *   concurrent turbo tasks never drop each other's data. Under
 *   `bun test --isolate` every file of one run shares the pid, so a suite's
 *   database (and its indexes) is reused file after file.
 * - `resetTestDatabase()` gives a file a clean, fully indexed database:
 *   delete every document (keeps collections + indexes, ~0.1 s) and ensure
 *   every registered model's indexes (≈0.2 s when they exist, a few seconds
 *   the first time) — awaited, so no write races a background index build.
 * - `sweepTestDatabases()` drops `_p<pid>` databases whose process has exited
 *   on this host (the last file of a run cannot know it is the last one).
 */
import { hostname } from "node:os";
import mongoose from "mongoose";

const TEST_DB_PREFIX = /^hype_test/;
const SCOPE_RE = /^[a-z0-9_]+$/;
/** `hype_test_<scope>_p<pid>` — the only shape `sweepTestDatabases` touches. */
const OWNED_DB_RE = /^hype_test_[a-z0-9_]+_p(\d+)$/;
/** Records which host/process owns a database; kept by `clearTestDatabase`. */
export const TEST_DB_OWNER_COLLECTION = "__hype_test_owner";
const DEFAULT_TEST_MONGO = "mongodb://127.0.0.1:27017/?replicaSet=rs0";

/** `hype_test_<scope>_p<pid>`. */
export function testDatabaseName(scope: string, pid = process.pid): string {
	if (!SCOPE_RE.test(scope)) {
		throw new Error(`test database scope must match ${SCOPE_RE}: ${scope}`);
	}
	return `hype_test_${scope}_p${pid}`;
}

/**
 * Connection string of this process's `hype_test_<scope>_p<pid>` database on
 * the local replica set (or on `TEST_MONGO_URL`'s host). `override` (a
 * suite's `<SUITE>_TEST_DATABASE_URL`) wins and must name a `hype_test*`
 * database.
 */
export function testDatabaseUrl(scope: string, override?: string): string {
	if (override) {
		assertTestDatabaseName(new URL(override).pathname.slice(1));
		return override;
	}
	const url = new URL(process.env.TEST_MONGO_URL || DEFAULT_TEST_MONGO);
	url.pathname = `/${testDatabaseName(scope)}`;
	return url.toString();
}

let objectIdSeq = 0;

/**
 * Hex of a new ObjectId whose time is `at`, distinct on every call: the
 * legacy import wrote many rows within one second, each with its own id,
 * while `ObjectId.createFromTime` gives the same id for the same second (a
 * second row would collide on `_id`). Hex, so a suite wraps it in the
 * ObjectId class of the driver it writes with.
 */
export function objectIdHexAt(at: Date): string {
	objectIdSeq += 1;
	const seconds = Math.floor(at.getTime() / 1000)
		.toString(16)
		.padStart(8, "0");
	return seconds + objectIdSeq.toString(16).padStart(16, "0");
}

export function assertTestDatabaseName(name: string | undefined): void {
	if (!(name && TEST_DB_PREFIX.test(name))) {
		throw new Error(
			`Refusing to reset database "${name}" in tests: test databases must be named hype_test_*`
		);
	}
}

function connectionDb(connection: mongoose.Connection) {
	const { db } = connection;
	if (!db) {
		throw new Error("resetTestDatabase: the connection is not open");
	}
	assertTestDatabaseName(db.databaseName);
	return db;
}

/** Delete every document but keep collections and indexes. */
export async function clearTestDatabase(
	connection: mongoose.Connection = mongoose.connection
): Promise<void> {
	const db = connectionDb(connection);
	const collections = await db
		.listCollections({ type: "collection" }, { nameOnly: true })
		.toArray();
	await Promise.all(
		collections
			// system.profile (suites that profile their queries) is not writable.
			.filter(
				(c) =>
					!c.name.startsWith("system.") && c.name !== TEST_DB_OWNER_COLLECTION
			)
			.map((c) => db.collection(c.name).deleteMany({}))
	);
}

/** Anything with mongoose's `Model.createIndexes()`. */
export interface IndexedModel {
	createIndexes: () => Promise<unknown>;
}

async function ensureIndexes(models: readonly IndexedModel[]) {
	await Promise.all(models.map((m) => m.createIndexes()));
}

/**
 * A clean database with every index of `models` (default: every registered
 * model) built and awaited. An index whose definition changed since the
 * database was last used makes `createIndexes` fail: the database is then
 * dropped and rebuilt.
 */
export async function resetTestDatabase(
	connection: mongoose.Connection = mongoose.connection,
	models: readonly IndexedModel[] = Object.values(connection.models)
): Promise<void> {
	const db = connectionDb(connection);
	await clearTestDatabase(connection);
	try {
		await ensureIndexes(models);
	} catch {
		await db.dropDatabase();
		await ensureIndexes(models);
	}
	await db
		.collection<{ _id: string }>(TEST_DB_OWNER_COLLECTION)
		.updateOne(
			{ _id: "owner" },
			{ $set: { host: hostname(), pid: process.pid, at: new Date() } },
			{ upsert: true }
		);
}

function processAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// EPERM: alive but owned by someone else.
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * Drop `hype_test_<scope>_p<pid>` databases left by processes of THIS host
 * that have exited (owner marker written by `resetTestDatabase`). Databases
 * of live processes, of other hosts, without an owner marker or with any
 * other name are never touched. Returns the dropped names.
 */
export async function sweepTestDatabases(
	client: mongoose.mongo.MongoClient = mongoose.connection.getClient(),
	/**
	 * With `pid`, only that (exited) process's databases, for a test runner
	 * cleaning up after its own child. With `host`, the owner host to match
	 * (default this host): tests pass their own, so a parallel sweep of this
	 * host never takes their fixtures.
	 */
	options: { pid?: number; host?: string } = {}
): Promise<string[]> {
	const { databases } = await client
		.db("admin")
		.admin()
		.listDatabases({ nameOnly: true });
	const host = options.host ?? hostname();
	const dropped: string[] = [];
	for (const { name } of databases) {
		const pid = Number(OWNED_DB_RE.exec(name)?.[1] ?? Number.NaN);
		if (
			!Number.isSafeInteger(pid) ||
			(options.pid !== undefined && pid !== options.pid) ||
			pid === process.pid ||
			processAlive(pid)
		) {
			continue;
		}
		const db = client.db(name);
		// biome-ignore lint/performance/noAwaitInLoops: a handful of databases, sequential on purpose
		const owner = await db
			.collection<{ _id: string; host?: string; pid?: number }>(
				TEST_DB_OWNER_COLLECTION
			)
			.findOne({ _id: "owner" });
		if (owner?.host === host && owner.pid === pid) {
			await db.dropDatabase();
			dropped.push(name);
		}
	}
	return dropped;
}
