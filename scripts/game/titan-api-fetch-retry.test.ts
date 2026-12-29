// titan-api: a snapshot request that failed is sent again within seconds, on
// extracted function bodies like titan-api-missing.test.ts. The waits run in
// SourceMod: tests/test-titan-api-fetch-retry.sp.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (file: string) => readFileSync(join(SCRIPTING, file), "utf8");

const PLUGIN = read("titan-api.sp");
const RETRY = read("titan-api/fetch_retry.sp");
const SNAPSHOT = read("titan-api/snapshot.sp");
const PLAYERS = read("titan-api/players.sp");

const FAILED = /LoadState_OnFetchFailed\(client\);/gu;
const FAILED_THEN_RETRY =
	/LoadState_OnFetchFailed\(client\);\s*FetchRetry_OnFailed\(client, full, /gu;
const WHOLE_CLEARS_QUEUE =
	/if \(sections\[0\] == '\\0'\)\s*\{[^}]*g_sHotWhileFetching\[client\]\[0\] = '\\0';\s*\}\s*request\.Get\(/u;
const ONLY_WHOLE_ANSWER =
	/if \(full\)\s*\{\s*FetchRetry_OnAnswer\(client\);\s*\}\s*LoadState_OnLive\(client\);/u;
const NOT_MODIFIED_ANSWER =
	/Players_MarkLive\(client\);\s*FetchRetry_OnAnswer\(client\);/u;

/** Text of a function that starts and ends at the start of a line. */
function body(source: string, head: string): string {
	const start = source.indexOf(`\n${head}(`);
	const end = source.indexOf("\n}\n", start);
	if (start === -1 || end === -1) {
		throw new Error(`function ${head} not found`);
	}
	return source.slice(start, end);
}

describe("titan-api: a failed snapshot request", () => {
	test("every way to fail plans the next request", () => {
		const answer = body(SNAPSHOT, "public void OnSnapshotResponse");
		const failed = [...answer.matchAll(FAILED)];
		expect(failed.length).toBeGreaterThan(0);
		expect([...answer.matchAll(FAILED_THEN_RETRY)]).toHaveLength(failed.length);
	});

	test("the next request is the player's next refresh, which waits for the API", () => {
		expect(body(RETRY, "void FetchRetry_OnFailed")).toContain(
			"g_iRefreshAt[client] = now + wait;"
		);
		expect(body(SNAPSHOT, "void Players_RefreshDue")).toContain(
			'Players_FetchSnapshot(client, "")'
		);
	});

	test("only a whole answer ends it", () => {
		const answer = body(SNAPSHOT, "public void OnSnapshotResponse");
		expect(answer).toMatch(ONLY_WHOLE_ANSWER);
		expect(answer).toMatch(NOT_MODIFIED_ANSWER);
	});

	test("a request for everything also answers what waited for the failed one", () => {
		expect(body(SNAPSHOT, "void Players_FetchSnapshot")).toMatch(
			WHOLE_CLEARS_QUEUE
		);
	});

	test("a new player in the slot starts over", () => {
		expect(PLUGIN).toContain('#include "titan-api/fetch_retry.sp"\n');
		for (const reset of ["void Players_InitState", "void Players_Free"]) {
			expect(body(PLAYERS, reset)).toContain("FetchRetry_Reset(client)");
		}
	});
});
