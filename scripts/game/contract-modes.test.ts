// The modes each team contract kind fits (#1663): one row for every kind in
// titan-missions/sidequest-modes.sp, in the order of the SQ_KIND_* ids, never
// empty. Without it a new kind silently gets 0 (no mode at all) or the modes
// of another kind. Source pins: there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-missions"
);
const rules = readFileSync(join(DIR, "sidequest-rules.sp"), "utf8");
const modes = readFileSync(join(DIR, "sidequest-modes.sp"), "utf8");

const COUNT = /#define SQ_KIND_COUNT (\d+)/u;
const IDS = /g_sSqKindIds\[SQ_KIND_COUNT\]\[\] = \{([^}]*)\}/u;
const TABLE = /g_iSqKindModes\[SQ_KIND_COUNT\] = \{([^}]*)\}/u;
const ROW = /^\t(SQ_FIT_[A-Z_| ]*[A-Z]),?\s*\/\/ (\w+)/u;
const FITS = new Set([
	"SQ_FIT_ALL",
	"SQ_FIT_NORMAL",
	"SQ_FIT_MVM",
	"SQ_FIT_ONETEAM",
	"SQ_FIT_STORY",
]);

const ids = [...(IDS.exec(rules)?.[1] ?? "").matchAll(/"(\w+)"/gu)].map(
	(m) => m[1]
);
const rows = (TABLE.exec(modes)?.[1] ?? "")
	.split("\n")
	.filter((line) => line.trim() !== "");

describe("team contract modes", () => {
	test("every kind has an id", () => {
		expect(ids.length).toBe(Number(COUNT.exec(rules)?.[1]));
	});

	test("every kind has its own row, in the order of the ids", () => {
		expect(rows.map((line) => ROW.exec(line)?.[2] ?? line)).toEqual(ids);
	});

	test("every row names at least one known mode", () => {
		const bad = rows.filter((line) => {
			const fits = ROW.exec(line)?.[1]?.split(" | ") ?? [];
			return fits.length === 0 || fits.some((fit) => !FITS.has(fit));
		});
		expect(bad).toEqual([]);
	});
});
