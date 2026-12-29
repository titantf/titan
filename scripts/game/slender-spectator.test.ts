// Slender Fortress and AFK players (#4925). titan-players moves an AFK player to
// spectator (arena_afk.sp). The mode puts everybody who goes there back on BLU
// half a second later, unless sf2_enable_spectator is on. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cycleMaps, play, ROOT, SF2_PLUGIN } from "./map-cfg-loader";
import { SLENDER } from "./slender-source";

const events = readFileSync(
	join(ROOT, "game", SLENDER, "sf2", "extras", "game_events.sp"),
	"utf8"
);

const GUARD =
	/if \(!g_FullyEnableSpectatorConVar\.BoolValue\)\s*\{\s*g_PlayerSwitchBlueTimer\[client\] = CreateTimer\([^;]*Timer_PlayerSwitchToBlue/u;

test("the mode only puts spectators on BLU while the setting is off", () => {
	expect(events).toMatch(GUARD);
});

test("every Slender map in the cycle leaves AFK players in spectator", () => {
	const maps = cycleMaps().filter((map) => map.startsWith("slender_"));
	expect(maps.length).toBeGreaterThan(0);
	for (const map of maps) {
		const { cvars, plugins } = play(map);
		expect(plugins.has(SF2_PLUGIN)).toBe(true);
		expect({ map, value: cvars.get("sf2_enable_spectator") }).toEqual({
			map,
			value: "1",
		});
	}
});
