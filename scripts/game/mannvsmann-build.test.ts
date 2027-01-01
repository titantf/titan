// Our build of MannVsMann (#6331): upstream's 1.22.6 commit with the patches
// that end the script error for a sound of a player who is gone and give revive
// markers a model players have (#6686), built the same way
// by CI, setup.sh and the plugin releases. Source pins; the build itself is a
// step of game.yml.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const MVM = "game/server/plugins/mannvsmann";
const IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"mannvsmann"[^}]*\}/mu;
const CHANGED = /^[+-](?![+-])/u;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-addons.sh");

describe("MannVsMann build (#6331)", () => {
	test("the source is upstream's commit of the release the phrases come from", () => {
		const pin = read(`${MVM}/pin.env`);
		expect(pin).toContain(
			"MVM_COMMIT=80b280b04d27fd4892410b3abd0446b17caffec9\n"
		);
		expect(pin).toContain("MVM_VERSION=1.22.6\n");
		expect(setup).toContain(
			"MannVsMann/releases/download/1.22.6/MannVsMann.zip"
		);
	});

	test("the patch changes one line: sounds of players are left alone", () => {
		const changed = read(`${MVM}/sound.patch`)
			.split("\n")
			.filter((line) => CHANGED.test(line));
		expect(changed).toEqual([
			"-	if (IsValidEntity(entity))",
			"+	if (entity > MaxClients && IsValidEntity(entity))",
		]);
	});

	test("a revive marker keeps the game's own model (#6686)", () => {
		const changed = read(`${MVM}/marker.patch`)
			.split("\n")
			.filter((line) => CHANGED.test(line));
		expect(changed.filter((line) => line.startsWith("+"))).toEqual([]);
		expect(
			changed.filter((line) => line.includes("MARKER_MODEL_TEAMCOLOR"))
		).toHaveLength(2);
		expect(read("game/scripts/compile-mannvsmann.sh")).toContain(
			"for name in sound marker; do"
		);
	});

	test("CI, setup.sh and the plugin releases build it", () => {
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-mannvsmann.sh"
		);
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/compile-mannvsmann.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-mannvsmann.sh" "$SM/spcomp64" "$OUT/mannvsmann.smx"'
		);
		expect(read("game/server/plugin_github.py")).toMatch(IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-mannvsmann.sh"');
	});

	test("setup.sh installs our build, not the release's", () => {
		expect(setup).toContain(
			'tf2_install "$x/mannvsmann.smx" "$SM/plugins/disabled/mannvsmann/"'
		);
		expect(setup).not.toContain("plugins/mannvsmann.smx");
	});
});
