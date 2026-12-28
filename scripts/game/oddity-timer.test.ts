// Oddities on a timer (titan-supply/oddity_timer.sp, #3711): the weekly "Collect
// ..." contracts and "Find Items in ..." count only oddities that are not
// end-game ones, so the plugin must bring those itself. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** What the weekly contracts ask for, with the model it is. */
const WEEKLY = {
	collect_bell: "bell001",
	collect_gascan: "oilcan0",
	collect_goldingot: "ingot001",
	collect_lantern: "lantern001",
	collect_paintcan: "paint_can00",
	collect_pirate: "mighty_pirate",
	collect_spraycan: "foot_spray_can01",
	collect_table: "table",
	collect_trophybass: "trophy_bass",
};

const QUOTED = /"(?<text>[^"]+)"/gu;

/** The texts of the list that starts at `name`. */
function list(source: string, name: string): string[] {
	const start = source.indexOf(name);
	expect(start).toBeGreaterThan(-1);
	return [
		...source.slice(start, source.indexOf("};", start)).matchAll(QUOTED),
	].map(({ groups }) => groups?.text ?? "");
}

describe("oddities on a timer", () => {
	const oddity = read("titan-supply/oddity.sp");
	const timer = read("titan-supply/oddity_timer.sp");
	const needles = list(oddity, "needles[][]");
	const codes = list(oddity, "codes[][]");
	const models = list(read("titan-supply/globals.sp"), "g_sOddityModels[][]");

	test("every thing a weekly contract asks for can come up", () => {
		expect(codes).toHaveLength(needles.length);
		for (const [code, needle] of Object.entries(WEEKLY)) {
			expect(needles[codes.indexOf(code)]).toBe(needle);
			// The first needle in the model's path decides, as in Oddity_LawCode.
			const own = models.filter(
				(model) => codes[needles.findIndex((n) => model.includes(n))] === code
			);
			expect(own).not.toBeEmpty();
		}
	});

	test("starts with each map and brings oddities that count and that all can collect", () => {
		expect(read("titan-supply.sp")).toContain(
			"OddityTimer_Schedule(ODDITY_FIRST);"
		);
		// oneUse and endGame are both false.
		expect(timer).toContain("2.0, false, false, ODDITY_LIFETIME);");
		expect(timer).toContain("if (Util_IsFarmMode() || Util_IsDodgeball())");
	});

	test("a collected one stays gone until the next round (#3952)", () => {
		const main = read("titan-supply.sp");
		const body = (name: string) => {
			const start = main.indexOf(`public void ${name}(`);
			expect(start).toBeGreaterThan(-1);
			return main.slice(start, main.indexOf("\n}", start));
		};
		expect(body("Event_SupplyRoundStart")).toContain("Oddity_ForgetPicked();");
		expect(body("Event_SupplyRoundEnd")).not.toContain("Oddity_");
		expect(body("OnClientPutInServer")).toContain(
			"Oddity_RestorePicked(client);"
		);
	});

	test("a pair is gone before the next one comes", () => {
		const seconds = (name: string) =>
			Number(new RegExp(`#define ${name} ([\\d.]+)`, "u").exec(timer)?.[1]);
		expect(seconds("ODDITY_LIFETIME")).toBeLessThan(
			seconds("ODDITY_EVERY_MIN")
		);
	});
});
