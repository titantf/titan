// Our build of Freak Fortress 2's main plugin (#5209): upstream's 1.3.319 commit
// with the patch that lets a round start respawn nobody twice, built the same
// way by CI, setup.sh, the plugin releases and the tests that play the mode.
// Source pins; the build itself is a step of game.yml. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const FF2 = "game/server/plugins/freakfortress";
const IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"freak_fortress_2"[^}]*\}/mu;
const NEEDED = /include\/\{([^}]+)\}\.inc/gu;
const RELEASE = /Freak-Fortress-2-Rewrite\/releases\/download\/1\.3\.(\d+)/gu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-ff2.sh");
const compile = read("game/scripts/compile-ff2.sh");
const pin = read(`${FF2}/pin.env`);
const patch = read(`${FF2}/respawn.patch`).split("\n");
const lines = (sign: "+" | "-") =>
	patch
		.filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
		.map((line) => line.slice(1).trim());

describe("Freak Fortress 2 build (#5209)", () => {
	test("the source is upstream's commit of the release the servers have", () => {
		expect(pin).toContain(
			"FF2_COMMIT=f60b75d23f6b28d4c70c4bdec931e00c33a35b3c\n"
		);
		for (const file of [
			read("game/server/setup-addons.sh"),
			read("game/tests/ff2-server.sh"),
		]) {
			const releases = [...file.matchAll(RELEASE)].map((match) => match[1]);
			expect(releases.length).toBeGreaterThan(0);
			for (const release of releases) {
				expect(pin).toContain(`FF2_REVISION=${release}\n`);
			}
		}
	});

	test("the patch only leaves out who is on the right team already", () => {
		expect(lines("-")).toEqual([]);
		expect(lines("+").filter((line) => line.startsWith("if("))).toEqual([
			"if(GetClientTeam(players[b]) == MercTeam)",
			"if(GetClientTeam(players[i]) == MercTeam)",
		]);
	});

	test("ff2_version stays the release's, or FF2 writes its config anew", () => {
		expect(compile).toContain('\\1\\"$REVISION\\"/');
		expect(compile).toContain('PLUGIN_VERSION_REVISION,/\\1\\"$BUILD\\",/');
	});

	test("every include upstream builds against is there", () => {
		const [ours, randomizers] = [...compile.matchAll(NEEDED)].map(
			(match) => match[1]?.split(",") ?? []
		);
		expect(ours).toHaveLength(11);
		expect(randomizers).toEqual(["tf2attributes", "tf_econ_data"]);
		for (const name of ours ?? []) {
			expect(read(`${FF2}/include/${name}.inc`)).not.toBe("");
		}
	});

	test("CI, setup.sh, the plugin releases and the tests build it", () => {
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-ff2.sh"
		);
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/compile-ff2.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-ff2.sh" "$SM/spcomp64" "$OUT/freak_fortress_2.smx"'
		);
		expect(read("game/server/plugin_github.py")).toMatch(IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-ff2.sh"');
		expect(read("game/server/setup-addons.sh")).toContain(
			'. "$G/server/setup-ff2.sh"'
		);
		expect(read("game/tests/ff2-server.sh")).toContain(
			"game/scripts/compile-ff2.sh"
		);
	});

	test("it goes over the release's, where the map config loads it", () => {
		const release = setup.indexOf(
			'tf2_install "$p"/plugins/*.smx "$d/freakfortress/"'
		);
		const ours = setup.indexOf(
			'tf2_install "$f/freak_fortress_2.smx" "$d/freakfortress/"'
		);
		expect(release).toBeGreaterThan(-1);
		expect(ours).toBeGreaterThan(release);
		expect(read("game/custom/hub/map-cfg/freakfortress/vsh_.cfg")).toContain(
			"sm plugins load disabled/freakfortress/freak_fortress_2\n"
		);
	});
});
