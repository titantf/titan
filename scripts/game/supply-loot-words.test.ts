// What titan-supply writes about a search or a pickup: credits when the player
// turns new gems into them, a word when the hourly limit refused it, and no
// "what you picked up" for the roll after 20 minutes of play. Source pins; the
// text of a find is tested in tests/test-titan-supply.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SUPPLY = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting/titan-supply"
);
const read = (name: string) =>
	readFileSync(join(SUPPLY, `${name}.sp`), "utf8").replaceAll("\r\n", "\n");
/** One function of a file, from its name to the brace that closes it. */
const body = (source: string, start: string) => {
	const from = source.indexOf(start);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}\n", from));
};

describe("the chat after a search or a pickup", () => {
	const loot = read("loot");

	test("gems turned into credits are shown as credits", () => {
		const show = body(loot, "static void Loot_Show(");
		expect(show).toContain('cents = granted.GetInt("cents")');
		expect(show).toContain(
			"Container_ShowFind(client, container, gems, cents, luckyCoins, xp);"
		);
		expect(read("containers")).toContain(
			"Container_FindText(gems, cents, luckyCoins, xp, found, sizeof(found));"
		);
	});

	test("a fragment or item box over the hourly limit says so", () => {
		const result = body(loot, "public void TitanAPI_OnEventResult(");
		const refused = result.slice(
			result.indexOf('"LOOT_CAP"'),
			result.indexOf("TitanEvent_Applied")
		);
		expect(refused).toContain("else if (waited && IsClientInGame(client))");
		expect(refused).toContain("There was nothing in it.");
	});

	test("the roll of the play timer waits for no answer", () => {
		const emit = body(loot, "void Loot_Emit(");
		expect(emit).toContain("bool timer = source == SOURCE_TIMER;");
		expect(emit).toContain("bool shown = !timer && (");
		expect(emit).toContain("if (medal || shown || timer)");
	});
});
