// The custom weapons of titan-tf2loadout (#886): the files of
// titantf/Custom-Weapons at one pinned commit, the same way for setup.sh, the
// plugin releases and the test on a server. Off by default. Source pins; the
// weapons themselves are tested in tests/test-titan-custom-weapons.sp.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const LOADOUT = "game/tf/addons/sourcemod/scripting/titan-tf2loadout";
const PIN = /^CUSTOM_WEAPONS_COMMIT=[0-9a-f]{40}$/mu;
const OFF = /CreateConVar\("titan_custom_weapons", "0",/u;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

describe("custom weapons (#886)", () => {
	test("the files come from one full commit of our repo", () => {
		const pin = read("game/server/plugins/custom-weapons/fork.env");
		expect(pin).toContain(
			"CUSTOM_WEAPONS_REPO=https://github.com/titantf/Custom-Weapons.git\n"
		);
		expect(pin).toMatch(PIN);
	});

	test("setup.sh, the plugin releases and the test fetch them the same way", () => {
		for (const file of [
			"game/server/setup-addons.sh",
			"game/scripts/plugin-release.sh",
			"game/tests/custom-weapons.sh",
		]) {
			expect(read(file)).toContain("/scripts/fetch-custom-weapons.sh");
		}
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/fetch-custom-weapons.sh"
		);
	});

	test("they land in the folder the plugin reads", () => {
		const folder = "configs/titan/custom-weapons";
		for (const file of [
			`${LOADOUT}/custom.sp`,
			"game/server/setup-addons.sh",
			"game/scripts/plugin-release.sh",
			"game/server/plugin_github.py",
			"game/server/plugin-pull.py",
		]) {
			expect(read(file)).toContain(folder);
		}
	});

	test("they are off by default, and go in before the TF2 loadout", () => {
		expect(read(`${LOADOUT}/custom.sp`)).toMatch(OFF);
		const plan = read(`${LOADOUT}/plan.sp`);
		const custom = plan.indexOf("int slots = Custom_Plan(");
		expect(custom).toBeGreaterThan(-1);
		expect(custom).toBeLessThan(plan.indexOf("Worn_Count(client)"));
		// The TF2 loadout leaves a slot alone that has one.
		expect(plan).toContain("(open & ~slots & (1 << slot)) != 0");
	});
});
