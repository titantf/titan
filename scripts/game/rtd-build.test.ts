// Our build of Roll the Dice (#1813): upstream's 2.5.5 commit with a compiler
// patch and the fixes of eight perks, built the same way by CI, setup.sh and the
// plugin releases. Source pins; the build itself is a step of game.yml.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const RTD = "game/server/plugins/rtd";
const SM112 = [
	"sm112-core.patch",
	"sm112-perks-a-h.patch",
	"sm112-perks-i-z.patch",
];
const ADDED = /^\+(?!\+\+)/u;
const REMOVED = /^-(?!--)/u;
const CONVAR = /CreateConVar|ConsoleCmd\(/u;
const MARKED = /^RTDPrint(?:AllExcept)?\(client, EVENT_MARK \.\.\. "/u;
const RTD_IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"rtd"[^}]*\}/mu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");
const changed = (patch: string, side: RegExp) =>
	patch
		.split("\n")
		.filter((line) => side.test(line))
		.map((line) => line.slice(1).trim());

const setup = read("game/server/setup-addons.sh");
const fetchScript = read("game/scripts/fetch-rtd.sh");
const compileScript = read("game/scripts/compile-rtd.sh");

describe("Roll the Dice build (#1813)", () => {
	test("Pumpkin Trail stops when its player is not in the game", () => {
		const added = changed(read(`${RTD}/pumpkintrail.patch`), ADDED);
		// IsPlayerAlive throws for a player on a map change, and a repeating
		// timer that throws is called again.
		expect(added).toContain(
			"if (iLeftIndex <= 0 || !client || !IsClientInGame(client) || !IsPlayerAlive(client))"
		);
		expect(
			added.some((line) => line.startsWith("if (IsValidClient(client))"))
		).toBe(true);
	});

	test("PowerPlay ends for a player who has an outline already (#6531)", () => {
		const patch = read(`${RTD}/faults.patch`);
		// AttachGlow makes no second outline and the perk returns there, so
		// it has to be marked as on before that.
		expect(patch.indexOf("+\tg_eInGodmode.Set(client);")).toBeGreaterThan(-1);
		expect(patch.indexOf("+\tg_eInGodmode.Set(client);")).toBeLessThan(
			patch.indexOf(" \tint iGlow = AttachGlow(client);")
		);
		expect(changed(patch, REMOVED)).toContain("g_eInGodmode.Set(client);");
	});

	test("the lines of a roll are marked as events, answers are not (#7011)", () => {
		const patch = read(`${RTD}/events.patch`);
		const added = changed(patch, ADDED);
		const marked = added.filter((line) => line.startsWith("RTDPrint"));
		expect(marked).toHaveLength(15);
		for (const line of marked) {
			expect(line).toMatch(MARKED);
		}
		// Without the mark every line is what it was.
		expect(marked.map((line) => line.replace("EVENT_MARK ... ", ""))).toEqual(
			changed(patch, REMOVED)
		);
		const text = added.join("\n");
		// That the perk ended, and that its player died or left.
		expect(text).toContain("sReasonSelf");
		expect(text).toContain("sReasonOthers");
		expect(text).not.toContain("RTD2_Cant_Roll");
		expect(text).not.toContain("RTD2_Ad");
	});

	test("the source is upstream's 2.5.5 commit", () => {
		const pin = read(`${RTD}/fork.env`);
		expect(pin).toContain("RTD_REPO=https://github.com/Phil25/RTD.git\n");
		expect(pin).toContain(
			"RTD_COMMIT=26aba4fc19b7390fd1e4a8b341bb25abfae4e068\n"
		);
		for (const patch of [
			...SM112,
			"pumpkintrail.patch",
			"faults.patch",
			"events.patch",
		]) {
			expect(fetchScript).toContain(`"$DIR/${patch}"`);
		}
		// GPL-3.0: the licence comes with the source.
		expect(fetchScript).toContain("FETCH_HEAD LICENSE");
	});

	test("the compiler patch adds and removes no convar or command", () => {
		const patch = SM112.map((name) => read(`${RTD}/${name}`)).join("\n");
		for (const side of [ADDED, REMOVED]) {
			const lines = changed(patch, side);
			expect(lines.length).toBeGreaterThan(0);
			expect(lines.filter((line) => CONVAR.test(line))).toEqual([]);
		}
	});

	test("the optional plugins RTD knows are there for the compiler", () => {
		// #tryinclude says nothing when one is missing.
		expect(readdirSync(join(ROOT, RTD, "include")).sort()).toEqual([
			"friendly.inc",
			"friendlysimple.inc",
			"updater.inc",
		]);
		for (const [name, native] of [
			["friendly", "TF2Friendly_IsFriendly"],
			["friendlysimple", "FriendlySimple_IsFriendly"],
			["updater", "Updater_AddPlugin"],
		] as const) {
			const include = read(`${RTD}/include/${name}.inc`);
			expect(include).toContain(`#define _${name}_included`);
			expect(include).toContain(`MarkNativeAsOptional("${native}");`);
		}
		expect(compileScript).toContain(
			"for i in updater friendly friendlysimple; do"
		);
		expect(compileScript).toContain('-i"$KEPT"');
	});

	test("CI, setup.sh and the plugin releases build it", () => {
		expect(compileScript).toContain('bash "$G/scripts/fetch-rtd.sh"');
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-rtd.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-rtd.sh" "$SM/spcomp64" "$OUT/rtd.smx"'
		);
		const release = read(".github/workflows/plugin-release.yml");
		expect(release).toContain("- game/scripts/compile-rtd.sh");
		expect(release).toContain("- game/scripts/fetch-rtd.sh");
		expect(read("game/server/plugin_github.py")).toMatch(RTD_IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-rtd.sh"');
		expect(setup).not.toContain("Phil25/RTD/releases");
	});

	test("setup.sh still installs it in plugins/disabled, with perks, phrases and convars", () => {
		for (const line of [
			'tf2_install "$BUILD/rtd/plugins/rtd.smx" "$SM/plugins/disabled/"',
			'tf2_install "$BUILD/rtd/configs/rtd2_perks.default.cfg" "$SM/configs/"',
			'tf2_install "$BUILD"/rtd/translations/rtd2*.phrases.txt "$SM/translations/"',
			'tf2_install "$G/custom/hub/cfg/plugin.rtd.cfg" "$TF/cfg/sourcemod/"',
		]) {
			expect(setup).toContain(line);
		}
	});

	test("x1000 and Idle servers get it (#1816)", () => {
		expect(setup).toContain(
			`if [[ $TITAN_MODE == x1000 || \${TITAN_IDLE:-0} == 1 ]]; then
		bash "$G/scripts/fetch-rtd.sh"`
		);
	});
});
