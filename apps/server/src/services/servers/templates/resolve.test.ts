// The rules of a server template (titantf/titan#690, #1746): its pool wins over
// the server's own, a later level decides whether a plugin is off, a plugin that
// others need stays on, a feature flag turns its plugin off (#329), and the game
// reads per map only what a game mode or a map line says about plugins.
import { describe, expect, test } from "bun:test";
import { FEATURE_FLAGS } from "@hype/contracts/flag-registry";
import type { ResolvedValue } from "@hype/contracts/staff-server-configs";

import {
	currentConfigs,
	type OffPlugin,
	type PluginLevels,
	pluginSwitches,
	poolOf,
} from "./resolve";

const REF = { id: "0123456789abcdef01234567", name: "MvM", revision: 4 };

describe("poolOf", () => {
	test("the template's pool wins over the server's own", () => {
		expect(poolOf("own", { plugins: [], poolId: "tpl" })).toBe("tpl");
	});

	test("a template without a pool, or no template, keeps the server's own", () => {
		expect(poolOf("own", { plugins: [], poolId: null })).toBe("own");
		expect(poolOf("own", null)).toBe("own");
		expect(poolOf(null, null)).toBeNull();
		expect(poolOf(undefined, undefined)).toBeNull();
	});
});

describe("pluginSwitches", () => {
	const plugin = (name: string, on: boolean) => ({ name, on });
	const switches = (levels: Partial<PluginLevels>) =>
		pluginSwitches({
			all: [],
			flags: [],
			own: [],
			reported: [],
			server: [],
			template: [],
			...levels,
		});
	const off = (levels: Partial<PluginLevels>) =>
		switches(levels).off.map(({ file, from }) => [file, from]);

	test("each file once, with the level that has it off", () => {
		expect(
			off({
				all: [plugin("rtd", false), plugin("nextmap", false)],
				server: [plugin("admin/extendmap", false)],
				template: [plugin("RTD", false), plugin("funcommands", true)],
			})
		).toEqual([
			["rtd.smx", "template"],
			["nextmap.smx", "all"],
			["admin/extendmap.smx", "server"],
		]);
	});

	test("a later level puts a plugin back on", () => {
		expect(
			off({
				all: [plugin("rtd", false), plugin("nextmap", false)],
				server: [plugin("FunCommands", true)],
				template: [plugin("rtd", true), plugin("funcommands", false)],
			})
		).toEqual([["nextmap.smx", "all"]]);
	});

	test("never a core plugin, never a file below disabled/", () => {
		const names = [
			"titan-api",
			"Titan-Server",
			"titan-economy",
			"admin/BaseBans",
			"stac",
			"Disabled/goomba",
		];
		expect(
			off({
				all: names.map((name) => plugin(name, false)),
				flags: names,
				own: ["titan-api.smx", "x.smx"],
				server: names.map((name) => plugin(name, false)),
				template: names.map((name) => plugin(name, false)),
			})
		).toEqual([["x.smx", "server"]]);
	});

	test("a server on no template has All servers and its exceptions", () => {
		expect(
			off({
				all: [plugin("rtd", false)],
				own: ["x.smx", "y.smx"],
				server: [plugin("x", true), plugin("nextmap", false)],
			})
		).toEqual([
			["rtd.smx", "all"],
			["y.smx", "server"],
			["nextmap.smx", "server"],
		]);
	});

	test("a feature flag that is off beats every level", () => {
		const file = FEATURE_FLAGS.wearLoadouts.plugin;
		expect(off({ flags: [file], server: [plugin(file, true)] })).toEqual([
			["titan-tf2loadout.smx", "flag"],
		]);
		expect(off({ server: [plugin(file, true)] })).toEqual([]);
	});

	test("a plugin stays on while another one on the server needs it", () => {
		const law = plugin("titan-law", false);
		const reported = ["titan-law.smx", "titan-quests.smx", "rtd.smx"];
		const kept = switches({ all: [law], reported });
		expect(kept.off).toEqual([]);
		expect([...kept.kept]).toEqual([["titan-law.smx", ["titan-quests.smx"]]]);
		// The same for a flag, and for a dependent an exception has back on.
		expect(off({ flags: ["titan-law"], reported })).toEqual([]);
		expect(
			off({
				all: [law, plugin("titan-quests", false)],
				reported,
				server: [plugin("titan-quests", true)],
			})
		).toEqual([]);
	});

	test("it goes off once nothing on the server needs it", () => {
		const law = plugin("titan-law", false);
		expect(off({ all: [law], reported: ["titan-law.smx"] })).toEqual([
			["titan-law.smx", "all"],
		]);
		expect(
			off({
				all: [law, plugin("titan-quests", false)],
				reported: ["titan-law.smx", "titan-quests.smx"],
			})
		).toEqual([
			["titan-law.smx", "all"],
			["titan-quests.smx", "all"],
		]);
	});

	test("a server that never reported may have every plugin that needs it", () => {
		expect(off({ all: [plugin("mapchooser", false)], reported: null })).toEqual(
			[]
		);
	});
});

describe("currentConfigs", () => {
	const value = (
		from: ResolvedValue["from"],
		name: string,
		v: string
	): ResolvedValue => ({ from, name, replaced: [], value: v });

	test("every setting; plugins only from a game mode or a map line", () => {
		expect(
			currentConfigs(
				{
					plugins: [
						value("all", "disabled/rtd", "on"),
						value("template", "nextmap", "off"),
						value("pack", "disabled/goomba", "on"),
						value("server", "funcommands", "off"),
						value("map", "disabled/vsh", "off"),
						value("map", "basebans", "off"),
						value("pack", "titan-items", "off"),
					],
					settings: [
						value("all", "mp_timelimit", "60"),
						value("template", "sv_gravity", "800"),
						value("map", "tf_bot_quota", ""),
					],
				},
				REF
			)
		).toEqual({
			plugins: [
				{ name: "disabled/goomba", on: true },
				{ name: "disabled/vsh", on: false },
			],
			settings: [
				{ name: "mp_timelimit", value: "60" },
				{ name: "sv_gravity", value: "800" },
				{ name: "tf_bot_quota", value: "" },
			],
			template: REF,
		});
	});

	test("a plugin that is off on the server loads for a map that has it on", () => {
		const names = (from: ResolvedValue["from"], off: OffPlugin["from"]) =>
			currentConfigs(
				{ plugins: [value(from, "rtd", "on")], settings: [] },
				REF,
				[{ file: "RTD.smx", from: off }]
			).plugins.map(({ name }) => name);
		expect(names("pack", "template")).toEqual(["rtd"]);
		expect(names("pack", "all")).toEqual(["rtd"]);
		expect(names("map", "server")).toEqual(["rtd"]);
		// The exceptions come after the game mode; a flag comes after everything.
		expect(names("pack", "server")).toEqual([]);
		expect(names("pack", "flag")).toEqual([]);
		expect(names("map", "flag")).toEqual([]);
	});

	test("an exception that turns on a plugin from disabled/ reaches the server", () => {
		const plugins = [
			value("server", "disabled/rtd", "on"),
			value("server", "disabled/goomba", "off"),
			value("server", "funcommands", "on"),
		];
		const resolved = { plugins, settings: [] };
		expect(currentConfigs(resolved, REF, []).plugins).toEqual([
			{ name: "disabled/rtd", on: true },
		]);
	});

	test("nothing set and no template", () => {
		expect(currentConfigs({ plugins: [], settings: [] }, null)).toEqual({
			plugins: [],
			settings: [],
			template: null,
		});
	});
});
