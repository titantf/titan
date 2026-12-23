// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Contracts taken on the website or carried over by a join (#1501): their
// tasks are loaded with their rules, the log tells the truth, and a contract
// that can't progress on this map says so. Source pins: there is no
// SourcePawn VM in CI. What the API sends for such a run is tested in
// challenges-contracts.contracts.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");
const contracts = read("titan-contracts/cache.sp");
const challenges = read("titan-challenges/cache.sp");
const snapshot = read("titan-api/snapshot.sp");

/** A top-level function, from its name to the closing brace in column 0. */
function fn(source: string, name: string): string {
	const m = new RegExp(
		`^[a-zA-Z ]*\\b${name}\\([^;]*?\\)\\n\\{[\\s\\S]*?^\\}`,
		"mu"
	).exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	return m[0];
}

describe("a contract taken outside this server's menu", () => {
	test("a section that arrives while the player still joins loads and logs nothing", () => {
		const updated = fn(contracts, "Cache_OnSectionUpdated");
		const guard = updated.indexOf("!Contracts_IsHuman(client)");
		expect(guard).toBeGreaterThan(-1);
		expect(guard).toBeLessThan(updated.indexOf("Cache_Load(client)"));
	});

	test("in game or carried over by a join, it is loaded, then logged from live data only", () => {
		expect(fn(contracts, "Cache_OnSectionUpdated")).toMatch(
			/Cache_Load\(client\);\s*Cache_LogRun\(client, changed\);/u
		);
		expect(fn(contracts, "Cache_OnPlayerLoaded")).toMatch(
			/Cache_Load\(client\);\s*Cache_LogRun\(client, false\);/u
		);
		expect(read("titan-contracts.sp")).toMatch(
			/TitanAPI_OnPlayerLoaded\(int client, bool fromCache\)\s*\{\s*Cache_OnPlayerLoaded\(client\);/u
		);
		const log = fn(contracts, "Cache_LogRun");
		expect(log).toMatch(
			/TitanAPI_GetJSON\(client, "contracts\.active"\);\s*if \(live == null\)\s*\{\s*return;/u
		);
		expect(log.indexOf("live == null")).toBeLessThan(
			log.indexOf("LogMessage(")
		);
	});

	test("one that can't progress on this map says so in chat and in both menus", () => {
		expect(fn(contracts, "Cache_TellStuck")).toContain(
			"can't progress on this map"
		);
		expect(read("titan-contracts/progress.sp")).toContain(
			"Cache_TellStuck(client)"
		);
		const menu = read("titan-contracts/contracker.sp");
		for (const page of ["ConTracker_Main", "ConTracker_Active"]) {
			const source = fn(menu, page);
			expect(source).toContain("Cache_StuckHere(client)");
			expect(source).toContain("Can't progress on this map");
		}
	});

	test("rules that are not here yet are not called stuck", () => {
		expect(fn(contracts, "Cache_StuckHere")).toMatch(
			/if \(!s_bRuled\[client\]\[i\]\)\s*\{\s*return false;/u
		);
	});
});

describe("rules always arrive with the snapshot", () => {
	test("If-None-Match is sent only when the whole live answer is in memory", () => {
		expect(fn(snapshot, "Players_FetchSnapshot")).toMatch(
			/else if \(s_bWhole\[client\] && g_Sections\[client\] != null\)\s*\{[^}]*Store_KvGetEtag/u
		);
		const answer = fn(snapshot, "OnSnapshotResponse");
		expect(answer).toContain("s_bWhole[client] = full && tagged;");
		expect(answer.indexOf("s_bWhole[client] =")).toBeLessThan(
			answer.indexOf("Players_ApplySnapshot(")
		);
	});

	test("a challenge loaded without its rule is loaded again once the rule is there", () => {
		expect(fn(challenges, "Cache_Load")).toContain(
			"slot.ruled = filter != null;"
		);
		expect(fn(challenges, "Cache_OnSectionUpdated")).toContain(
			"Cache_RuleArrived(client, slot)"
		);
	});
});
