// The docs site's API reference (apps/fumadocs, Fumadocs OpenAPI) is built
// from a committed copy of /api/openapi.json, so a route change must update
// that copy in the same commit. This fails while the copy is out of date.
// Rewrite it with `bun run openapi:export` (sets UPDATE_OPENAPI_DOCS=1).
import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { createApp } = await import("./app");
const { mongoose } = await import("@hype/db");
const { DOCS_SPEC_FILE, renderDocsSpec } = await import(
	"./lib/openapi-snapshot"
);

afterAll(async () => {
	await mongoose.connection.asPromise();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

test("apps/fumadocs/openapi.json matches the route table", async () => {
	const current = renderDocsSpec(createApp());
	// The copy is exactly what the live route serves.
	const served = await (await createApp().request("/api/openapi.json")).json();
	expect(JSON.parse(current)).toEqual(served);

	if (process.env.UPDATE_OPENAPI_DOCS) {
		writeFileSync(DOCS_SPEC_FILE, current);
		return;
	}
	const committed = existsSync(DOCS_SPEC_FILE)
		? readFileSync(DOCS_SPEC_FILE, "utf8").replaceAll("\r\n", "\n")
		: "";
	// The same list in another layout is not out of date (#3495).
	if (
		committed !== current &&
		!(committed && isDeepStrictEqual(JSON.parse(committed), served))
	) {
		throw new Error(
			"apps/fumadocs/openapi.json is out of date: run `bun run openapi:export` in apps/server and commit the file."
		);
	}
});
