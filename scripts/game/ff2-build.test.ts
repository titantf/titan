// Our build of Freak Fortress 2's main plugin (#5209): upstream's 1.3.319 commit
// with the patch that lets a round start respawn nobody twice and gives the
// players the round when they and the boss die together (#5360), built the same way by CI, setup.sh, the plugin releases and the tests that play the mode.
// Source pins; the build itself is a step of game.yml. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const FF2 = "game/server/plugins/freakfortress";
const IN_REPOS = /^REPOS = [\s\S]*?"titan": \{[^}]*"freak_fortress_2"[^}]*\}/mu;
const BOT_CLASS = /^sm_cvar tf_bot_reevaluate_class_in_spawnroom\s+"([01])"$/mu;
const BOT_X10 = /^tf2x10_includebots\s+"1"$/mu;
const NEEDED = /include\/\{([^}]+)\}\.inc/gu;
const RELEASE = /Freak-Fortress-2-Rewrite\/releases\/download\/1\.3\.(\d+)/gu;
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const setup = read("game/server/setup-ff2.sh");
const compile = read("game/scripts/compile-ff2.sh");
const pin = read(`${FF2}/pin.env`);
const patch = read(`${FF2}/respawn.patch`).split("\n");
const lines = (sign: "+" | "-") =>
	patch
		.filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
		.map((line) => line.slice(1).trim());

