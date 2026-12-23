// The MvM Escort, Raid, Demolition and Civilian runs are team contracts only
// (titantf/titan#1503, #1290): titan-mvm has no run code, menu entry or
// convar left, and each objective is a kind of titan-missions' pool.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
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
const files = readdirSync(join(SCRIPTING, "titan-mvm")).filter((name) =>
	name.endsWith(".sp")
);
const RETIRED_CONVAR =
	/titan_mvm_(?:escort|raid|demolition|civilian|run_)[a-z_]*/;
const RUN_CALL = /\b(?:Run|Civilian|Raid|Engineers|Route)_[A-Z]\w*\(/;

describe("MvM runs are team contracts (#1503)", () => {
	test("titan-mvm has no run file, call or convar", () => {
		expect(files.filter((name) => name.startsWith("run"))).toEqual([]);
		for (const rel of [
			"titan-mvm.sp",
			...files.map((name) => `titan-mvm/${name}`),
		]) {
			const source = read(rel);
			expect(source, rel).not.toMatch(RETIRED_CONVAR);
			expect(source, rel).not.toMatch(RUN_CALL);
		}
	});

	test("the mission menu lists only the missions of the map", () => {
		const menu = read("titan-mvm/menu.sp");
		expect(menu).not.toContain('"@');
		expect(menu).toContain("if (!Catalog_Find(mission, entry))");
	});

	test("each objective is in the team contract pool", () => {
		const kinds = read("titan-missions/sidequest-kinds.sp");
		for (const kind of ["ESCORT", "PROTECT", "CAPTURE", "NEST"]) {
			expect(kinds).toContain(`1 << SQ_KIND_${kind}`);
		}
	});
});
