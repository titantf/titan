// What weapons do in a fight against a Freak Fortress boss (titantf/titan#6298): tf2x10/boss.sp. Source pins; the real
// server test is game/tests/ff2-boss-test.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";

import { read } from "./mvm-rotation";

const LIST = "tf/addons/sourcemod/configs/x10.vshff2.txt";

describe("hits on the boss", () => {
	test("rifles, the Disciplinary Action and the Kunai do more to a boss (#6298)", () => {
		const plugin = read("server/plugins/tf2x10.sp");
		for (const call of [
			"\tBoss_MapStart();\n",
			"\tBoss_Reset(client);\n",
			"\tBoss_Run(client);\n",
			'\tHookEvent("player_hurt", Boss_OnHurt, EventHookMode_Post);\n',
			'\tHookEvent("object_deflected", Boss_OnBlast, EventHookMode_Post);\n',
		]) {
			expect(plugin).toContain(call);
		}
		// The rifles that give no outline have their own values in the list.
		const list = read(LIST);
		const boss = read("server/plugins/tf2x10/boss.sp");
		for (const rifle of ["230", "526", "752", "30665"]) {
			expect(list).toContain(`\n\t"${rifle}"`);
			expect(boss).toContain(`index != ${rifle}`);
		}
		// Only a crit in the air is a market garden, and only the two players hear of it.
		expect(boss).toContain(
			'event.GetBool("crit") && TF2_IsPlayerInCondition(attacker, TFCond_BlastJumping)'
		);
		expect(boss.match(/EmitGameSoundToClient\(/g)).toHaveLength(2);
		expect(boss).not.toContain("ToAll(");
		// A backstab with any knife, not only the Kunai, tells the two players (#7000).
		expect(boss).toContain(
			'if (custom == TF_CUSTOM_BACKSTAB)\n\t{\n\t\tBoss_Tell(attacker, "You BACKSTABBED the Boss!", client, "You have been BACKSTABBED!");'
		);
		// ownerid is who was airblasted, the boss, and userid the Pyro (#6409).
		expect(boss).toContain(
			'int client = GetClientOfUserId(event.GetInt("ownerid"));\n\tint pyro = GetClientOfUserId(event.GetInt("userid"));'
		);
		expect(boss).toContain("int boss = FF2_GetBossIndex(client);");
	});
});
