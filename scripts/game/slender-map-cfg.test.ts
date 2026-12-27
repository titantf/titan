// Slender Fortress and the map configs. When the mode starts it sets engine
// cvars from its own code, so no config names them and map-cfg.test.ts does not
// see them. An engine cvar keeps its value after the plugin is unloaded: after
// one slender_ map nobody could join the spectators on any later map, and the
// automatic team scramble stayed off. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	ALL,
	cycleMaps,
	exec,
	play,
	ROOT,
	type Server,
	SF2_PLUGIN,
	X1000,
} from "./map-cfg-loader";
import { SLENDER } from "./slender-source";

const SOURCE = join(ROOT, "game", SLENDER);
const read = (rel: string) =>
	readFileSync(join(SOURCE, rel), "utf8").replaceAll("\r\n", "\n");
const main = read("sf2.sp");

/** The body of a function that starts in the first column. */
function body(name: string): string {
	const start = main.indexOf(`static void ${name}()\n{`);
	if (start === -1) {
		throw new Error(`sf2.sp has no ${name}()`);
	}
	return main.slice(start, main.indexOf("\n}", start));
}

const SETS =
	/FindConVar\("(?<name>\w+)"\);\s*if \(cvar != null\)\s*\{\s*cvar\.Set\w+\((?<value>[^)]*)\);/gu;

const CONSOLE = new Map([
	["false", "0"],
	["true", "1"],
]);

/** The engine cvars a function sets, with the value as the console has it. */
function engineCvarsSetBy(name: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const { groups } of body(name).matchAll(SETS)) {
		const value = groups?.value ?? "";
		out.set(groups?.name ?? "", CONSOLE.get(value) ?? value);
	}
	return out;
}

const started = engineCvarsSetBy("StartPlugin");
const stopped = engineCvarsSetBy("StopPlugin");
const slenderMap = cycleMaps().find((map) => map.startsWith("slender_")) ?? "";

describe("Slender Fortress leaves no engine cvar behind", () => {
	test("the source sets the cvars this file is about", () => {
		expect(started.get("mp_allowspectators")).toBe("0");
		expect(started.get("mp_scrambleteams_auto")).toBe("0");
		// None is set in a form that the pattern above does not read.
		const named = [...body("StartPlugin").matchAll(/FindConVar\(/gu)];
		expect(started.size).toBe(named.length);
	});

	test("each one is set back by the plugin or on the next map", () => {
		const next: Server = { cvars: new Map(), plugins: new Set() };
		exec(next, "unload_gamemodes.cfg");
		const left = [...started.keys()].filter(
			(name) => !(stopped.has(name) || next.cvars.has(name))
		);
		expect(left).toEqual([]);
	});

	test("an x1000 map after a slender_ map has spectators and the scramble", () => {
		expect(play(slenderMap).plugins.has(SF2_PLUGIN)).toBe(true);
		const { cvars, plugins } = play(slenderMap, X1000);
		expect(plugins.has(SF2_PLUGIN)).toBe(false);
		expect(cvars.get("mp_allowspectators")).toBe("1");
		expect(cvars.get("mp_scrambleteams_auto")).toBe("1");
	});
});

test("every sf2_ cvar in the Slender map configs exists in the plugin", () => {
	const known = new Set<string>();
	for (const file of readdirSync(SOURCE, { recursive: true })) {
		const rel = String(file);
		if (rel.endsWith(".sp")) {
			for (const m of read(rel).matchAll(/CreateConVar\(\s*"(\w+)"/gu)) {
				known.add(m[1] ?? "");
			}
		}
	}
	expect(known.size).toBeGreaterThan(50);

	const unknown: string[] = [];
	for (const rel of ALL.filter((path) => path.startsWith("slender/"))) {
		const server: Server = { cvars: new Map(), plugins: new Set() };
		exec(server, rel);
		for (const name of server.cvars.keys()) {
			if (name.startsWith("sf2_") && !known.has(name)) {
				unknown.push(`${rel}: ${name}`);
			}
		}
	}
	expect(unknown).toEqual([]);
});
