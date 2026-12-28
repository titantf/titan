// Sandbox maps: who answers TF2Sandbox-AIO's /g (issue #3796) and the commands that Titan has too.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lines, play, tokens } from "./map-cfg-loader";

const AIO = "disabled/sandbox/TF2Sandbox-AIO";
const GIVE_WEAPON = "disabled/tf2items_giveweapon";
const LIMITS = "disabled/sandbox-limits";

const at = (rel: string, cmd: string) => {
	const line = lines(rel).findIndex((l) => tokens(l.trim()).join(" ") === cmd);
	expect(line).toBeGreaterThanOrEqual(0);
	return line;
};

describe("hub map-cfg: /g gives the physics gun (issue #3796)", () => {
	test("sandbox-limits loads before TF2Sandbox-AIO and unloads after it", () => {
		const load = "sandbox/gm_.cfg";
		expect(at(load, `sm plugins load ${LIMITS}`)).toBeLessThan(
			at(load, `sm plugins load ${AIO}`)
		);
		const unload = "unload_gamemodes.cfg";
		expect(at(unload, `sm plugins unload ${LIMITS}`)).toBeGreaterThan(
			at(unload, `sm plugins unload ${AIO}`)
		);
	});

	test("Sandbox maps run without tf2items_giveweapon, also after a map with it", () => {
		const other = "rp_oviscity_xmas";
		expect(play(other).plugins.has(GIVE_WEAPON)).toBe(true);
		const s = play(other, "gm_worldwide_tf2_v2");
		expect(s.plugins.has(GIVE_WEAPON)).toBe(false);
		expect(s.plugins.has(LIMITS)).toBe(true);
	});
});

describe("sandbox-limits: Sandbox's own commands reach Sandbox alone", () => {
	const source = readFileSync(
		join(import.meta.dir, "../../game/server/plugins/sandbox-limits.sp"),
		"utf8"
	).replaceAll("\r\n", "\n");

	test("each shared command names its plugin of gm_.cfg", () => {
		const table = [
			...source.matchAll(/\{ "(sm_\w+)", (SANDBOX_\w+), "Command_\w+" \}/gu),
		];
		expect(table.map((row) => row[1])).toEqual([
			"sm_fly",
			"sm_god",
			"sm_move",
			"sm_r",
			"sm_ss",
		]);
		for (const [, , name] of table) {
			const file = source.match(
				new RegExp(`#define ${name}\\s+"(.+)\\.smx"`, "u")
			)?.[1];
			at("sandbox/gm_.cfg", `sm plugins load ${file}`);
		}
	});

	test("Titan's handler does not run after Sandbox's", () => {
		const start = source.indexOf("public Action Listen_Shared(");
		expect(start).toBeGreaterThan(-1);
		expect(source.slice(start, source.indexOf("\n}\n", start))).toContain(
			"Call_Finish();\n\t\treturn Plugin_Stop;"
		);
	});
});
