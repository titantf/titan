// The rules of game modes and server configs the web editor and the routes
// share: names, which pack a map gets, what wins, and how a .cfg file is read.
import { describe, expect, test } from "bun:test";

import { parseConfigText } from "./staff-server-config-text";
import {
	type ConfigContent,
	cleanPlugin,
	configProblem,
	entryForMap,
	isConfigPlugin,
	isMapMatch,
	packForMap,
	packsClash,
	parseConfigKey,
	resolveConfig,
	settingNameProblem,
	settingValueProblem,
} from "./staff-server-configs";

const content = (patch: Partial<ConfigContent> = {}): ConfigContent => ({
	description: "",
	maps: [],
	matches: ["vsh_*"],
	name: "VSH",
	plugins: [],
	settings: [],
	...patch,
});
const ID = "0123456789abcdef01234567";

describe("names", () => {
	test("keys", () => {
		expect(parseConfigKey("all")).toEqual({ id: null, kind: "all" });
		expect(parseConfigKey(`pack-${ID}`)).toEqual({ id: ID, kind: "pack" });
		expect(parseConfigKey(`server-${ID}`)?.kind).toBe("server");
		for (const key of ["", "pack-1", `map-${ID}`, `pack-${ID}x`]) {
			expect(parseConfigKey(key)).toBeNull();
		}
	});

	test("a plugin is a path inside the plugins folder", () => {
		expect(cleanPlugin(" disabled\\hub\\gamevoting.smx ")).toBe(
			"disabled/hub/gamevoting"
		);
		for (const name of ["titan-mvm", "disabled/smashbros/000_box_engine"]) {
			expect({ name, ok: isConfigPlugin(name) }).toEqual({ name, ok: true });
		}
		for (const name of ["", "/etc/x", "../x", "a//b", "a/../b", "a b", "a;b"]) {
			expect({ name, ok: isConfigPlugin(name) }).toEqual({ name, ok: false });
		}
	});

	test("commands and secrets are not settings", () => {
		for (const name of [
			"mp_timelimit",
			"sm_rb_max",
			"tf2x10_enabled",
			"hostname",
			"sm_keyhintmsg_time",
			"tf_passtime_mode",
		]) {
			expect({ name, problem: settingNameProblem(name) }).toEqual({
				name,
				problem: null,
			});
		}
		for (const name of [
			"exec",
			"QUIT",
			"sm",
			"sm_rcon",
			"plugin_load",
			"sm_tf2x10_setmod",
		]) {
			expect(settingNameProblem(name)).toContain("is a command");
		}
		for (const name of [
			"rcon_password",
			"sv_password",
			"sv_setsteamaccount",
			"titan_api_key",
			"discord_webhook_url",
			"titan_token",
		]) {
			expect(settingNameProblem(name)).toContain("holds a secret");
		}
		// The game servers skip these, so a save would say yes to nothing.
		for (const name of ["sv_cheats", "SV_Cheats", "rcon_x", "sv_rcon_log"]) {
			expect(settingNameProblem(name)).toContain("cannot be set here");
		}
		expect(settingNameProblem("mp time")).toContain("is not a setting name");
	});

	test("a value cannot end the line it is written in", () => {
		expect(settingValueProblem("titan.tf HK - Deathrun!")).toBeNull();
		expect(settingValueProblem("")).toBeNull();
		for (const value of ['1" ; quit', "1;quit", "1\nquit", "x".repeat(201)]) {
			expect(settingValueProblem(value)).not.toBeNull();
		}
	});

	test("map entries", () => {
		for (const match of ["vsh_*", "cp_dustbowl", "*"]) {
			expect(isMapMatch(match)).toBe(true);
		}
		for (const match of ["", "*_final", "vsh_**", "../*", "vsh *"]) {
			expect(isMapMatch(match)).toBe(false);
		}
	});
});

