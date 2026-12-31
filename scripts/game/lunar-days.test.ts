// !today and !events (titan-players/lunar_pure.sp) have the same Lunar New
// Year days as the Red Packet and the seasonal events page (#5147).

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	LUNAR_NEW_YEAR_DAYS,
	LUNAR_NEW_YEAR_YEARS,
	lunarNewYearStart,
} from "../../packages/contracts/src/lunar-new-year";

const source = readFileSync(
	join(
		import.meta.dir,
		"../../game/tf/addons/sourcemod/scripting/titan-players/lunar_pure.sp"
	),
	"utf8"
);

test("the game has the Lunar New Year days of the site", () => {
	const rows = [...source.matchAll(/\{ (\d{4}), (\d+), (\d+) \}/g)].map((m) =>
		Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
	);
	expect(rows).toEqual(
		LUNAR_NEW_YEAR_YEARS.map((year) => lunarNewYearStart(year) ?? 0)
	);
	expect(source).toContain(`#define LUNAR_DAYS ${LUNAR_NEW_YEAR_DAYS}\n`);
});
