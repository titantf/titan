// Our build of JSE Tracker (#3540): upstream's 0.3.4 commit with the patch that
// keeps the courses of a Jump map in SQLite, built the same way by CI, setup.sh
// and the plugin releases. Source pins; the build itself is a step of game.yml.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const JSE = "game/server/plugins/jse-tracker";
const IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"jse_tracker"[^}]*\}/mu;
const MYSQL_ONLY =
	/AUTO_INCREMENT|ENGINE=|INSERT IGNORE|UTC_TIMESTAMP|SetCharset|InsertId\)/u;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-addons.sh");
const compile = read("game/scripts/compile-jse-tracker.sh");
const patch = read(`${JSE}/sqlite.patch`).split("\n");
const lines = (sign: "+" | "-") =>
	patch
		.filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
		.map((line) => line.slice(1).trim());

describe("JSE Tracker build (#3540)", () => {
	test("the source is upstream's commit of the version the other jse plugins need", () => {
		const pin = read(`${JSE}/pin.env`);
		expect(pin).toContain(
			"JSE_COMMIT=0c86d3f7fe0828505a1ec8c65de049bd7fa70245\n"
		);
		expect(pin).toContain("JSE_VERSION=0.3.4\n");
	});

	test("it uses the SQLite database every server has, without MySQL's own SQL", () => {
		const added = lines("+");
		expect(added).toContain(
			'SQL_TConnect(DB_Callback_Connect, "storage-local");'
		);
		expect(added.filter((line) => MYSQL_ONLY.test(line))).toEqual([]);
		const count = (list: string[], text: string) =>
			list.filter((line) => line.includes(text)).length;
		const removed = lines("-");
		expect(count(removed, "AUTO_INCREMENT")).toBe(4);
		expect(count(added, "INTEGER PRIMARY KEY AUTOINCREMENT")).toBe(4);
		expect(count(removed, "INSERT IGNORE INTO")).toBe(7);
		expect(count(added, "INSERT OR IGNORE INTO")).toBe(7);
	});

	test("a map the layout site spells another way is found (#6248)", () => {
		expect(lines("-")).toContain(
			"JSONObject hMapData = view_as<JSONObject>(view_as<JSONObject>(hResponse.Data).Get(sMapName));"
		);
		expect(lines("+")).toContain("if (StrEqual(sName, sMapName, false)) {");
	});

	test("our includes go first, the repo's old copies of SourceMod's last", () => {
		expect(compile).toContain(
			'-i"$DIR/include" -i"$SP/include" -i"$INC" \\\n\t-i"$G/tf/addons/sourcemod/scripting/include"'
		);
	});

	test("CI, setup.sh and the plugin releases build it", () => {
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-jse-tracker.sh"
		);
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/compile-jse-tracker.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-jse-tracker.sh" "$SM/spcomp64" "$OUT/jse_tracker.smx"'
		);
		expect(read("game/server/plugin_github.py")).toMatch(IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-jse-tracker.sh"');
	});

	test("it goes where the Jump map config loads it", () => {
		expect(setup).toContain(
			'tf2_install "$x/jse_tracker.smx" "$SM/plugins/disabled/jump/"'
		);
		expect(read("game/custom/hub/map-cfg/jump/jump_.cfg")).toContain(
			"sm plugins load disabled/jump/jse_tracker\n"
		);
	});
});
