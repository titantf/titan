// Map votes for maps that are not on disk (titantf/titan#628): titan-mapfetch takes UMC's winner
// from UMC_OnNextmapSet (SourceMod refuses UMC's SetNextMap for such a map, so sm_nextmap never
// changes), downloads it first, holds the map change until it is there, and on failure keeps the
// current map. Requests queue instead of being refused. Static checks of the plugin source and
// the Hub's UMC map cycle. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MAX_JOBS_16 = /#define MAX_JOBS 16\b/u;
const FETCHABLE_MAP = /^[A-Za-z0-9_.-]{1,63}$/u;

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const PLUGIN = read("server/plugins/titan-mapfetch.sp");
const QUEUE = read("server/plugins/titan-mapfetch/queue.sp");
const NEXT = read("server/plugins/titan-mapfetch/nextmap.sp");
const CHANGE = read("server/plugins/titan-mapfetch/change.sp");
const fn = (src: string, head: string) => {
	const at = src.indexOf(head);
	expect(at).toBeGreaterThan(-1);
	const end = src.indexOf("\n}\n", at);
	return src.slice(at, end);
};

describe("titan-mapfetch and UMC votes", () => {
	test("its parts are included from the plugin's own folder (setup.sh compiles only the .sp)", () => {
		for (const part of ["state", "held", "queue", "nextmap", "change"]) {
			expect(PLUGIN).toContain(`#include "titan-mapfetch/${part}.sp"`);
			expect(
				existsSync(join(GAME, `server/plugins/titan-mapfetch/${part}.sp`))
			).toBe(true);
		}
	});

	test("UMC's winner starts a download at once, first in the queue", () => {
		const forward = fn(
			PLUGIN,
			"public void UMC_OnNextmapSet(Handle kv, const char[] map, const char[] group, const char[] display)"
		);
		expect(forward).toContain("NeedsFetch(map)");
		expect(forward).toContain('FetchNext(map, Why_Vote, "UMC")');
		expect(forward).toContain("PrintToChatAll");
		const fetch = fn(NEXT, "void FetchNext(");
		expect(fetch).toContain("job.kind = Job_Voted");
		expect(fetch).toContain("Enqueue(job, true)");
	});

	test("a map change waits while the winner downloads", () => {
		const listen = fn(PLUGIN, "public Action Listen_Changelevel(");
		expect(listen).toContain("if (StopChange(maps[0]))");
		expect(listen).toContain("return Plugin_Stop;");
		const stop = fn(CHANGE, "bool StopChange(const char[] map)");
		expect(stop).toContain("g_sVoted[0] != '\\0'");
		expect(stop).toContain("GameOver()");
		expect(stop).toContain("return HoldChange();");
		expect(PLUGIN).toContain("RoundState_GameOver");
		const hold = fn(CHANGE, "static bool HoldChange()");
		expect(hold).toContain("PrintToChatAll");
		expect(hold).toContain("Timer_Waiting");
	});

	test("the winner becomes the next map once it is there; on failure the server stays", () => {
		const done = fn(QUEUE, "static void VotedDone(");
		expect(done).toContain("strcopy(next, sizeof(next), map);");
		expect(done).toContain("strcopy(next, sizeof(next), g_sCurrent);");
		expect(done).toContain("Staying on %s.");
		expect(done).toContain("SetNextMap(next)");
		expect(done).toContain('ServerCommand("changelevel %s", next);');
		// a newer vote or a map change makes an old winner's result irrelevant
		expect(done).toContain("StrEqual(map, g_sVoted, false)");
	});

	test("a second request waits in the queue instead of being dropped", () => {
		expect(PLUGIN + QUEUE).not.toContain("Another map is downloading");
		expect(PLUGIN + QUEUE).not.toContain("g_bBusy");
		const enqueue = fn(QUEUE, "bool Enqueue(Job job, bool front)");
		expect(enqueue).toContain(
			"job.kind != Job_Voted && g_hJobs.Length >= MAX_JOBS"
		);
		expect(enqueue).toContain("g_hJobs.ShiftUp(1)");
		expect(QUEUE).toMatch(MAX_JOBS_16);
	});

	test("a newer map change replaces one that still downloads (#3948)", () => {
		const newer = fn(QUEUE, "void NewerChange(const char[] map)");
		expect(newer).toContain("job.kind = Job_Prefetch;");
		expect(newer).toContain("g_hJobs.SetArray(i, job);");
		for (const head of ["Listen_Changelevel(", "Listen_Admin("]) {
			const listen = fn(PLUGIN, `public Action ${head}`);
			const asked = listen.indexOf("NewerChange(maps[0]);");
			expect(asked).toBeGreaterThan(-1);
			expect(asked).toBeLessThan(listen.lastIndexOf("Hold("));
		}
	});

	test("one download at a time, and a failed map ends only its own job", () => {
		const pump = fn(QUEUE, "static void Pump()");
		expect(pump).toContain("if (g_bRequest || g_bPumping)");
		const response = fn(QUEUE, "public void OnEnsureResponse(");
		expect(
			response.match(/Done\(job, false, reason\);\n\t\tPump\(\);/g)?.length
		).toBe(2);
	});
});

describe("a map of the rotation that is not on disk", () => {
	const fetch = fn(NEXT, "void FetchCycle()");

	test("each map start downloads the first one, except where votes download their winner", () => {
		expect(fn(PLUGIN, "public void OnConfigsExecuted()")).toContain(
			"LoadCycle();\n\tFetchCycle();"
		);
		expect(fetch).toContain('FindPluginByFile("umc-core.smx")');
		expect(fetch).toContain("g_hJobs.Length > 0");
		expect(fetch).toContain("!NeedsFetch(map) || HeldAt(map) != -1");
		expect(fetch).toContain(
			"job.kind = Job_Prefetch;\n\t\tEnqueue(job, false);\n\t\treturn;"
		);
	});

	test("a map that did not come waits before it is asked for again", () => {
		expect(fetch).toContain("now - last < CYCLE_RETRY");
		expect(fetch.indexOf("asked.SetValue(map, now);")).toBeLessThan(
			fetch.indexOf("Enqueue(job, false);")
		);
	});

	test("staff can still make it the next map while it downloads", () => {
		expect(fn(NEXT, "public void OnNextmapChanged(")).toContain(
			"if (!StrEqual(missing, g_sVoted, false))"
		);
	});
});

describe("Hub UMC map cycle", () => {
	const cycle = read("custom/hub/umc_mapcycle.txt");
	const maps = [...cycle.matchAll(/^\s*"([^"]+)"\s*\{\s*\}/gm)].map(
		(m) => m[1]
	);

	test("maps are listed", () => {
		expect(maps.length).toBeGreaterThan(100);
	});

	test("map names match FastDL's file names (it is case-sensitive)", () => {
		expect(maps).not.toContain("jump_QuBA");
		expect(maps).toContain("jump_quba");
	});

	test("every non-workshop name is one titan-mapfetch can fetch", () => {
		const bad = maps.filter(
			(m) => !(m.startsWith("workshop") || FETCHABLE_MAP.test(m))
		);
		expect(bad).toEqual([]);
	});
});
