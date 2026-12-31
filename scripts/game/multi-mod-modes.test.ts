// The game modes staff import (multi-mod-modes.ts) give a map what the map
// configs of the Multi-Mod server give it: the loader is replayed next to them.
// That the generated file is current is checked by docs-gen.test.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";

import {
	CONFIG_DESCRIPTION_MAX,
	CONFIG_NAME_MAX,
	configProblem,
	packsClash,
	resolveConfig,
} from "../../packages/contracts/src/staff-server-configs";
import { TEMPLATE_PACKS_MAX } from "../../packages/contracts/src/staff-server-templates";
import { ALL, configsFor, cycleMaps, play } from "./map-cfg-loader";
import { multiModModes } from "./multi-mod-modes";

const modes = multiModModes();
const packs = modes.map((mode) => ({ ...mode, key: mode.name }));
/** What every map starts with: unload_gamemodes.cfg and nothing else. */
const clean = play("a_map_of_no_mode");
/** Admin commands of a plugin; the panel's settings are cvars only. */
const COMMANDS = new Set(["sm_tf2x10_setmod"]);

const fileNames = ALL.filter((rel) => !rel.includes("load_")).map((rel) =>
	rel.slice(rel.lastIndexOf("/") + 1, -4).toLowerCase()
);
/** Files only other configs run, so no map has their name. */
const HELPERS = new Set([
	"hunted",
	"mannvsmann",
	"minigame",
	"officialvsh",
	"tfgungame",
]);
const maps = [
	...new Set([
		...cycleMaps(),
		...fileNames.filter((name) => !HELPERS.has(name)),
		...fileNames
			.filter((name) => !HELPERS.has(name))
			.map((name) => `${name}_some_version`),
	]),
].filter((map) => configsFor(map).length > 0);

/** Plugins and cvars after the configs of a map, without the clean start. */
function fromFiles(map: string) {
	const { cvars, plugins } = play(map);
	return {
		plugins: [...plugins].filter((name) => !clean.plugins.has(name)).sort(),
		settings: [...cvars]
			.filter(
				([name, value]) =>
					!COMMANDS.has(name) && clean.cvars.get(name) !== value
			)
			.sort(),
	};
}

function fromModes(map: string) {
	const { plugins, settings } = resolveConfig({
		all: null,
		map,
		packs,
		server: null,
	});
	return {
		plugins: plugins
			.filter(({ name, value }) => value === "on" && !clean.plugins.has(name))
			.map(({ name }) => name)
			.sort(),
		settings: settings
			.filter(({ name, value }) => clean.cvars.get(name) !== value)
			.map(({ name, value }) => [name, value])
			.sort(),
	};
}

describe("the game modes of the Multi-Mod files", () => {
	test("every map gets from them what the files give it", () => {
		expect(maps.length).toBeGreaterThan(300);
		for (const map of maps) {
			expect({ map, ...fromModes(map) }).toEqual({ map, ...fromFiles(map) });
		}
	});

	test("the panel takes them all, also in one template", () => {
		for (const mode of modes) {
			expect({ name: mode.name, problem: configProblem(mode, "pack") }).toEqual(
				{
					name: mode.name,
					problem: null,
				}
			);
			expect(mode.name.length).toBeLessThanOrEqual(CONFIG_NAME_MAX);
			expect(mode.description.length).toBeLessThanOrEqual(
				CONFIG_DESCRIPTION_MAX
			);
		}
		expect(modes.length).toBeLessThanOrEqual(TEMPLATE_PACKS_MAX);
		expect(new Set(modes.map((mode) => mode.name.toLowerCase())).size).toBe(
			modes.length
		);
		for (const [i, mode] of modes.entries()) {
			for (const other of modes.slice(i + 1)) {
				expect(packsClash(mode, other)).toBeNull();
			}
		}
	});

	test("a line a game mode cannot hold is named, in its description too", () => {
		const leftOut = modes.flatMap((mode) => mode.leftOut);
		expect(leftOut.sort()).toEqual([
			"deathrun/dr_.cfg: exec sourcemod/plugin.deathrun-rebalance.cfg",
			'freakfortress/vsh_.cfg: sm_tf2x10_setmod "vshff2"',
			"load_base.cfg: exec server.cfg",
			"mge/mge_.cfg: sm plugins reload disabled/mge/mgemod",
		]);
		for (const mode of modes) {
			for (const line of mode.leftOut) {
				expect(mode.description).toContain(line);
			}
		}
	});
});
