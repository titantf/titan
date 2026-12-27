// Game mode files of titan-modes (`bun run game:test`): the generated website
// list stays in step with configs/titan/modes, and the reader refuses what the
// plugin would log as an error.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT, renderGameModes } from "./gen-modes";
import { MODES_DIR, parseMode, parseSets, readGameModes } from "./modes-ini";

const all = readGameModes(ROOT);

describe("generated files", () => {
	for (const [path, text] of Object.entries(renderGameModes(all))) {
		test(`${path} is up to date (bun run game:modes)`, () => {
			const have = readFileSync(join(ROOT, path), "utf8").replaceAll(
				"\r\n",
				"\n"
			);
			expect(have).toBe(text);
		});
	}
});

/** `sm_servertype "Zombie Mod"`: the mode a map's config starts. */
const SERVERTYPE_RE = /^\s*(?:sm_cvar\s+)?sm_servertype\s+"([^"]+)"/gmu;

const LAW_CODE_RE =
	/^#define LAW_\w+ "([^"]+)"|^\/\/ law-(?:dynamic|dead): (.+)$/gm;

describe("mode files", () => {
	test("the modes contracts need are there, with their own objectives", () => {
		const byId = new Map(all.modes.map((m) => [m.id, m]));
		for (const id of ["mvm", "freakfortress", "dodgeball", "tf2ware"]) {
			expect(byId.has(id)).toBe(true);
		}
		const codes = (id: string) =>
			byId.get(id)?.objectives.map((o) => o.code) ?? [];
		expect(codes("freakfortress")).toContain("ff2_boss_damage");
		expect(codes("dodgeball")).toContain("db_kill_fast");
		expect(codes("tf2ware")).toContain("ware_win_minigame");
		expect(codes("boss-fight")).toContain("boss_win");
	});

	test("a map config starts every mode, so contracts name only modes that run (#2910)", () => {
		const custom = join(ROOT, "game/custom");
		const started = new Set(
			readdirSync(custom, { encoding: "utf8", recursive: true })
				.filter((file) => file.endsWith(".cfg"))
				.flatMap((file) => [
					...readFileSync(join(custom, file), "utf8").matchAll(SERVERTYPE_RE),
				])
				.map((found) => found[1]?.toLowerCase())
		);
		const names = all.modes.map((mode) => mode.name);
		expect(names.filter((name) => !started.has(name.toLowerCase()))).toEqual(
			[]
		);
	});

	test("outlive counts only where a dead player stays dead (#1491)", () => {
		expect(all.sets.lastlife).toEqual(["outlive"]);
		const others = Object.entries(all.sets).filter(([k]) => k !== "lastlife");
		expect(others.flatMap(([, codes]) => codes)).not.toContain("outlive");
		const modes = all.modes
			.filter((m) => m.sets.includes("lastlife"))
			.map((m) => m.id);
		for (const id of ["class-wars", "deathrun", "dodgeball", "freakfortress"]) {
			expect(modes).toContain(id);
		}
		for (const id of ["mvm", "machine-attacks", "deathmatch", "x1000"]) {
			expect(modes).not.toContain(id);
		}
		// The plugin keeps the `sets` line in 128 cells (ModeDef.sets).
		for (const mode of all.modes) {
			expect(mode.sets.join(" ").length).toBeLessThan(128);
		}
	});

	test("every source names who gets the objective", () => {
		for (const mode of all.modes) {
			for (const o of mode.objectives) {
				expect(o.sources.length).toBeGreaterThan(0);
			}
		}
	});

	test("no objective takes a code that another titan plugin counts", () => {
		const dir = join(ROOT, "game/tf/addons/sourcemod/scripting");
		const files = readdirSync(dir, { recursive: true, encoding: "utf8" })
			.map((f) => f.replaceAll("\\", "/"))
			.filter((f) => f.startsWith("titan-") && f.endsWith(".sp"));
		const own = all.modes.flatMap((m) => m.objectives.map((o) => o.code));
		for (const file of files) {
			const text = readFileSync(join(dir, file), "utf8");
			expect(own.filter((code) => text.includes(`"${code}"`))).toEqual([]);
		}
		// The standard codes are constants (LAW_*), or built from a prefix.
		const standard = readFileSync(
			join(dir, "include/titan/law/codes.inc"),
			"utf8"
		);
		const taken = new Set(
			[...standard.matchAll(LAW_CODE_RE)].flatMap((m) =>
				(m[1] ?? m[2] ?? "").split(" ")
			)
		);
		expect(taken.size).toBeGreaterThan(150);
		expect(own.filter((code) => taken.has(code))).toEqual([]);
	});

	test("a code must start with a letter", () => {
		for (const code of ["1_a", "__proto__"]) {
			expect(() =>
				parseMode(
					"x",
					`name = X\n[objective ${code}]\nlabel = A\ndescription = B\n`
				)
			).toThrow("starts with a letter");
		}
	});

	test("an output names its entity's class and the output (#1977)", () => {
		const mode = (output: string) =>
			`name = X\n[objective x_a]\nlabel = A\ndescription = B\noutput = ${output} who=all if=name=dead\n`;
		expect(
			parseMode("x", mode("logic_relay.OnTrigger")).objectives[0]?.sources
		).toEqual([{ kind: "output", name: "logic_relay.OnTrigger" }]);
		expect(() => parseMode("x", mode("logic_relay"))).toThrow("<Output>");
	});

	test("a finish counts once a map for each course (#1977)", () => {
		const mode = (once: string) =>
			`name = X\n[objective x_a]\nlabel = A\ndescription = B\nevent = controlpoint_starttouch who=client:player ${once}\n`;
		expect(
			parseMode("x", mode("once=area")).objectives[0]?.sources
		).toHaveLength(1);
		expect(() => parseMode("x", mode("once="))).toThrow("once=");
		// Whoever stands at the end of a course would collect it for ever.
		for (const id of ["jump", "bunny-hop", "slide", "combat-surf"]) {
			const text = readFileSync(join(ROOT, MODES_DIR, `${id}.ini`), "utf8");
			const sources = text.match(/^(?:event|output) = .+$/gm) ?? [];
			expect(sources.length).toBeGreaterThan(0);
			expect(sources.filter((line) => !line.includes(" once="))).toEqual([]);
		}
	});

	test("a bad line is refused", () => {
		expect(() => parseMode("x", "name = X\n[detect]\nmaps = a_\n")).toThrow(
			"unknown key"
		);
		expect(() =>
			parseMode(
				"x",
				"name = X\n[objective x_a]\nlabel = A\ndescription = B\nevent = player_death\n"
			)
		).toThrow("who=");
		expect(() => parseMode("x", "[detect]\nmap = a_\n")).toThrow("no name");
		expect(() => parseSets("[other]\na = b\n")).toThrow("[sets]");
	});
});