describe("Freak Fortress 2 build (#5209)", () => {
	test("the source is upstream's commit of the release the servers have", () => {
		expect(pin).toContain(
			"FF2_COMMIT=f60b75d23f6b28d4c70c4bdec931e00c33a35b3c\n"
		);
		for (const file of [
			read("game/server/setup-addons.sh"),
			read("game/tests/ff2-server.sh"),
		]) {
			const releases = [...file.matchAll(RELEASE)].map((match) => match[1]);
			expect(releases.length).toBeGreaterThan(0);
			for (const release of releases) {
				expect(pin).toContain(`FF2_REVISION=${release}\n`);
			}
		}
	});

	test("the patch changes only the respawns, a round that nobody survived, the Kunai (#5934), /ff2weapons (#5936), the song's name (#6117), random crits (#6298) and parties, modifiers and queue points (#6531), and what an attribute costs (#6833)", () => {
		expect(lines("-")).toEqual([
			"bool value = true;",
			"points = -100;",
			"int special = PartyMainBoss[PartyLeader[client]];",
			"static bool GetDiffByName(const char[] name, char[] buffer, int length, int lang = -1)",
			"while(TF2U_GetWearable(client, entity, i))",
			'if(active != entity && Attrib_Get(entity, "provide on active", 128, value) && value)',
			"continue;",
			"",
			"while(TF2U_GetWearable(client, wear, i))",
			"RequestFrame(WeaponSwitchFrame, GetClientUserId(client));",
			"while(TF2U_GetWearable(client, entity, i))",
			'if(!provideActive && active != entity && Attrib_Get(entity, "provide on active", 128, value) && value)',
			"continue;",
			"",
			"while(TF2U_GetWearable(client, wear, i))",
			'Format(ReturnString, sizeof(ReturnString), "_FF2_GetAttribute(\\"%s\\")", name);',
			"SetVariantString(ReturnString);",
			'AcceptEntityInput(0, "RunScriptCode", entity, entity);',
		]);
		expect(lines("+").filter((line) => line.startsWith("if("))).toEqual([
			"if((reason == WINREASON_OPPONENTS_DEAD || reason == WINREASON_STALEMATE) && !Cvar[BossVsBoss].BoolValue)",
			"if(TotalPlayersAlive() == 0)",
			"if(GetClientTeam(players[i]) == team)",
			"if(++team >= maxTeams)",
			"if(GetClientTeam(players[b]) == MercTeam)",
			"if(GetClientTeam(players[i]) == MercTeam)",
			"if(lowest < 0.5)",
			"if(!Client(client).IsBoss && !Weapons_ConfigEnabled())",
			'if(active != entity && Attrib_Get(entity, "provide on active", 128, provide) && provide)',
			"if(SwitchPending[client] == userid)",
			'if(!provideActive && active != entity && Attrib_Get(entity, "provide on active", 128, provide) && provide)',
			"if(WearableTick != GetGameTickCount())",
			"if(WearableOwner[i] != client && WearableOwner[i] != -1)",
			'if(wearable != -1 && GetEntPropEnt(wearable, Prop_Send, "m_hOwnerEntity") == client && !GetEntProp(wearable, Prop_Send, "m_bDisguiseWearable"))',
			"if(ReadsUntil < now)",
			"if(!reads)",
			"if(works && reads.GetString(name, func, sizeof(func)))",
			"if(works)",
		]);
	});

	test("a boss has no random crits unless his config asks for them (#6298)", () => {
		expect(lines("+")).toContain("bool value = false;");
	});

	test("a player with the music off reads no song's name (#6117)", () => {
		const music = patch.findIndex((line) => line.endsWith("core/music.sp"));
		expect(music).toBeGreaterThan(-1);
		const added = patch.slice(music).filter((line) => line.startsWith("+\t"));
		expect(added[0]?.trim()).toBe("+\t\t\telse");
		expect(added.join("\n")).toContain("name[0] = '\\0';");
		expect(added.join("\n")).toContain("artist[0] = '\\0';");
	});

	test("a party keeps its boss, and a modifier is found by its name (#6531)", () => {
		const added = lines("+");
		expect(added).toContain(
			"PartyMainBoss[newLeader] = PartyMainBoss[client];"
		);
		expect(added).toContain("int special = PartyMainBoss[target];");
		// Both callers pass one array as the name and as the buffer.
		expect(added).toContain("strcopy(name, sizeof(name), search);");
	});

	test("an attribute is read without compiling a script, or as before when that gets no answer (#6833)", () => {
		const added = lines("+");
		expect(added).toContain("works = ReturnFloat == float(entity);");
		expect(added).toContain("ReadAttribute(entity, name);");
		expect(added).toContain("VScript_MapStart();");
		// A wearable made in this tick counts at once.
		expect(added).toContain("TF2U_ForgetWearables();");
	});

	test("robots fight the boss with x10 weapons too (#6109)", () => {
		expect(read("game/custom/hub/map-cfg/freakfortress/vsh_.cfg")).toMatch(
			BOT_X10
		);
	});

	test("a robot boss keeps his class where he spawns (#5358)", () => {
		const dir = "game/custom/hub/map-cfg";
		expect(read(`${dir}/freakfortress/vsh_.cfg`).match(BOT_CLASS)?.[1]).toBe(
			"0"
		);
		expect(read(`${dir}/unload_gamemodes.cfg`).match(BOT_CLASS)?.[1]).toBe("1");
	});

	test("ff2_version stays the release's, or FF2 writes its config anew", () => {
		expect(compile).toContain('\\1\\"$REVISION\\"/');
		expect(compile).toContain('PLUGIN_VERSION_REVISION,/\\1\\"$BUILD\\",/');
	});

	test("every include upstream builds against is there", () => {
		const [ours, randomizers] = [...compile.matchAll(NEEDED)].map(
			(match) => match[1]?.split(",") ?? []
		);
		expect(ours).toHaveLength(11);
		expect(randomizers).toEqual(["tf2attributes", "tf_econ_data"]);
		for (const name of ours ?? []) {
			expect(read(`${FF2}/include/${name}.inc`)).not.toBe("");
		}
	});

	test("CI, setup.sh, the plugin releases and the tests build it", () => {
		expect(read(".github/workflows/game.yml")).toContain(
			"game/scripts/compile-ff2.sh"
		);
		expect(read(".github/workflows/plugin-release.yml")).toContain(
			"- game/scripts/compile-ff2.sh"
		);
		expect(read("game/scripts/plugin-release.sh")).toContain(
			'compile-ff2.sh" "$SM/spcomp64" "$OUT/freak_fortress_2.smx"'
		);
		expect(read("game/server/plugin_github.py")).toMatch(IN_REPOS);
		expect(setup).toContain('"$G/scripts/compile-ff2.sh"');
		expect(read("game/server/setup-addons.sh")).toContain(
			'. "$G/server/setup-ff2.sh"'
		);
		expect(read("game/tests/ff2-server.sh")).toContain(
			"game/scripts/compile-ff2.sh"
		);
	});

	test("it goes over the release's, where the map config loads it", () => {
		const release = setup.indexOf(
			'tf2_install "$p"/plugins/*.smx "$d/freakfortress/"'
		);
		const ours = setup.indexOf(
			'tf2_install "$f/freak_fortress_2.smx" "$d/freakfortress/"'
		);
		expect(release).toBeGreaterThan(-1);
		expect(ours).toBeGreaterThan(release);
		expect(read("game/custom/hub/map-cfg/freakfortress/vsh_.cfg")).toContain(
			"sm plugins load disabled/freakfortress/freak_fortress_2\n"
		);
	});
});
