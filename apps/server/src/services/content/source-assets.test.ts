import { describe, expect, test } from "bun:test";

import {
	extractAssetRefs,
	extractListRefs,
	extractPluginRefs,
	materialPath,
	parseMapConfigPlugins,
	qualifyAssetPath,
} from "./source-assets";

describe("qualifyAssetPath", () => {
	const cases: [string, string | null][] = [
		// Full paths, and the folder-relative names configs use.
		["models/boss/hale.mdl", "models/boss/hale.mdl"],
		["saxton/intro.mp3", "sound/saxton/intro.mp3"],
		["sound/saxton/intro.mp3", "sound/saxton/intro.mp3"],
		["boss/skin.vmt", "materials/boss/skin.vmt"],
		["boss_fx.pcf", "particles/boss_fx.pcf"],
		// Case is kept: the content tree decides it.
		["models\\Boss\\\\Hale.MDL", "models/Boss/Hale.MDL"],
		["#szf/music/Intro.wav", "sound/szf/music/Intro.wav"],
		[")weapons/hit.wav", "sound/weapons/hit.wav"],
		["playgamesound ui/duel.wav", "sound/ui/duel.wav"],
		['play \\"quake/first.mp3\\"', "sound/quake/first.mp3"],
		// FF2 download sections leave the extension out.
		["models/boss/hale", "models/boss/hale.*"],
		["materials/boss/eye", "materials/boss/eye.*"],
		// printf placeholders, but never a whole tree.
		["models/boss/gib%02d.mdl", "models/boss/gib*.mdl"],
		["sound/%s.wav", null],
		["models/%s", null],
		// Not client files, or only a piece of a name.
		["configs/titan/api.cfg", null],
		["models/.mdl", null],
		["models/dx80.vtx", null],
		["models/boss/", null],
		["../../secret.wav", null],
		["https://example.com/a.mp3", null],
		[".wav", null],
		["", null],
	];
	for (const [raw, path] of cases) {
		test(`${JSON.stringify(raw)} is ${path}`, () => {
			expect(qualifyAssetPath(raw)).toBe(path);
		});
	}
});

test("materialPath follows .. but stays in materials/", () => {
	expect(materialPath("models/a/../b/skin.vmt")).toBe(
		"materials/models/b/skin.vmt"
	);
	expect(materialPath("\\models\\a\\/skin.vmt")).toBe(
		"materials/models/a/skin.vmt"
	);
	expect(materialPath("../../effects/x.vmt")).toBeNull();
});

describe("extractAssetRefs", () => {
	test("reads a boss config, without its comments", () => {
		expect(
			extractAssetRefs(`"character"
{
	"name"	"Hale" // "sound/not/this.wav"
	"model"	"models/boss/hale.mdl"
	// "model"	"models/boss/old.mdl"
	"mod_download" { "1" "models/boss/hale" }
	"sound_begin" { "1" "boss/intro.mp3"  "2" "boss/intro.mp3" }
}`)
		).toEqual([
			"models/boss/hale.*",
			"models/boss/hale.mdl",
			"sound/boss/intro.mp3",
		]);
	});
	test("reads plugin source and unquoted download lists", () => {
		expect(
			extractAssetRefs(`#define HIT "szf/hit.wav"
	AddFileToDownloadsTable("materials/szf/hud.vtf");
	PrecacheModel("models/szf/tank.mdl", true); // "models/szf/no.mdl"`)
		).toEqual([
			"materials/szf/hud.vtf",
			"models/szf/tank.mdl",
			"sound/szf/hit.wav",
		]);
		expect(
			extractAssetRefs(
				"// sound/a/no.wav\r\nsound/a/one.wav\r\nmodels/b/two.mdl // note\r\n"
			)
		).toEqual(["models/b/two.mdl", "sound/a/one.wav"]);
	});
});

test("extractListRefs takes the file of each row of a file list", () => {
	expect(
		extractListRefs(
			[
				"# materials/hud/comment.vmt\tcore",
				"materials/hud/icon.vmt\tmode-mvm",
				"materials/hud/packed.vmt\tmap",
				"sound/mvm/gone.wav\tmissing: no known source",
				// The path at the source comes first, the FastDL copy's hash last.
				"0a1b\t12\towner/repo@c0de\tmaterials/old name.vtf\tmaterials/hud/new.vtf\t2c3d",
				"mvm_x\t0a1b\t12\towner/repo@c0de\tmodels/bot.mdl\r",
				"mvm_x\t0a1b\t12\towner/repo@c0de\tmaps/mvm_x.bsp",
				"mvm_x\t0a1b\t12\ttitan\tscripts/items/mvm_x.txt",
				"mvm_x\t0a1b\t12\ttitan\tmaterials/../secret.vmt",
				"mvm_y\t0a1b\t12\towner/repo@c0de\tmodels/bot.mdl",
				"",
			].join("\n")
		)
	).toEqual([
		"materials/hud/icon.vmt",
		"materials/hud/new.vtf",
		"models/bot.mdl",
	]);
});

test("extractPluginRefs keeps the asset paths among a plugin's strings", () => {
	expect(
		extractPluginRefs(["sm_hale", "boss/a.wav", "%s", "models/b/c.mdl"])
	).toEqual(["models/b/c.mdl", "sound/boss/a.wav"]);
});

test("parseMapConfigPlugins lists the plugins a map config loads", () => {
	expect(
		parseMapConfigPlugins(`// sm plugins load disabled/old
sm plugins load_unlock
sm plugins load disabled/szf/szf
sm plugins load "disabled/goomba.smx" // stomps
sm plugins load disabled/szf/szf
sm plugins unload afk
`)
	).toEqual(["plugins/disabled/szf/szf.smx", "plugins/disabled/goomba.smx"]);
});
