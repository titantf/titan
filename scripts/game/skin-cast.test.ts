// Our own gold and ice models of worn cosmetics and held weapons
// (game/tf/addons/sourcemod/scripting/titan-cosmetics/skin_cast.sp, made by
// scripts/game/cast_models.py, issues #1487 and #1549): the list, the files the
// servers fetch and the download stay in step, and the skins use the models
// where there is one. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const COSMETICS = join(
	ROOT,
	"game/tf/addons/sourcemod/scripting/titan-cosmetics"
);
const read = (name: string): string =>
	readFileSync(join(COSMETICS, name), "utf8");
const ROW = /^\t"([^"]+)",?$/gmu;
const NAME = /^(?:player|weapons|workshop|workshop_partner)\/[a-z0-9_/]+$/u;
const PARTS = [".mdl", ".vvd", ".dx90.vtx"];
/** Not compressed. Every player downloads all of it once: the issues name the size. */
const MAX_BYTES = 30_000_000;

const NAMES = [...read("skin_cast_data.sp").matchAll(ROW)].map(
	(row) => row[1] ?? ""
);
const FILES = readFileSync(
	join(ROOT, "game/server/golden-files-cast.txt"),
	"utf8"
)
	.split("\n")
	.map((line) => line.trim().split("\t"))
	.filter((row) => row.length === 3);

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

describe("our own gold and ice models (#1487, #1549)", () => {
	test("the list names each stock model once, in lower case", () => {
		expect(NAMES.length).toBeGreaterThan(0);
		expect(new Set(NAMES).size).toBe(NAMES.length);
		expect(NAMES.filter((name) => !NAME.test(name))).toEqual([]);
	});

	test("the servers fetch exactly the files of the list", () => {
		const wanted = NAMES.flatMap((name) =>
			PARTS.map((part) => `models/titan/cast/${name}${part}`)
		);
		expect(FILES.map((row) => row[2] ?? "").sort()).toEqual(wanted.sort());
	});

	test("the download stays small", () => {
		const bytes = FILES.reduce((sum, row) => sum + Number(row[1]), 0);
		expect(bytes).toBeLessThan(MAX_BYTES);
	});

	test("our model comes first, for hats and for the held weapon", () => {
		const dress = body(read("skin_covers.sp"), "static void SkinCovers_Dress(");
		const ours = dress.indexOf("SKIN_COPY_HIDE | SKIN_COPY_CAST");
		expect(ours).toBeGreaterThan(0);
		expect(dress.indexOf("kind == STATUE_GOLD")).toBeGreaterThan(ours);
		const weapons = read("skin_weapons.sp");
		const look = body(weapons, "int SkinWeapons_Look(");
		expect(look).toContain("SkinCast_Of(weapon, model)");
		const cover = body(weapons, "void SkinWeapons_Cover(");
		expect(cover).toContain("SkinWeapons_Look(weapon, model, shown)");
		expect(cover).toContain("g_iWeaponWorld[client]");
		expect(cover).toContain("g_iWeaponView[client]");
	});

	test("a hat without an ice model is a solid ice blue, not see-through", () => {
		const covers = read("skin_covers.sp");
		expect(body(covers, "static void SkinCovers_Dress(")).toContain(
			"SkinCopy_Tint(hat, kind);"
		);
		expect(covers).not.toContain("RENDER_TRANSCOLOR");
	});

	test("the ice body alone does not bring these models back", () => {
		expect(read("skin_cast.sp")).toContain(
			"bool material = FileExists(SKIN_CAST_GOLD, true);"
		);
		const setup = readFileSync(
			join(ROOT, "game/server/setup-golden.sh"),
			"utf8"
		);
		expect(setup).toContain(
			'rm -f "$gold_dst/materials/models/titan/gold/gold.vmt"'
		);
	});

	test("our models never get the Golden Wrench's metal over them", () => {
		const make = body(read("skin_copy.sp"), "int SkinCopy_Make(");
		expect(make).toContain("cast ? SKIN_WEARABLE_ITEM : SKIN_COPY_GOLD_ITEM");
		expect(make).toContain('"m_iTeamNum", SkinCopy_CastTeam(kind)');
	});
});
