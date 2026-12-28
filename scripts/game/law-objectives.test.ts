// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once
// The game server leaves out missions, challenges and contract tasks whose
// objective the map does not have (Law_CodeFitsObjective in
// include/titan/law/map.inc); the API filters the mission pool with
// CODE_OBJECTIVES (packages/game-contract/src/law/objectives.ts). Both must
// agree, or a payload map offers "Defend the Bomb" again (titantf/titan#776).
// Source pins: there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CODE_OBJECTIVES } from "../../packages/game-contract/src/law/objectives";

const LAW = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/include/titan/law"
);
const map = readFileSync(join(LAW, "map.inc"), "utf8");
const codes = readFileSync(join(LAW, "codes.inc"), "utf8");

const code = (define: string) => {
	const value = new RegExp(`#define ${define} "([a-z0-9_]+)"`, "u").exec(
		codes
	)?.[1];
	if (!value) {
		throw new Error(`${define} is not in codes.inc`);
	}
	return value;
};

// Each branch of Law_CodeFitsObjective: its codes (StrEqual) or code prefix
// (strncmp) and the objectives it needs.
const body =
	/stock bool Law_CodeFitsObjective\([^)]*\)\s*\{([\s\S]*?)\n\}/u.exec(
		map
	)?.[1] ?? "";
const branches = [
	...body.matchAll(
		/if \(([^\n]+)\)\s*\{\s*strcopy\(needs, sizeof\(needs\), "([^"]+)"\);/gu
	),
].map(([, condition, needs]) => ({
	exact: [...(condition ?? "").matchAll(/StrEqual\(code, (LAW_\w+)\)/gu)].map(
		([, d]) => code(d ?? "")
	),
	needs: (needs ?? "").trim().split(" ").sort(),
	prefixes: [...(condition ?? "").matchAll(/strncmp\(code, (LAW_\w+),/gu)].map(
		([, d]) => code(d ?? "")
	),
}));

const pluginNeeds = (name: string) =>
	branches.find(
		(b) => b.exact.includes(name) || b.prefixes.some((p) => name.startsWith(p))
	)?.needs;

describe("map objectives in the plugin and the API", () => {
	test("the plugin's table was read", () => {
		expect(branches.length).toBeGreaterThanOrEqual(5);
	});

	test("every API code needs the same objectives in the plugin", () => {
		for (const [name, needs] of Object.entries(CODE_OBJECTIVES)) {
			expect({ name, needs: pluginNeeds(name) }).toEqual({
				name,
				needs: [...needs].sort(),
			});
		}
	});

	test("every plugin code is in the API's table", () => {
		for (const b of branches) {
			for (const name of b.exact) {
				expect(Object.keys(CODE_OBJECTIVES)).toContain(name);
			}
			for (const prefix of b.prefixes) {
				expect(Object.keys(CODE_OBJECTIVES)).toContain(prefix);
			}
		}
	});
});

describe("Jump maps", () => {
	const plugins = join(LAW, "../../..");
	const jump = 'Titan_MapStarts("jump_")';
	const functionBody = (file: string, name: string) => {
		const text = readFileSync(join(plugins, file), "utf8");
		const from = text.indexOf(`${name}(`);
		expect(from).toBeGreaterThan(-1);
		return text.slice(from, text.indexOf("\n}", from));
	};

	test("the end of a course is no captured point: a class change sends it again", () => {
		for (const [file, name, count] of [
			[
				"titan-law/objective.sp",
				"void Objective_PointCaptured",
				"LAW_CAPTURE_POINT",
			],
			[
				"titan-economy/stats.sp",
				"void Event_StatsPointCaptured",
				"Progression_Stat",
			],
			[
				"titan-maps/objectives.sp",
				"void Event_ObjectivePoint",
				"Events_Objective",
			],
		] as const) {
			const text = functionBody(file, name);
			expect(text.indexOf(jump)).toBeGreaterThan(-1);
			expect(text.indexOf(jump)).toBeLessThan(text.indexOf(count));
		}
	});

	test("a jump is no payload escort: jse_scoreboard sends that event for each one", () => {
		const text = functionBody(
			"titan-law/objective.sp",
			"void Objective_EscortScore"
		);
		expect(text.indexOf(jump)).toBeGreaterThan(-1);
		expect(text.indexOf(jump)).toBeLessThan(text.indexOf("LAW_ESCORT_SCORE"));
	});

	test("no contract asks for a capture there", () => {
		const text = functionBody(
			"include/titan/law/map.inc",
			"LawMapMode Law_ReadMapMode"
		);
		expect(text).toContain(jump);
		expect(text.indexOf(jump)).toBeLessThan(text.indexOf("aot_objective"));
		expect(pluginNeeds("capture_point")).not.toContain("none");
	});
});
