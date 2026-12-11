// The database server test files share. One per `bun test` process
// (`hype_test_server_p<pid>`): under `--isolate` every file of the run reuses
// it — `resetTestDatabase()` deletes the documents and re-ensures the indexes
// (~0.3 s) instead of dropping and rebuilding ~640 indexes per file — and two
// checkouts or `--parallel` workers never touch each other's data.
//
// A file gets a clean, fully indexed database when it imports `../services`
// (the app) without having connected first; a file that connects itself
// calls `resetTestDatabase()` in `beforeAll`. Never `dropDatabase()` the
// shared database: autoIndex is off in tests, so the indexes would be gone
// for the rest of the file. Suites that tamper with indexes or the profiler
// use their own `testDatabaseUrl("<scope>")` and drop it.
import { testDatabaseUrl } from "@hype/db/testing";

export {
	clearTestDatabase,
	resetTestDatabase,
	testDatabaseName,
	testDatabaseUrl,
} from "@hype/db/testing";

export const SERVER_TEST_SCOPE = "server";

/** `hype_test_server_p<pid>` on the local replica set (or `TEST_MONGO_URL`). */
export const SERVER_TEST_DB_URL = testDatabaseUrl(SERVER_TEST_SCOPE);
