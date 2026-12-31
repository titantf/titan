// The team a run counts for (#1443): titan-mvm counts it each second and sends
// it with both events. Source pins; the arithmetic is tested in
// tests/test-titan-mvm-wave-team.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MVM = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting/titan-mvm"
);
const read = (name: string) =>
	readFileSync(join(MVM, `${name}.sp`), "utf8").replaceAll("\r\n", "\n");

describe("the team of a run", () => {
	test("is counted while a wave is fought", () => {
		expect(read("wave-afk")).toContain(
			"if (g_bWaveActive && !s_bAwayLost)\n\t{\n\t\tWaveTeam_Second();"
		);
		expect(read("rating")).toContain("WaveTeam_OnWaveWon();");
	});

	test("is sent with a wave and with a mission", () => {
		const sent = read("novus").split(
			'payload.SetInt("teamSize", Rating_Team());'
		);
		expect(sent).toHaveLength(3);
	});

	test("starts again with a new run, on any wave", () => {
		expect(read("novus")).toContain("Rating_OnWaveStart(wave, newRun);");
		expect(read("wave-team")).toContain("if (wave <= 1 || newRun)");
	});

	test("is forgotten when a mission loads or starts over, not for a jump", () => {
		const times = read("times");
		const start = times.indexOf("public void Times_OnReset(");
		expect(start).toBeGreaterThan(0);
		expect(times.slice(start, times.indexOf("\n}", start))).toContain(
			"if (!jump)\n\t{\n\t\ts_bTimesNext = s_bTimesDone;\n\t\tWaveTeam_Forget();"
		);
	});

	test("a finished run is over for the setup of the next one", () => {
		const times = read("times");
		expect(times).toContain("return s_bTimesDone && !s_bTimesNext;");
		expect(times).toContain("!g_bWaveActive && !Times_Finished();");
	});
});

test("a wave counts for Phantom Siege on the side the players are on (#4648)", () => {
	const source = readFileSync(
		join(MVM, "../titan-economy/breakthroughs.sp"),
		"utf8"
	);
	const start = source.indexOf("static void Breakthroughs_WaveEnd(");
	expect(start).toBeGreaterThan(0);
	const end = source.slice(start, source.indexOf("\n}", start));
	expect(end).toContain("int side = Titan_HumanTeam();");
	expect(end).not.toContain("TFTeam_Red");
});
