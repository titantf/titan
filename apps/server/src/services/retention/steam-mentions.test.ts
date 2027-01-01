import { expect, test } from "bun:test";

import { steamIdsIn } from "./steam-mentions";

test("every way to write a SteamID, also one that starts with 7656120 (#6680)", () => {
	expect(
		steamIdsIn(
			"https://steamcommunity.com/profiles/76561200000000000 and 76561198012345678, [U:1:2039734272], STEAM_0:1:0, not 76569999999999999"
		)
	).toEqual(["76561200000000000", "76561198012345678", "76561197960265729"]);
});
