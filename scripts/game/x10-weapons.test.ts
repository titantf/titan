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
	}
});
