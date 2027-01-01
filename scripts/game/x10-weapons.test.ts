// x10 and x1000 weapons (titantf/titan#3535, titantf/titan#3536): what a resupply
// locker and a player's own Unusual weapon get. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";

import { read } from "./mvm-rotation";

describe("x10 weapons", () => {
	for (const file of ["tf2x10.sp", "tf2x1000.sp"]) {
		test(`${file}: a resupply locker does not fill the uber charge, a respawn keeps the Vita-Saw's`, () => {
			const plugin = read(`server/plugins/${file}`);
			const hook = plugin.slice(
				plugin.indexOf("Action OnPostInventoryApplication"),
				plugin.indexOf("Action Timer_FixClips")
			);
			const check = hook.indexOf("hasDied[client] && IsValidEntity(medigun)");
			const charge = hook.indexOf("GetEntPropFloat(medigun");
			expect(check).toBeGreaterThan(0);
			expect(charge).toBeGreaterThan(check);
			expect(hook.indexOf("hasDied[client] = false;")).toBeGreaterThan(charge);
		});

		test(`${file}: a player's own Unusual weapon gets the weapon list too`, () => {
			expect(read(`server/plugins/${file}`)).toContain(
				"itemQuality == 5 && itemDefinitionIndex != 266 && !IsOwnItem(entityIndex)"
			);
		});

		test(`${file}: a new Razorback goes to a living Sniper, in the place of the old one`, () => {
			const plugin = read(`server/plugins/${file}`);
			const timer = plugin.slice(
				plugin.indexOf("public Action Timer_RegenRazorback")
			);
			const check = timer.indexOf(
				"!IsPlayerAlive(client) || TF2_GetPlayerClass(client) != TFClass_Sniper"
			);
			const remove = timer.indexOf("Razorback_Remove(client);");
			expect(check).toBeGreaterThan(0);
			expect(remove).toBeGreaterThan(check);
			expect(
				timer.indexOf("SDKCall(equipWearable, client, entity);")
			).toBeGreaterThan(remove);
		});

		test(`${file}: a lost sentry pays its kills to the Frontier Justice, also when an enemy destroyed it`, () => {
			const plugin = read(`server/plugins/${file}`);
			const destroyed = plugin.indexOf("public Action OnObjectDestroyed");
			const removed = plugin.indexOf("public Action OnObjectRemoved");
			expect(removed).toBeGreaterThan(destroyed);
			expect(plugin.slice(destroyed, removed)).toContain("Sentry_Lost(event);");
			expect(plugin.slice(removed, removed + 300)).toContain(
				"Sentry_Lost(event);"
			);
			const lost = plugin.slice(plugin.indexOf("void Sentry_Lost"), destroyed);
			const clear = lost.indexOf("buildingsDestroyed[client] = 0;");
			expect(clear).toBeGreaterThan(0);
			expect(
				lost.indexOf("GetPlayerWeaponSlot(client, TFWeaponSlot_Primary)")
			).toBeGreaterThan(clear);
		});
	}

	test("tf2x10.sp: a Freak Fortress boss gets no new Razorback after a backstab", () => {
		const plugin = read("server/plugins/tf2x10.sp");
		const hook = plugin.slice(
			plugin.indexOf("public Action OnPlayerShieldBlocked"),
			plugin.indexOf("void Razorback_Remove")
		);
		const check = hook.indexOf("ShouldDisableWeapons(players[0])");
		expect(check).toBeGreaterThan(0);
		expect(hook.indexOf("Timer_RegenRazorback")).toBeGreaterThan(check);
	});

	test("a Dead Ringer feign keeps what a real death resets (#6375)", () => {
		const plugin = read("server/plugins/tf2x10.sp");
		const from = plugin.indexOf("public Action OnPlayerDeath(");
		const death = plugin.slice(from, plugin.indexOf("\n}\n", from));
		expect(death).toContain(
			'bool feign = (GetEventInt(event, "death_flags") & TF_DEATHFLAG_DEADRINGER) != 0;'
		);
		expect(death).toContain("\tif (!feign)\n\t{\n\t\tResetVariables(client);");
		expect(death.match(/ResetVariables\(/gu)).toHaveLength(1);
	});

	test("tf2x1000.sp: the Backburner is looked for on the Pyro, not on the airblasted boss (#6409)", () => {
		const plugin = read("server/plugins/tf2x1000.sp");
		const hook = plugin.slice(plugin.indexOf("Action OnObjectDeflected"));
		const deflected = hook.slice(0, hook.indexOf("//Backburner"));
		expect(deflected).toContain(
			'int pyro = GetClientOfUserId(GetEventInt(event, "userid"));'
		);
		expect(deflected).toContain(
			'GetEntPropEnt(pyro, Prop_Send, "m_hActiveWeapon")'
		);
		expect(deflected).toContain("FF2_GetBossIndex(client)");
	});
});
