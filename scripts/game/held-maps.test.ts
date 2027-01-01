// Maps on hold (titantf/titan#1453): titan-mapfetch and the site have the same list, and every way
// to load a map on a server asks it. Static checks of the plugin source. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HELD_MAPS } from "../../packages/contracts/src/held-maps";

const PLUGINS = join(import.meta.dir, "..", "..", "game", "server", "plugins");
const read = (rel: string) =>
	readFileSync(join(PLUGINS, rel), "utf8").replaceAll("\r\n", "\n");
const PLUGIN = read("titan-mapfetch.sp");
const HELD = read("titan-mapfetch/held.sp");
const NEXT = read("titan-mapfetch/nextmap.sp");
const LIST_RE = /static const char HELD\[\]\[\] = \{\n([\s\S]*?)\n\};/;
const LINE_RE = /^\t"([^" ]+) ([^"]+)",$/gm;

const fn = (src: string, head: string) => {
	const at = src.indexOf(head);
	expect(at, head).toBeGreaterThan(-1);
	return src.slice(at, src.indexOf("\n}\n", at));
};

test("the plugin and the site hold the same maps for the same reasons", () => {
	const list = LIST_RE.exec(HELD)?.[1] ?? "";
	const plugin = [...list.matchAll(LINE_RE)].map(([, map, reason]) => ({
		map,
		reason,
	}));
	expect(plugin).toEqual(HELD_MAPS);
	expect(list.split("\n")).toHaveLength(plugin.length + 1);
	expect(list.trimEnd().split("\n").at(-1)?.trim().startsWith('""')).toBe(true);
	for (const { map } of HELD_MAPS) {
		expect(map).toBe(map.toLowerCase());
	}
});

test("a server's trial file lifts the hold and gives the missions back on that server only", () => {
	expect(PLUGIN).toContain("#include <titan/common/map-trial>");
	expect(fn(HELD, "static int HeldName(")).toContain("!Titan_OnMapTrial(held)");
	const mission = readFileSync(
		join(PLUGINS, "../../tf/addons/sourcemod/scripting/titan-mvm/mission.sp"),
		"utf8"
	).replaceAll("\r\n", "\n");
	expect(fn(mission, "bool Mission_Pulled(")).toContain(
		"g_hPulled.GetValue(key, pulled) && !Titan_OnMapTrial(popfile)"
	);
});

test("a Workshop map is on hold by its id and by its own name (packages/contracts/src/held-maps.ts does the same)", () => {
	const at = fn(HELD, "int HeldAt(");
	expect(at).toContain('StrContains(name, " (")');
	expect(at).toContain('StrContains(own, ".ugc", false)');
	expect(at).toContain('"workshop_%s"');
	expect(at).toContain("HeldName(id)");
	expect(at).toContain("HeldName(own)");
});

test("staff and the console read why", () => {
	expect(HELD).toContain('"This map is on hold because %s"');
	expect(fn(HELD, "bool RefuseHeld(")).toContain("ReplyToCommand(client,");
});

describe("every way to load a map asks the list", () => {
	test("commands", () => {
		expect(PLUGIN).toContain('#include "titan-mapfetch/held.sp"');
		const start = fn(PLUGIN, "public void OnPluginStart()");
		for (const [listener, commands] of [
			["Listen_Changelevel", ["changelevel"]],
			["Listen_Map", ["map", "changelevel2"]],
			["Listen_Admin", ["sm_map", "sm_setnextmap", "sm_votemap"]],
			["Listen_Nominate", ["sm_nominate"]],
		] as const) {
			for (const command of commands) {
				expect(start).toContain(
					`AddCommandListener(${listener}, "${command}");`
				);
			}
		}
		for (const [listener, check] of [
			["Listen_Changelevel", "HeldChange(argc)"],
			["Listen_Map", "RefuseHeld(client, argc)"],
			["Listen_Admin", "RefuseHeld(client, argc)"],
			["Listen_Nominate", "RefuseHeld(client, argc)"],
		] as const) {
			const body = fn(PLUGIN, `public Action ${listener}(`);
			expect(body).toContain(check);
			// Before the command can run, wait for a download or run as a Workshop map.
			for (const later of ["Workshop_Redirect(", "Hold(", "Leave("]) {
				const at = body.indexOf(later);
				expect(at === -1 || body.indexOf(check) < at).toBe(true);
			}
		}
	});

	test("the next map, a vote's winner, a nomination and the rotation", () => {
		const hook = fn(NEXT, "public void OnNextmapChanged(");
		expect(hook).toContain("HeldNextmap(newValue);");
		expect(hook.indexOf("HeldNextmap(newValue);")).toBeLessThan(
			hook.indexOf("NeedsFetch(newValue)")
		);
		expect(fn(PLUGIN, "public void UMC_OnNextmapSet(")).toContain(
			"HeldAt(map) != -1"
		);
		for (const head of [
			"bool NextInCycle(",
			"bool Nominated(",
			"static void VoteWon(",
		]) {
			expect(fn(NEXT, head)).toContain("HeldAt(");
		}
	});

	test("every map start logs the list", () => {
		expect(HELD).toContain('LogMessage("maps on hold: %s"');
		const src = read("titan-mapfetch/change.sp");
		expect(fn(src, "public void Frame_NextmapReady(")).toContain(
			"HeldMapStart();"
		);
	});
});