describe("which pack a map gets", () => {
	const vsh = content();
	const dr = content({ matches: ["vsh_dr_*", "cp_dustbowl"], name: "DR" });
	const any = content({ matches: ["*"], name: "Any" });

	test("the whole name, then the longest prefix, whatever the order", () => {
		for (const packs of [
			[vsh, dr, any],
			[any, dr, vsh],
		]) {
			expect(packForMap(packs, "VSH_dr_sky")?.name).toBe("DR");
			expect(packForMap(packs, "vsh_military")?.name).toBe("VSH");
			expect(packForMap(packs, "cp_dustbowl")?.name).toBe("DR");
			expect(packForMap(packs, "cp_dustbowl2")?.name).toBe("Any");
		}
		expect(packForMap([vsh], "cp_dustbowl")).toBeNull();
	});

	test("the same entry twice is a clash", () => {
		expect(packsClash(vsh, dr)).toBeNull();
		expect(packsClash(vsh, content({ matches: ["VSH_*"] }))).toBe("VSH_*");
	});
});

describe("resolveConfig", () => {
	const all = {
		plugins: [{ name: "disabled/rtd", on: true }],
		settings: [
			{ name: "mp_timelimit", value: "60" },
			{ name: "sv_gravity", value: "800" },
		],
	};
	const pack = {
		...content({
			maps: [
				{
					map: "vsh_moon",
					plugins: [{ name: "disabled/goomba", on: false }],
					settings: [{ name: "sv_gravity", value: "200" }],
				},
			],
			plugins: [
				{ name: "disabled/goomba", on: true },
				{ name: "DISABLED/RTD", on: false },
			],
			settings: [{ name: "MP_timelimit", value: "30" }],
		}),
		key: `pack-${ID}`,
	};
	const server = {
		plugins: [],
		settings: [{ name: "mp_timelimit", value: "45" }],
	};

	test("the later level wins and says what it replaced", () => {
		const result = resolveConfig({
			all,
			map: "vsh_moon",
			packs: [pack],
			server,
		});
		expect(result.pack).toEqual({ key: pack.key, name: "VSH" });
		expect(result.settings).toEqual([
			{
				from: "server",
				name: "mp_timelimit",
				replaced: [
					{ from: "all", value: "60" },
					{ from: "pack", value: "30" },
				],
				value: "45",
			},
			{
				from: "map",
				name: "sv_gravity",
				replaced: [{ from: "all", value: "800" }],
				value: "200",
			},
		]);
		expect(result.plugins.map((p) => [p.name, p.value, p.from])).toEqual([
			["disabled/goomba", "off", "map"],
			["DISABLED/RTD", "off", "pack"],
		]);
	});

	test("a map no pack is for keeps the other levels", () => {
		const result = resolveConfig({
			all,
			map: "cp_dustbowl",
			packs: [pack],
			server: null,
		});
		expect(result.pack).toBeNull();
		expect(result.template).toBeNull();
		expect(result.settings.map((s) => [s.name, s.value])).toEqual([
			["mp_timelimit", "60"],
			["sv_gravity", "800"],
		]);
	});

	test("a template sits between all servers and the game mode", () => {
		const result = resolveConfig({
			all,
			map: "vsh_moon",
			packs: [pack],
			server: null,
			template: {
				id: ID,
				name: "VSH servers",
				plugins: [{ name: "disabled/rtd", on: false }],
				settings: [
					{ name: "mp_timelimit", value: "20" },
					{ name: "sv_cheats", value: "0" },
				],
			},
		});
		expect(result.template).toEqual({ id: ID, name: "VSH servers" });
		expect(result.settings.map((s) => [s.name, s.value, s.from])).toEqual([
			["MP_timelimit", "30", "pack"],
			["sv_cheats", "0", "template"],
			["sv_gravity", "200", "map"],
		]);
		expect(result.settings[0]?.replaced).toEqual([
			{ from: "all", value: "60" },
			{ from: "template", value: "20" },
		]);
		expect(result.plugins.map((p) => [p.name, p.value, p.from])).toEqual([
			["disabled/goomba", "off", "map"],
			["DISABLED/RTD", "off", "pack"],
		]);
	});
});

describe("entryForMap", () => {
	const part = { plugins: [], settings: [] };
	const maps = ["slender_*", "slender_manor_*", "slender_manor_v2"].map(
		(map) => ({ map, ...part })
	);

	test("the whole name, then the longest start; never two entries", () => {
		const entry = (map: string) => entryForMap(maps, map)?.map ?? null;
		expect(entry("slender_manor_v2")).toBe("slender_manor_v2");
		expect(entry("SLENDER_manor_v3")).toBe("slender_manor_*");
		expect(entry("slender_forest")).toBe("slender_*");
		expect(entry("vsh_moon")).toBeNull();
	});

	test("a start with a star sets its maps in the result", () => {
		const boss = (value: string) => [{ name: "sf2_boss_main", value }];
		const pack = {
			...content({
				maps: [
					{ map: "slender_manor_*", plugins: [], settings: boss("manor") },
				],
				matches: ["slender_*"],
				settings: boss("all"),
			}),
			key: `pack-${ID}`,
		};
		const main = (map: string) =>
			resolveConfig({ all: null, map, packs: [pack], server: null }).settings[0]
				?.value;
		expect(main("slender_manor_v3")).toBe("manor");
		expect(main("slender_forest")).toBe("all");
	});
});

