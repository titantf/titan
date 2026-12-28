// Preloaded by `bun test` (bunfig.toml), once per test file under --isolate.
// - Default timeout 30 s: Bun ignores `[test] timeout` in bunfig.toml (the
//   default stays 5 s), and suites run replica-set transactions; the package
//   scripts also pass `--timeout 30000` (scripts/hygiene/test-timeouts.ts).
// - Every suite drops or resets only `hype_test*` databases, whatever a
//   *_TEST_DATABASE_URL override points at.
// - DATABASE_URL defaults to this process's shared `hype_test_server_p<pid>`
//   database (src/testing/db.ts); no background autoIndex / autoCreate.
// - Once per process: drop `hype_test_*_p<pid>` databases left by test runs
//   that have exited (the last file of a run cannot clean up after itself).
import { setDefaultTimeout } from "bun:test";
import { mongoose } from "@hype/db";
import { sweepTestDatabases } from "@hype/db/testing";

import { setAgeChecksForTests } from "./lib/age-checks";
import { setValueStakesForTests } from "./lib/value-stakes";
import { setChestEggsForTests } from "./services/inventory/chest-eggs";
import { setRandomWeaponsForTests } from "./services/inventory/random-weapons/settings";
import { setShinyRollForTests } from "./services/inventory/shiny";
import { SERVER_TEST_DB_URL } from "./testing/db";
import { shareProcess } from "./testing/shared-process";

setDefaultTimeout(30_000);
function startSettings() {
	// The 16+ and 18+ answers (lib/age-gate.ts) are off for suites that do not
	// test them, so their test users need no age answer; age-gate tests turn
	// them on.
	setAgeChecksForTests(false);
	// Item and credit stakes (lib/value-stakes.ts) are open for the suites of the
	// games that hold them; the closed-stakes suites close them.
	setValueStakesForTests(true);
	// Weapons with random stats (#1838) are off, so a chest in a suite about
	// something else always gives an item of its own pool; their suites turn them on.
	setRandomWeaponsForTests(false);
	// The Pet Eggs in chests (#3609) are off for the same reason.
	setChestEggsForTests(null);
	// No copy comes out Shiny (#313) by chance; its own suite sets the roll.
	setShinyRollForTests(null);
}
startSettings();

const TEST_DB_NAME = /^hype_test/;

// Suites that import ./services (or ./lib/http, which imports it) without
// setting DATABASE_URL first would otherwise connect to apps/server/.env's
// development database and build indexes there. Point every test process at a
// hype_test_* database unless DATABASE_URL already names one (varlock keeps
// values already present in process.env over the .env file).
export function testDatabaseUrl(
	current: string | undefined,
	fallback = SERVER_TEST_DB_URL
): string {
	if (!current?.startsWith("mongodb")) {
		return fallback;
	}
	const url = new URL(current);
	if (!TEST_DB_NAME.test(url.pathname.slice(1))) {
		url.pathname = new URL(fallback).pathname;
	}
	return url.toString();
}
process.env.DATABASE_URL = testDatabaseUrl(process.env.DATABASE_URL);
// A made-up owner account (OWNER_STEAM_ID) for the badge and owner-follow tests.
process.env.OWNER_STEAM_ID ||= "76561198000000999";
// A made-up site trade link (SITE_TRADE_URL) so the metal-order tests run.
process.env.SITE_TRADE_URL ||=
	"https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=testTOKN";

// No background index builds or collection creation (mongoose defaults): a
// file's first writes would race them, and a build still running after
// afterAll's cleanup recreates the database. Suites get every index built and
// awaited by resetTestDatabase() (src/testing/db.ts); a suite that wants
// mongoose's behaviour passes `{ autoIndex: true }` to connect.
mongoose.set("autoIndex", false);
mongoose.set("autoCreate", false);

// Mongoose takes a connection for lost when the last sign of life of the
// database is 20 s old by `Date.now()`. It then holds every query back until the
// next one, up to 10 s later, or fails it ("buffering timed out"). A suite that
// moves the clock (`setSystemTime`) stood still there (#966), so tests go by
// what the driver reports: a real loss still shows.
Object.defineProperty(mongoose.Connection.prototype, "readyState", {
	...Object.getOwnPropertyDescriptor(
		Object.getPrototypeOf(mongoose.Connection.prototype),
		"readyState"
	),
	get(this: { _readyState: number }) {
		return this._readyState;
	},
});

const { dropDatabase } = mongoose.Connection.prototype;
mongoose.Connection.prototype.dropDatabase = function guardedDropDatabase(
	this: mongoose.Connection,
	...args: Parameters<typeof dropDatabase>
) {
	if (!TEST_DB_NAME.test(this.name ?? "")) {
		return Promise.reject(
			new Error(
				`Refusing to drop database "${this.name}" in tests: test databases must be named hype_test_*`
			)
		);
	}
	return dropDatabase.apply(this, args);
};

// process.env outlives the per-file module reset of --isolate.
if (process.env.HYPE_TEST_DB_SWEPT !== String(process.pid)) {
	process.env.HYPE_TEST_DB_SWEPT = String(process.pid);
	const server = new URL(SERVER_TEST_DB_URL);
	server.pathname = "/";
	const client = new mongoose.mongo.MongoClient(server.toString(), {
		serverSelectionTimeoutMS: 1500,
	});
	try {
		await sweepTestDatabases(client);
	} catch {
		// No MongoDB (unit-only run): nothing to sweep.
	} finally {
		await client.close().catch(() => undefined);
	}
}

// Many files in one process (scripts/test-shared.ts): clean up between them.
if (process.env.HYPE_TEST_SHARED === "1") {
	await shareProcess(process.env.DATABASE_URL, startSettings);
}
