// Where the jackpot's text is on the screen (docs/game/HUD.md). On the Idle
// server the strange display has the left edge down to the middle, so the text
// is centred at the top there, over the news. Source pins: there is no
// SourcePawn VM in CI. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const SCRIPTING = join(GAME, "tf", "addons", "sourcemod", "scripting");
const read = (...path: string[]) => readFileSync(join(...path), "utf8");
const jackpot = read(SCRIPTING, "titan-casino", "jackpot.sp");
const heights = read(SCRIPTING, "include", "titan", "common", "hudplace.inc");
const strange = read(
	GAME,
	"server",
	"plugins",
	"achievement_strange",
	"strange_hud.sp"
);

/** One line of HUD text, as a part of the height (docs/game/HUD.md). */
const LINE = 0.037;
const DRAWN =
	/SetHudTextParams\((?<x>[^,]+), (?<y>[^,]+),[^;]*;\s*ShowSyncHudText\(i, s_hHud, "(?<text>[^"]*)"/gu;
const IDLE =
	/if \(idle\)\s*\{(?:\s*\/\/[^\n]*)*\s*SetHudTextParams\(-1\.0, TITAN_HUD_TOP_Y,[\s\S]*?continue;/u;

function define(source: string, name: string): number {
	const match = new RegExp(`^#define ${name}\\s+([0-9.]+)`, "mu").exec(source);
	if (!match?.[1]) {
		throw new Error(`no #define ${name}`);
	}
	return Number(match[1]);
}

describe("the jackpot's place on the screen", () => {
	const drawn = [...jackpot.matchAll(DRAWN)].map(({ groups }) => ({
		lines: (groups?.text ?? "").split("\\n").length,
		x: groups?.x,
		y: groups?.y,
	}));

	test("the Idle server has it at the top, the others on the left", () => {
		expect(drawn).toEqual([
			{ lines: 3, x: "-1.0", y: "TITAN_HUD_TOP_Y" },
			{ lines: 4, x: "0.02", y: "-1.0" },
		]);
		expect(jackpot).toContain("bool idle = Casino_IsIdleServer();");
		expect(jackpot).toMatch(IDLE);
	});

	test("on the Idle server it is off the left edge and over the news", () => {
		expect(define(strange, "STRANGE_X")).toBeLessThan(0.1);
		const end = define(heights, "TITAN_HUD_TOP_Y") + 3 * LINE;
		expect(end).toBeLessThan(define(heights, "TITAN_HUD_NEWS_Y"));
	});
});
