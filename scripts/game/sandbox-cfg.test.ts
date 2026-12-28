// Sandbox maps: who answers TF2Sandbox-AIO's /g (issue #3796). `bun run game:test`.
import { describe, expect, test } from "bun:test";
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
