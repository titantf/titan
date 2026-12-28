// titan-api: the 10 minute refresh and the parts missing in a snapshot answer
// (#3454), on extracted function bodies like titan-api.test.ts. The waits and
// the lists themselves run in SourceMod: tests/test-titan-api.sp.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SECTION_ERROR } from "../../packages/game-contract/src";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-api"
);
const ALL = [
	"breaker",
	"globals",
	"missing",
	"players",
	"pure",
	"snapshot",
	"snapshot_cache",
	"sync",
	"sync_bootstrap",
]
	.map((name) => readFileSync(join(DIR, `${name}.sp`), "utf8"))
	.join("\n");

const NEXT_MOMENT_THEN_REQUEST =
	/s_iMissingAt\[client\] = now \+ MissingWait\([\s\S]*Players_FetchSnapshot\(client, s_Missing\[client\]\)/u;
const READ_BEFORE_KEPT =
	/Missing_OnAnswer\(client, sections, flat\);[\s\S]*Players_KeepSections\(/u;

/** Body of a function that starts and ends at the start of a line. */
function body(name: string): string {
	const start = ALL.indexOf(`\nvoid ${name}(`);
	const end = ALL.indexOf("\n}\n", start);
	if (start === -1 || end === -1) {
		throw new Error(`function ${name} not found`);
	}
	return ALL.slice(start, end);
}

describe("titan-api: refreshes and missing parts (#3454)", () => {
	test("the 10 min refresh is spread over two minutes, and only runs while the API answers", () => {
		expect(ALL).toContain("#define REVALIDATE_SPREAD 120\n");
		const tick = body("Sync_Tick");
		expect(tick).toContain("Players_RefreshAllSpread(REVALIDATE_SPREAD)");
		expect(tick).not.toContain("Players_RefreshAll()");
		const online = tick.indexOf("g_State != TitanApi_Online");
		expect(online).toBeGreaterThan(0);
		expect(tick.indexOf("Players_RefreshDue(wall)")).toBeGreaterThan(online);
		expect(tick.indexOf("Missing_Tick(wall)")).toBeGreaterThan(online);
	});

	test("the first bootstrap after a start is the whole answer (#4042)", () => {
		const fetch = body("Sync_FetchBootstrap");
		expect(fetch).toContain(
			'if (g_ServerSections != null && Store_KvGetEtag("bootstrap", etag'
		);
		expect(body("Sync_LoadCachedBootstrap")).not.toContain("g_ServerSections");
	});

	test("what an outage held back gets a new moment for each player", () => {
		expect(body("Players_RefreshAllSpread")).toContain(
			"g_iRefreshAt[client] <= now"
		);
		expect(body("Sync_Success")).toContain(
			"Missing_Spread(RECOVERY_REFRESH_SPREAD)"
		);
	});

	test("a missing part is asked for again, one request per player at a time", () => {
		expect(ALL).toContain("#define MISSING_WAIT_SECONDS 20\n");
		expect(ALL).toContain(`#define MISSING_ERROR "${SECTION_ERROR}"\n`);
		const tick = body("Missing_Tick");
		expect(tick).toContain("g_bSnapshotInFlight[client]");
		// The next moment is set before the request, so one that fails waits too.
		expect(tick).toMatch(NEXT_MOMENT_THEN_REQUEST);
		// Every answer about revs lists all of them: it must not ask in between.
		expect(body("Players_ApplyRevs")).toContain(
			"!Missing_Waits(client, section)"
		);
		// Read before the sections move into the ones in memory.
		expect(body("Players_ApplySnapshot")).toMatch(READ_BEFORE_KEPT);
		for (const reset of ["Players_InitState", "Players_Free"]) {
			expect(body(reset)).toContain("Missing_Reset(client)");
		}
	});
});
