// The class models a first join downloads (titan-cosmetics/skin_offered.sp, titantf/titan#1690): only those worn lately on the
// server, and a player who does not have a left-out one gets the class model instead. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (...path: string[]): string =>
	readFileSync(join(SCRIPTING, ...path), "utf8").replaceAll("\r\n", "\n");
const body = (source: string, head: string): string => {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
};
const OFFERED = read("titan-cosmetics", "skin_offered.sp");
const VIEWERS = read("titan-cosmetics", "skin_viewers.sp");

describe("a first join downloads the class models worn lately (#1690)", () => {
	test("every model of a statue or fitted skin goes through the choice", () => {
		const statue = read("titan-cosmetics", "skin_statue.sp");
		const fitted = read("titan-cosmetics", "skin_fitted.sp");
		expect(statue).toContain("SkinOffered_Model(path, g_sStatueSkin[kind], c)");
		expect(fitted).toContain("SkinOffered_Model(model, s_sSkin[kind], cls)");
		expect(statue).not.toContain("AddFileToDownloadsTable(path);");
		expect(read("titan-cosmetics", "skin_tail.sp")).toContain(
			"SkinOffered_Model(s_sModel, SKIN_FOX_TAIL, 0)"
		);
	});

	test("the choice starts fresh before the models of a map are offered", () => {
		const main = body(
			read("titan-cosmetics", "skin.sp"),
			"void Skin_OnMapStart()"
		);
		expect(main.indexOf("SkinStatue_OnMapStart();")).toBeLessThan(
			main.indexOf("SkinFitted_OnMapStart();")
		);
		const statue = body(
			read("titan-cosmetics", "skin_statue.sp"),
			"void SkinStatue_OnMapStart()"
		);
		const first = statue.indexOf("SkinOffered_OnMapStart();");
		expect(first).toBeGreaterThan(-1);
		expect(first).toBeLessThan(statue.indexOf("SkinStatue_Precache(kind);"));
		expect(body(OFFERED, "bool SkinOffered_Model(")).toContain(
			"if (hours == 0 || UsedLately(name, hours))"
		);
	});

	test("a pick and a skin that a player has on count from the next map on", () => {
		expect(
			body(read("titan-cosmetics", "skin_apply.sp"), "void SkinApply_Resolve(")
		).toContain("SkinOffered_OnWear(client, model, Skin_ClassIndex(client));");
		expect(
			body(read("titan-cosmetics", "skin.sp"), "void Skin_Set(")
		).toContain("SkinOffered_Note(model, cls);");
	});

	test("gold and ice share a model: both materials come with it", () => {
		expect(
			body(
				read("titan-cosmetics", "skin_statue.sp"),
				"void SkinStatue_OnMapStart()"
			)
		).toContain("offered[STATUE_ICE] = offered[STATUE_GOLD];");
	});

	test("a left-out model is only sent to players whose launcher has it, the class model to the others", () => {
		expect(body(VIEWERS, "static bool SkinViewers_Has(")).toContain(
			"return leftOut ? TauntViewers_HasCore(viewer) : TauntViewers_Has(viewer);"
		);
		for (const hook of ["Hook_SkinStand(", "Hook_SkinFiles("]) {
			expect(body(VIEWERS, `public Action ${hook}`)).toContain(
				"SkinViewers_Has(viewer, "
			);
		}
	});

	test("a body on the ground is not made from a model that somebody lacks", () => {
		const statue = read("titan-cosmetics", "skin_statue.sp");
		expect(body(statue, "void SkinStatue_OnDeath(")).toContain(
			"SkinViewers_MayOwn(model)"
		);
		expect(body(statue, "static void SkinStatue_FeignSilver(")).toContain(
			"!SkinViewers_MayOwn(model)"
		);
		expect(
			body(read("titan-cosmetics", "skin_apply.sp"), "void SkinApply_OnDeath(")
		).toContain("SkinViewers_MayOwn(g_sSkinLive[client])");
	});
});
