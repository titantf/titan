// default-dance and smugdance (#916): the files each plugin puts in the download table, the files setup-addons.sh
// installs into tf/ (game/server/dances.sha256, the Titan Core pack's) and the plugins setup.sh builds stay in step.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const QUOTED = /"([^"]*)"/g;
const SHA_LINE =
	/^([0-9a-f]{64}) {2}((?:models|materials|sound)\/[A-Za-z0-9_./-]+)$/;
const MUSIC = /#define DANCE_MUSIC\s+"([^"]+)"/;
const BUILT = /for p in [^;]*\bdefault-dance smugdance\b[^;]*; do/;

function stringArray(source: string, name: string): string[] {
	const block = source.match(new RegExp(`${name}\\[\\]\\[\\] = \\{([^}]*)\\}`));
	if (!block?.[1]) {
		throw new Error(`${name} not found`);
	}
	return [...block[1].matchAll(QUOTED)].map((m) => m[1] ?? "");
}

const LINES = read("game/server/dances.sha256")
	.split("\n")
	.filter((line) => line !== "" && !line.startsWith("#"));
const PINNED = LINES.map((line) => line.match(SHA_LINE)?.[2] ?? line);
const DEFAULT = read("game/server/plugins/default-dance.sp");
const SMUG = read("game/server/plugins/smugdance.sp");

describe("dance plugin files (#916)", () => {
	test("every dances.sha256 line is a sha256 and a path under models, materials or sound", () => {
		expect(LINES.length).toBeGreaterThan(0);
		for (const line of LINES) {
			expect(line).toMatch(SHA_LINE);
		}
	});

	test("Default Dance downloads exactly its pinned files", () => {
		const classes = stringArray(DEFAULT, "g_ClassName").filter(Boolean);
		const kinds = stringArray(DEFAULT, "g_ModelFiles");
		const music = DEFAULT.match(MUSIC)?.[1];
		expect(classes).toHaveLength(9);
		const files = [
			...classes.flatMap((c) => kinds.map((k) => `models/tf2_fdd/${c}.${k}`)),
			`sound/${music}`,
		];
		expect(files.sort()).toEqual(
			PINNED.filter((p) => p.includes("tf2_fdd/")).sort()
		);
	});

	test("Smug dance downloads exactly its pinned files", () => {
		const files = stringArray(SMUG, "g_Files");
		expect(files.sort()).toEqual(
			PINNED.filter((p) => !p.includes("tf2_fdd/")).sort()
		);
		expect(SMUG).toContain("AddFileToDownloadsTable(g_Files[i]);");
	});

	test("setup.sh builds both, setup-addons.sh installs their files, plugin-pull may update them", () => {
		expect(read("game/server/setup.sh")).toMatch(BUILT);
		const addons = read("game/server/setup-addons.sh");
		expect(addons).toContain("addons_dances fetch");
		expect(addons).toContain("addons_dances install");
		const repos = read("game/server/plugin_github.py");
		expect(repos).toContain('"default-dance"');
		expect(repos).toContain('"smugdance"');
	});
});
