// AFK sprite (titan-effects/emote.sp): source pins that keep every draw of the
// AFK sprite behind EmotePure_MayDraw, so a player who is back never keeps it
// (spawn race, respawn and uncloak restores, missed idle returns). The rules
// themselves are tested in tests/test-titan-effects.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AFK_SPRITE_KEYS } from "../../packages/contracts/src/afk-sprites";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The shared AFK state, or the same with the grace of `!afk`. */
const ASKS_AFK = /TitanAfk_Is(Away)?\(client\)/;

/** Body of a SourcePawn function: from its signature to the next top-level "}". */
const body = (src: string, signature: string) => {
	const start = src.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	const end = src.indexOf("\n}\n", start);
	expect(end).toBeGreaterThan(start);
	return src.slice(start, end);
};

describe("AFK sprite in titan-effects", () => {
	const emote = read("titan-effects/emote.sp");
	const build = read("titan-effects/emote_build.sp");
	const sprite = read("titan-effects/afk_sprite.sp");
	const main = read("titan-effects.sp");

	test("the sprite entity is only made in Emote_Build, and Emote_Create asks the rule before it", () => {
		expect(emote).not.toContain('CreateEntityByName("env_sprite")');
		expect(build.split('CreateEntityByName("env_sprite")').length).toBe(2);
		const create = body(
			emote,
			"void Emote_Create(int client, const char[] sprite)"
		);
		const guard = create.indexOf("if (!Emote_MayDraw(client, sprite))");
		expect(guard).toBeGreaterThan(-1);
		expect(guard).toBeLessThan(create.indexOf("Emote_Build(client, sprite"));
		expect(create.indexOf("strcopy(g_sCurrentEmote[client]")).toBeGreaterThan(
			guard
		);
		expect(emote.split("Emote_Build(").length).toBe(2);
	});

	test("a disguised Spy never copies an AFK sprite (#1841)", () => {
		const copy = body(
			read("titan-effects/disguise.sp"),
			"public void Disguise_Copy("
		);
		expect(copy).toContain("!Emote_IsAfkSprite(g_sCurrentEmote[target])");
	});

	test("the rule is EmotePure_MayDraw with the idle state and the last seen action", () => {
		expect(body(emote, "bool Emote_MayDraw(int client")).toContain(
			"EmotePure_MayDraw(Emote_IsAfkSprite(sprite), Emote_IsIdle(client), Emote_SinceAction(client), EMOTE_AFK_GRACE)"
		);
	});

	test("the shared AFK state and the spawn check ask the rule", () => {
		expect(
			body(sprite, "void TitanAfk_OnChanged(int client, bool afk)")
		).toContain("Emote_MayDraw(client, EMOTE_AFK_SPRITE)");
		expect(body(emote, "public Action Timer_EmoteCheckAfk(")).toContain(
			"Emote_MayDraw(client, EMOTE_AFK_SPRITE)"
		);
	});

	test("a spawn drops a kept AFK sprite instead of restoring it", () => {
		const spawn = body(emote, "public void Event_EmoteSpawn(");
		expect(spawn).toContain(
			"CreateTimer(2.0, Timer_EmoteCheckAfk, userid, TIMER_FLAG_NO_MAPCHANGE);"
		);
		expect(spawn).toContain("EmotePure_RestoreOnSpawn(");
		expect(spawn.indexOf("g_sCurrentEmote[client][0] = '\\0';")).toBeLessThan(
			spawn.indexOf("Emote_CreateLater(client, sprite, 1.0);")
		);
	});

	test("the return path clears the sprite", () => {
		const back = body(sprite, "void TitanAfk_OnChanged(");
		expect(back.slice(back.indexOf("if (!afk)"))).toContain(
			"AfkSprite_Gone(client);"
		);
	});

	test("coming back clears the sprite first, then shows the player's own emote (#3875)", () => {
		const gone = body(sprite, "void AfkSprite_Gone(");
		expect(gone).toContain("Emote_Remove(client, true);");
		expect(gone.indexOf("Emote_Remove(client, true);")).toBeLessThan(
			gone.indexOf("Emote_Show(client);")
		);
	});

	test("`!afk` reaches every plugin through titan/afk.inc (#1418)", () => {
		expect(main).toContain("#define TITAN_AFK_WATCH\n#include <titan/afk>");
		expect(body(emote, "static bool Emote_IsIdle(")).toContain(
			"TitanAfk_ManualFor(client) >= 0.0, TitanAfk_Is(client)"
		);
		const command = body(
			read("titan-players/idle.sp"),
			"public Action Command_Afk("
		);
		expect(command.indexOf("g_bManualAfk[client] = true;")).toBeLessThan(
			command.lastIndexOf("Idle_SetAway(client);")
		);
		for (const file of [
			"titan-admin/presence.sp",
			"titan-consumables/potato.sp",
			"titan-economy/gamemode.sp",
			"titan-hud/globals.sp",
			"titan-mvm/ready.sp",
		]) {
			expect(read(file)).not.toContain("IdleSys_IsClientIdle");
			expect(read(file)).toMatch(ASKS_AFK);
		}
	});

	test("a safety sweep runs every second and clears it from anyone not AFK", () => {
		expect(emote).toContain(
			"CreateTimer(1.0, Timer_EmoteAfkSweep, _, TIMER_REPEAT);"
		);
		const sweep = body(emote, "public Action Timer_EmoteAfkSweep(");
		expect(sweep).toContain("EmotePure_SweepClears(");
		expect(sweep).toContain("AfkSprite_Gone(client);");
		expect(sweep).toContain("return Plugin_Continue;");
	});

	test("damage, building, disguise, taunts and chat count as seen actions", () => {
		expect(emote).toContain('HookEvent("player_hurt", Event_EmoteHurt);');
		expect(emote).toContain(
			'HookEvent("player_builtobject", Event_EmoteBuilt);'
		);
		expect(body(main, "public void TF2_OnConditionAdded(")).toContain(
			"condition == TFCond_Disguising || condition == TFCond_Taunting"
		);
		expect(body(main, "public void OnClientSayCommand_Post(")).toContain(
			"Emote_OnAction(client);"
		);
	});

	test("the sprite art is precached and both its files are offered for download", () => {
		const start = body(
			read("titan-effects/afk_sprite.sp"),
			"void AfkSprite_OnMapStart()"
		);
		expect(start).toContain("PrecacheModel(EMOTE_AFK_SPRITE, true);");
		expect(start).toContain("AddFileToDownloadsTable(EMOTE_AFK_SPRITE);");
		expect(start).toContain("AddFileToDownloadsTable(EMOTE_AFK_TEXTURE);");
		expect(body(main, "public void OnMapStart()")).toContain(
			"AfkSprite_OnMapStart();"
		);
	});

	test("the plugin knows every design of the site, and the servers get its files (#1435)", () => {
		const listOf = (declaration: string) => {
			const start = sprite.indexOf(declaration);
			expect(start).toBeGreaterThan(-1);
			const list = sprite.slice(start, sprite.indexOf("\n};", start));
			return [...list.matchAll(/"([A-Za-z_]+)"/g)].map((m) => m[1] ?? "");
		};
		expect(listOf("static const char s_AfkSprites[][]")).toEqual([
			...AFK_SPRITE_KEYS,
		]);
		const files = listOf("static const char s_AfkFiles[");
		expect(new Set(files).size).toBe(AFK_SPRITE_KEYS.length);
		const content = readFileSync(
			join(SCRIPTING, "../configs/titan/content-defaults.txt"),
			"utf8"
		);
		for (const name of ["Moon", ...files]) {
			for (const ext of ["vmt", "vtf"]) {
				expect(content).toContain(
					`  materials/Titan2/Content/Misc/AFK_${name}.${ext}\n`
				);
			}
		}
	});

	test("a design's files are found under their mixed-case names (#1435)", () => {
		// FileExists(path, true) alone lowercases on Linux: "AFK sprites loaded: 0 of 13".
		const has = body(sprite, "static bool AfkSprite_HasFiles(");
		expect(has).toContain("Titan_ServerHasFile(material)");
		expect(has).toContain("Titan_ServerHasFile(texture)");
		expect(sprite).not.toContain("FileExists(");
		expect(main).toContain("#include <titan/common/contentfile>");
	});

	test("an equipped sprite comes from its slot, and the moon stands in for a missing one", () => {
		expect(read("titan-effects/cache.sp")).toContain(
			'Cache_SlotString(client, "afksprite", "function", g_sAfkSprite[client], EFFECT_FN_LEN);'
		);
		expect(read("titan-items/slots.sp")).toContain(
			'"afksprite|AFK Sprite|AFK Sprite"'
		);
		const pick = body(sprite, "void AfkSprite_For(int client");
		expect(pick).toContain("s_bAfkLoaded[i] && StrEqual(");
		expect(pick).toEndWith("strcopy(sprite, maxlen, EMOTE_AFK_SPRITE);");
		expect(body(sprite, "bool Emote_IsAfkSprite(")).toContain(
			"StrContains(sprite, EMOTE_AFK_PREFIX, false) == 0"
		);
	});

	test("the plugin and the SourceMod tests share emote_pure.sp", () => {
		expect(main.indexOf('#include "titan-effects/emote_pure.sp"')).toBeLessThan(
			main.indexOf('#include "titan-effects/emote.sp"')
		);
		const tests = read("tests/test-titan-effects.sp");
		expect(tests).toContain('#include "../titan-effects/emote_pure.sp"');
		expect(tests).toContain("Spawn race: back before the delayed draw");
		expect(tests).toContain("Return path: sprite cleared and not redrawn");
	});
});
