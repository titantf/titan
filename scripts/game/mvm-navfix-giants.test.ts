// Giants keep out of the ways that are too low for them: Citytower's tunnel
// (titantf/titan#4581), 5Gorge's side ways out of the robot spawn (#5095) and the
// doorway on Adventure of 30 Wave episode 5 (#6325). Source pins of
// titan-mvm/navfix-giants.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const navfix = read("titan-mvm/navfix.sp");
const doors = read("titan-mvm/navfix-doors.sp");
const giants = read("titan-mvm/navfix-giants.sp");

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

const GIANT_OVER_30WAVE = /NAVFIX_GIANT_OVER_30WAVE ([\d.]+) /;
const BOMB_TAG = /NAVFIX_GIANT_BOMB_TAG "\w*bomb_carrier"/;

describe("MvM giants and low ways", () => {
	test("Citytower's giants keep out of the low tunnel, with the bomb too (#4581)", () => {
		expect(navfix).toContain('#include "titan-mvm/navfix-giants.sp"');
		expect(body(navfix, "void NavFix_OnMapStart(")).toContain(
			"NavFix_GiantsOnMapStart();"
		);
		expect(body(doors, "void NavFix_OnMapInit(")).toContain(
			"NavFix_GiantsOnMapInit(map);"
		);
		// TF2 shows a robot with the bomb only tags with this word in them.
		expect(giants).toMatch(BOMB_TAG);
		expect(giants).toContain("#define NAVFIX_GIANT_OVER 1.5 ");
		expect(body(giants, "public Action Timer_NavFixGiants(")).toContain(
			'"m_flModelScale") <= g_flNavFixGiantOver'
		);
	});

	test("5Gorge's giants keep out of the low side ways of the robot spawn (#5095)", () => {
		expect(body(giants, "void NavFix_GiantsOnMapInit(")).toContain(
			"NavFix_Giants5Gorge();"
		);
		const own = body(giants, "static void NavFix_Giants5Gorge(");
		expect(own).toContain('avoid.Append("classname", "func_nav_avoid");');
		expect(own).toContain('avoid.Append("tags", NAVFIX_GIANT_BOMB_TAG);');
		// Another version of the map without that trigger stays as it is.
		expect(own).toContain("if (model[0] != '*')");
		expect(body(giants, "void NavFix_GiantsOnMapStart(")).toContain(
			"Mvm_MapContains(NAVFIX_GIANT_MAP_5GORGE)"
		);
	});

	test("Adventure of 30 Wave episode 5 keeps its giants out of the low doorway (#6325)", () => {
		expect(body(giants, "void NavFix_GiantsOnMapInit(")).toContain(
			"NavFix_Giants30Wave();"
		);
		const own = body(giants, "static void NavFix_Giants30Wave(");
		expect(own).toContain("StrEqual(value, NAVFIX_30WAVE_DOOR)");
		expect(own).toContain('avoid.Append("tags", NAVFIX_GIANT_BOMB_TAG);');
		// The map picks its own areas by their name, ours stays on.
		expect(own).not.toContain('"targetname"');
		// Another version of the map stays as it is.
		expect(own).toContain("if (model[0] != '*')");
		// The doorway is 120 units high, a robot of size 1 is 82: size 1.5 does not fit.
		const over = Number(GIANT_OVER_30WAVE.exec(giants)?.[1]);
		expect(over * 82).toBeLessThanOrEqual(120);
		expect(over).toBeLessThan(1.5);
		expect(body(giants, "void NavFix_GiantsOnMapStart(")).toContain(
			"g_flNavFixGiantOver = wave30 ? NAVFIX_GIANT_OVER_30WAVE : NAVFIX_GIANT_OVER;"
		);
	});
});
