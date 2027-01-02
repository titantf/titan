// Attack on Teufort on the MvM servers (#2938): a full setup.sh installs the
// release the servers run and keeps titan's settings. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SHA256 = /^AOT_SHA256=[0-9a-f]{64}$/mu;
const RELEASE =
	/\/releases\/download\/v(\d+)\.(\d+)\.(\d+)\/aot-\1\.\2\.\3\.zip$/mu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-addons.sh");
const pin = read("game/server/plugins/aot/pin.env");
const MARK_SCRIPT = "game/server/plugins/aot/mark-events.sh";
const NOT_AN_EVENT = /\bvote|\bmission starts|\bUsage|!\w/iu;

/** One phrase as the release writes it, with a mark in front of the text or without. */
const phrase = (name: string, code: string, text: string) =>
	`\t"${name}"\n\t{\n\t\t"#format"\t"{1:d}"\n\t\t"${code}"\t"${text}"\n\t}\n`;
const phrases = (code: string, mark: string) =>
	`"Phrases"\n{\n${phrase("Wave %d: destroy every robot.", code, `${mark}Wave {1}`)}${phrase("Most players on RED: %d", code, "RED {1}")}}\n`;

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

	test("setup.sh marks the game events before it installs the texts (#7011)", () => {
		const mark = setup.indexOf(
			'bash "$G/server/plugins/aot/mark-events.sh" "$a/addons/sourcemod/translations"'
		);
		expect(mark).toBeGreaterThan(setup.indexOf('unzip -qo "$A_AOT"'));
		expect(mark).toBeLessThan(
			setup.indexOf('"$a"/addons/sourcemod/translations/aot.phrases.txt')
		);
		const list = read("game/server/plugins/aot/event-phrases.txt")
			.split("\n")
			.filter((line) => line && !line.startsWith("#"));
		expect(list).toContain("A Tank is coming! Health: %d of %d. Players: %d");
		expect(list.filter((line) => NOT_AN_EVENT.test(line))).toEqual([]);
	});

	test("the mark goes into every language, once, and only into game events (#7011)", () => {
		const dir = mkdtempSync(join(tmpdir(), "aot-events-"));
		try {
			mkdirSync(join(dir, "de"));
			const files = [
				["en", join(dir, "aot.phrases.txt")],
				["de", join(dir, "de", "aot.phrases.txt")],
			] as const;
			for (const [code, file] of files) {
				writeFileSync(file, phrases(code, ""));
			}
			for (let run = 0; run < 2; run += 1) {
				const proc = spawnSync("bash", [join(ROOT, MARK_SCRIPT), dir], {
					encoding: "utf8",
				});
				expect(proc.status).toBe(0);
				// The other phrases of the list are not in these files.
				expect(proc.stdout).toContain("has no phrase");
				for (const [code, file] of files) {
					expect(readFileSync(file, "utf8")).toBe(
						phrases(code, "\u0006\u0001")
					);
				}
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("the capture settings of AOT#96 are in titan's file", () => {
		const cfg = read("game/custom/mvm/cfg/aot.cfg");
		expect(cfg).toContain('\naot_cp_gate_share_max "0"\n');
		expect(cfg).toContain('\naot_cp_cap_time "4"\n');
		expect(cfg).toContain('\naot_cp_cap_time_max "6"\n');
	});
});
