// Workshop maps by name (titantf/titan#719): titan-mapfetch reads the Hub's UMC map cycle, where a
// Workshop map is `"workshop_<id>" { "display" "<name> (Group)" }`, and runs sm_map, sm_setnextmap,
// sm_votemap, sm_nominate, changelevel and sm_fetchmap again with the id when an admin or player
// names the map. The game downloads it from the Workshop; it never goes to the FastDL helper.
// These checks parse the map cycle the same way the plugin does. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MAP_NAME = /^[a-z0-9_.-]{1,63}$/u;
const WORKSHOP_ENTRY = /"workshop_(\d+)"\s*\{([^{}]*)\}/gu;
const DISPLAY = /"display"\s*"([^"]*)"/u;
const COMMENT = /\/\/.*$/u;

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const PLUGIN = read("server/plugins/titan-mapfetch.sp");
const WORKSHOP = read("server/plugins/titan-mapfetch/workshop.sp");
const CHANGE = read("server/plugins/titan-mapfetch/workshop-change.sp");
const QUEUE = read("server/plugins/titan-mapfetch/queue.sp");
const CYCLE = read("custom/hub/umc_mapcycle.txt")
	.split("\n")
	.map((line) => line.replace(COMMENT, ""))
	.join("\n");

// Workshop_Name in workshop.sp: cut at "(", trim, lower case.
const nameOf = (display: string) =>
	display.split("(")[0]?.trim().toLowerCase() ?? "";

const entries = [...CYCLE.matchAll(WORKSHOP_ENTRY)].map((m) => ({
	id: m[1] ?? "",
	name: nameOf(DISPLAY.exec(m[2] ?? "")?.[1] ?? ""),
}));
const table = new Map<string, Set<string>>();
for (const { id, name } of entries) {
	table.set(name, (table.get(name) ?? new Set()).add(id));
}
const fn = (src: string, head: string) => {
	const at = src.indexOf(head);
	expect(at).toBeGreaterThan(-1);
	return src.slice(at, src.indexOf("\n}\n", at));
};

describe("Workshop maps in the Hub map cycle", () => {
	test("the map cycle has Workshop maps", () => {
		expect(entries.length).toBeGreaterThan(100);
	});

	test("every Workshop entry has a valid map name", () => {
		const bad = entries.filter(({ name }) => !MAP_NAME.test(name));
		expect(bad).toEqual([]);
	});

	test("every name resolves to exactly one Workshop id", () => {
		const twice = [...table].filter(([, ids]) => ids.size > 1);
		expect(twice).toEqual([]);
	});

	test("the maps from the issue resolve by name, any letter case, without the group suffix", () => {
		const idOf = (typed: string) => [...(table.get(nameOf(typed)) ?? [])][0];
		expect(idOf("tf2ware_ultimate_fix")).toBe("3413262999");
		expect(idOf("gg_hydro_v18 (Gun Game VScript)")).toBe("3238279456");
		expect(idOf("GG_Badworks_v18")).toBe("3239201271");
		expect(idOf("vip_idol_b13l")).toBe("3472398119");
		expect(idOf("vip_brooklynn3_b6b")).toBe("3476304156");
	});

	test("the SZF maps with a newer Workshop version run from there (#1927)", () => {
		for (const [name, id, old] of [
			["szf_turtle_attack_v13", "2936066992", "szf_turtle_attack_v6e"],
			["szf_turtle_defense_v9", "2880167405", "szf_turtle_defense_v2c"],
			["szf_isaac", "3380093008", "szf_isaac_v2_2"],
		] as const) {
			expect([...(table.get(name) ?? [])]).toEqual([id]);
			expect(CYCLE).not.toContain(`"${old}"`);
		}
	});
});

describe("titan-mapfetch Workshop redirect", () => {
	test("workshop.sp is included from the plugin's own folder", () => {
		expect(PLUGIN).toContain('#include "titan-mapfetch/workshop.sp"');
		expect(
			existsSync(join(GAME, "server/plugins/titan-mapfetch/workshop.sp"))
		).toBe(true);
		expect(PLUGIN).toContain("Workshop_Start();");
	});

	test("it reads the same map cycle and normalises names the same way", () => {
		expect(WORKSHOP).toContain('#define WORKSHOP_CYCLE "umc_mapcycle.txt"');
		const name = fn(WORKSHOP, "static bool Workshop_Name(");
		expect(name).toContain("'('");
		expect(name).toContain("CharToLower");
		expect(name).toContain("ValidName(");
	});

	test("every map command runs again with the Workshop id before any FastDL work", () => {
		for (const head of [
			"public Action Listen_Changelevel(",
			"public Action Listen_Admin(",
			"public Action Listen_Nominate(",
		]) {
			const body = fn(PLUGIN, head);
			const redirect = body.indexOf("Workshop_Redirect(client, command, argc)");
			expect(redirect).toBeGreaterThan(-1);
			for (const fastdl of ["Hold(", "FetchNext(", "Submit("]) {
				const at = body.indexOf(fastdl);
				if (at > -1) {
					expect(redirect).toBeLessThan(at);
				}
			}
		}
		expect(fn(PLUGIN, "public Action Command_FetchMap(")).toContain(
			"Workshop_Fetch(client, map)"
		);
	});

	test("sm_nominate gets UMC's workshop_<id>, the others workshop/<id>", () => {
		const body = fn(WORKSHOP, "bool Workshop_Redirect(");
		expect(body).toContain('"workshop_%s" : "workshop/%s"');
	});

	test("a change to a Workshop map waits for its download (#6327)", () => {
		const listen = fn(PLUGIN, "public Action Listen_Changelevel(");
		const hold = listen.indexOf("Workshop_HoldChange(maps[0])");
		expect(hold).toBeGreaterThan(listen.indexOf("StopChange(maps[0])"));
		expect(hold).toBeLessThan(listen.indexOf("Leave(maps[0]);"));
		expect(fn(QUEUE, "bool ChangeWaits()")).toContain("Workshop_ChangeWaits()");
		expect(fn(QUEUE, "void NewerChange(")).toContain(
			"Workshop_NewerChange(map);"
		);
		const timer = fn(CHANGE, "public Action Timer_WorkshopChange(");
		expect(timer.indexOf("if (here)")).toBeLessThan(
			timer.indexOf('ServerCommand("changelevel %s", map);')
		);
	});

	test("a Workshop map is never sent to the FastDL helper", () => {
		expect(fn(PLUGIN, "bool NeedsFetch(")).toContain("!Workshop_Known(map)");
	});

	test("sm_fetchmap takes no other version for the map (#4047)", () => {
		expect(fn(PLUGIN, "static bool NeedsFile(")).toContain(
			"!StrEqual(found, map, false)"
		);
		expect(fn(PLUGIN, "public Action Command_FetchMap(")).toContain(
			"if (!NeedsFile(map))"
		);
		expect(fn(PLUGIN, "bool Missing(")).toContain("Job_Prefetch");
	});

	test("a fetched map the game does not see ends the request", () => {
		const body = fn(QUEUE, "public void OnEnsureResponse(");
		const guard = body.indexOf("if (Missing(job, map))");
		expect(guard).toBeGreaterThan(-1);
		expect(body.slice(guard, body.indexOf("g_iPos++"))).toContain(
			"Done(job, false,"
		);
	});

	test("a map that is nowhere does not blame the FastDL alone", () => {
		expect(QUEUE).not.toContain("it is not on the titan FastDL");
		expect(QUEUE).toContain("the Workshop map list");
	});
});
