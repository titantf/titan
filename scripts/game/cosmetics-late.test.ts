// The account data of a player can come after their spawn, or live after the
// saved copy (issue #4741): titan-cosmetics then puts on what the spawn had no
// data for, and reads the settings again. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (...path: string[]): string =>
	readFileSync(join(SCRIPTING, ...path), "utf8").replaceAll("\r\n", "\n");

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

const loaded = body(
	read("titan-cosmetics", "effects.sp"),
	"void Cosmetics_OnLoaded("
);

describe("account data after the spawn (#4741)", () => {
	test("every load puts the choices on, not only the skin", () => {
		expect(
			body(read("titan-cosmetics.sp"), "public void TitanAPI_OnPlayerLoaded(")
		).toContain("Cosmetics_OnLoaded(client);");
		for (const call of [
			"Skin_Reload(client)",
			"Effects_LoadSettings(client)",
			"SkinWeapons_Load(client)",
			"Footprints_Update(client)",
			"Killstreak_Update(client)",
			"Frame_RespawnBack(GetClientUserId(client))",
		]) {
			expect(loaded).toContain(call);
		}
	});

	test("third person is compared with what it was before the load", () => {
		const before = loaded.indexOf("bool thirdPerson = g_bThirdPerson[client]");
		expect(before).toBeGreaterThan(0);
		expect(before).toBeLessThan(loaded.indexOf("Skin_Reload(client)"));
		expect(loaded).toContain("ThirdPerson_OnSettings(client, thirdPerson)");
	});

	test("the body colour goes on before the skin", () => {
		const reload = body(
			read("titan-cosmetics", "skin.sp"),
			"void Skin_Reload("
		);
		const colour = reload.indexOf("Skin_OnDisguise(client, false)");
		expect(colour).toBeGreaterThan(reload.indexOf("Cosmetics_Load(client)"));
		expect(colour).toBeLessThan(reload.indexOf("SkinApply_Refresh("));
	});

	test("a spawn without data does not stop a later update", () => {
		const footprints = body(
			read("titan-cosmetics", "footprints.sp"),
			"void Footprints_Update("
		);
		expect(footprints).toContain("IsClientInGame(client)");
		expect(footprints).not.toContain("!= -1");
		const killstreak = body(
			read("titan-cosmetics", "killstreak.sp"),
			"void Killstreak_Update("
		);
		expect(killstreak).toContain(
			"if (!IsClientInGame(client) || !IsPlayerAlive(client))"
		);
		// Kills made before the data came are not taken away.
		expect(killstreak).toContain(
			'!late || Killstreak_Clamp(amount) > GetEntProp(client, Prop_Send, "m_nStreaks")'
		);
	});
});
