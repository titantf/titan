// Our build of Randomizer (#2904): upstream's 1.11.3.282 commit with the patch
// that gives no class a weapon it has no pose for, built the same way by CI,
// setup.sh and the plugin releases. Source pins; the build itself is a step of
// game.yml, the table is tested by tests/test-randomizer-holds.sp.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const RND = "game/server/plugins/randomizer";
const IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"randomizer"[^}]*\}/mu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-addons.sh");
const compile = read("game/scripts/compile-randomizer.sh");

describe("Randomizer build (#2904)", () => {
	test("the source is upstream's commit of the release the configs come from", () => {
		const pin = read(`${RND}/pin.env`);
		expect(pin).toContain(
			"RND_COMMIT=93a6c565464f8100edd502d2b53c01450192970f\n"
		);
		expect(pin).toContain("RND_REVISION=282\n");
		expect(setup).toContain(
			"Randomizer/releases/download/1.11.3.282/Randomizer-1.11.3.282.zip"
		);
	});

	test("both shared picks go through the table", () => {
		const added = read(`${RND}/holds.patch`)
			.split("\n")
			.filter((line) => line.startsWith("+") && !line.startsWith("+++"))
			.map((line) => line.slice(1).trim());
		expect(
			added.filter(
				(line) => line === "Loadout_AddSharedWeapon(eLoadout, eWeapon);"
			)
		).toHaveLength(2);
		expect(added).toContain('#include "randomizer/holds_pure.sp"');
	});

	test("its own includes go before SourceMod's", () => {
		expect(compile).toContain('-i"$DIR/include" -i"$INC"');
		expect(read(`${RND}/include/tf2attributes.inc`)).toContain(
			"native float TF2Attrib_HookValueFloat("
		);
	});

	test("CI, setup.sh and the plugin releases build it", () => {
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-randomizer.sh"
		);
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/compile-randomizer.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-randomizer.sh" "$SM/spcomp64" "$OUT/randomizer.smx"'
		);
		expect(read("game/server/plugin_github.py")).toMatch(IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-randomizer.sh"');
	});

	test("setup.sh installs our build, not the release's", () => {
		expect(setup).toContain(
			'tf2_install "$x/randomizer.smx" "$SM/plugins/disabled/randomizer/"'
		);
		expect(setup).not.toContain("plugins/randomizer.smx");
	});
});