describe("configProblem", () => {
	const part = { plugins: [], settings: [] };

	test("null for a config that can be saved", () => {
		expect(
			configProblem(content({ maps: [{ map: "vsh_moon", ...part }] }), "pack")
		).toBeNull();
		expect(
			configProblem(content({ maps: [{ map: "vsh_moon_*", ...part }] }), "pack")
		).toBeNull();
		expect(configProblem(content({ matches: [] }), "server")).toBeNull();
	});

	test("says what is wrong", () => {
		const problems: [Partial<ConfigContent>, string][] = [
			[{ matches: ["vsh_*", "VSH_*"] }, "VSH_* is in the game mode twice"],
			[{ matches: ["../x"] }, "is not a map"],
			[{ maps: [{ map: "*", ...part }] }, "is not a map"],
			[
				{ maps: [{ map: "ph_*", ...part }] },
				"ph_* is not one of this game mode's maps",
			],
			[
				{ maps: [{ map: "cp_dustbowl", ...part }] },
				"cp_dustbowl is not one of this game mode's maps",
			],
			[
				{
					maps: [
						{
							map: "vsh_moon",
							plugins: [],
							settings: [{ name: "exec", value: "x" }],
						},
					],
				},
				"vsh_moon: exec is a command",
			],
			[{ plugins: [{ name: "../x", on: true }] }, "is not a plugin name"],
			[
				{ settings: [{ name: "sv_gravity", value: "1;quit" }] },
				"sv_gravity: A value cannot have",
			],
			[
				{
					settings: [
						{ name: "sv_gravity", value: "1" },
						{ name: "SV_gravity", value: "2" },
					],
				},
				"SV_gravity is in the list twice",
			],
		];
		for (const [patch, words] of problems) {
			expect(configProblem(content(patch), "pack")).toContain(words);
		}
		expect(configProblem(content(), "all")).toBe("Only a game mode has maps");
	});
});

describe("a .cfg file", () => {
	test("plugins, settings and what is left out", () => {
		expect(
			parseConfigText(
				[
					"// Deathrun",
					'sm_servertype\t\t"Deathrun"',
					'hostname "titan.tf HK - Deathrun" // shown in the browser',
					"sm_cvar sv_airaccelerate 10000",
					'sv_airaccelerate "150"',
					'sv_downloadurl "https://example.com/tf"',
					"# sv_gravity 350",
					"sm plugins load disabled/rtd",
					"sm plugins load disabled/deathrun/deathrun.smx",
					"sm plugins unload disabled/rtd",
					"exec sourcemod/map-cfg/unload_gamemodes.cfg",
					'rcon_password "hunter2"',
					"mp_restartgame",
					"",
				].join("\r\n")
			)
		).toEqual({
			plugins: [
				{ name: "disabled/rtd", on: false },
				{ name: "disabled/deathrun/deathrun", on: true },
			],
			settings: [
				{ name: "sm_servertype", value: "Deathrun" },
				{ name: "hostname", value: "titan.tf HK - Deathrun" },
				{ name: "sv_airaccelerate", value: "150" },
				{ name: "sv_downloadurl", value: "https://example.com/tf" },
			],
			skipped: [
				"exec sourcemod/map-cfg/unload_gamemodes.cfg",
				"rcon_password (holds a secret)",
				"mp_restartgame",
			],
		});
	});

	test("what it reads can be saved", () => {
		const { skipped, ...part } = parseConfigText(
			'sm plugins load disabled/surf/hide\nmp_timelimit 60\nsv_x "a;b"'
		);
		expect(configProblem({ ...content(), ...part }, "pack")).toBeNull();
		expect(skipped).toEqual(['sv_x "a;b"']);
	});
});
