// Attack on Teufort on the MvM servers (#2938): a full setup.sh installs the
// release the servers run and keeps titan's settings. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SHA256 = /^AOT_SHA256=[0-9a-f]{64}$/mu;
const RELEASE =
	/\/releases\/download\/v(\d+)\.(\d+)\.(\d+)\/aot-\1\.\2\.\3\.zip$/mu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-addons.sh");
const pin = read("game/server/plugins/aot/pin.env");

describe("Attack on Teufort release (#2938)", () => {
	test("the release is pinned in one place, 1.5.16 or newer", () => {
		const [, major, minor, patch] = (pin.match(RELEASE) ?? []).map(Number);
		// 1.5.15 has the small search steps that titan once patched in (#2204),
		// 1.5.16 the translations that setup.sh installs.
		expect(major * 10_000 + minor * 100 + patch).toBeGreaterThanOrEqual(10_516);
		expect(pin).toMatch(SHA256);
		expect(setup).not.toContain("AttackonTeufort/AOT/releases");
		expect(setup).toContain("server/plugins/aot/pin.env");
	});

	test("setup.sh installs the release's own plugin and game data", () => {
		expect(setup).toContain(
			'tf2_install "$a/addons/sourcemod/plugins/aot.smx" "$SM/plugins/"'
		);
		expect(setup).toContain(
			'tf2_install "$a/addons/sourcemod/gamedata/aot.games.txt" "$SM/gamedata/"'
		);
		expect(setup).not.toContain("compile-aot");
		expect(existsSync(join(ROOT, "game/scripts/compile-aot.sh"))).toBe(false);
	});

	test("setup.sh installs the texts of every language", () => {
		expect(setup).toContain(
			'"$a"/addons/sourcemod/translations/aot.phrases.txt'
		);
		expect(setup).toContain(
			'"$a"/addons/sourcemod/translations/*/aot.phrases.txt'
		);
	});

	test("the capture settings of AOT#96 are in titan's file", () => {
		const cfg = read("game/custom/mvm/cfg/aot.cfg");
		expect(cfg).toContain('\naot_cp_gate_share_max "0"\n');
		expect(cfg).toContain('\naot_cp_cap_time "4"\n');
		expect(cfg).toContain('\naot_cp_cap_time_max "6"\n');
	});
});
