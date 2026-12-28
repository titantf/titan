// What we say about Slender Fortress against what its servers do: a goal contract is only drawn on a map where it
// can be done, and the packs that docs/game/SLENDER.md names for a boss are packs the plugin loads.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const MISSIONS = "game/tf/addons/sourcemod/scripting/titan-missions";
const SLENDER_MAP =
	"game/tf/addons/sourcemod/scripting/include/titan/slender-map.inc";
const PACKS_CFG = "game/tf/addons/sourcemod/configs/sf2/profiles_packs.cfg";

const COMMENT_LINES = /^\s*\/\/.*$/gm;
const PACK_FILE = /^\s*"file"\s+"([^"]+)"/gm;
const FITS_MAP = /^bool Run_FitsMap\([^)]*\)\n\{\n([\s\S]*?)^\}/m;
const SLENDER_FITS = /^bool SlenderGoal_FitsMap\([^)]*\)\n\{\n([\s\S]*?)^\}/m;
/** The rows of the table of the boss packs. */
const BOSS_TABLE = /^\| Bosses \(.*\n\|[-|]+\n((?:\|.*\n)+)/m;
/** A pack in a row: `pack4`. A name with a star is a group of profiles. */
const PACK_NAME = /`([a-z0-9_]+)`/g;

const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

describe("goal contracts in Slender Fortress", () => {
	test("the draw asks if the map has what the goal needs", () => {
		const body = read(`${MISSIONS}/run.sp`).match(FITS_MAP)?.[1] ?? "";
		expect(body).toContain("!QL_IsSlender() || SlenderGoal_FitsMap(code)");
	});

	test("pages need more than one a round, an escape needs an exit", () => {
		const body = read(`${MISSIONS}/slender.sp`).match(SLENDER_FITS)?.[1] ?? "";
		expect(body).toContain("TitanSlender_GoalCode(code)");
		expect(body).toContain("bool escape = TitanSlender_MapGoals(pages);");
		expect(body).toContain("return pageGoal ? pages > 1 : escape;");
		// What SF2 reads for them (InitializeMapEntities in the fork's sf2.sp): new maps have
		// sf2_gamerules, older ones name their info_targets.
		const map = read(SLENDER_MAP);
		for (const name of [
			"sf2_iMaxPages",
			"sf2_bEscapeToWin",
			"sf2_maxpages_",
			"sf2_logic_escape",
		]) {
			expect(map).toContain(`"${name}"`);
		}
	});
});

describe("docs/game/SLENDER.md", () => {
	test("names only boss packs that the plugin loads", () => {
		const loaded = new Set(
			[...read(PACKS_CFG).replace(COMMENT_LINES, "").matchAll(PACK_FILE)].map(
				(match) => match[1]
			)
		);
		expect(loaded.size).toBeGreaterThan(40);
		const table = read("docs/game/SLENDER.md").match(BOSS_TABLE)?.[1] ?? "";
		const named = [...table.matchAll(PACK_NAME)].map((match) => match[1]);
		expect(named.length).toBeGreaterThan(20);
		expect(named.filter((pack) => !loaded.has(pack))).toEqual([]);
	});
});
