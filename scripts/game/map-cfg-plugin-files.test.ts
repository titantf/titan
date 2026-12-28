// Some mode plugins keep settings in a config file of their own that our servers do not have. The map config sets
// them instead, and the next map gets TF2's values back. Replayed by map-cfg-loader.ts. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import {
	configsFor,
	cycleMaps,
	DB_PLUGIN,
	DODGEBALL,
	play,
	X1000,
} from "./map-cfg-loader";

const BURST_AMMO = "tf_flamethrower_burstammo";
const GIBS = "tf_playergib";
const TANK_PLUGIN = "disabled/stopthattank/tank";

describe("hub map-cfg: settings from the plugins' own config files (#4075)", () => {
	test("every Dodgeball map has free airblasts, the next map does not", () => {
		const maps = cycleMaps().filter((map) => play(map).plugins.has(DB_PLUGIN));
		expect(maps.length).toBeGreaterThan(0);
		for (const map of [...maps, DODGEBALL]) {
			expect(play(map).cvars.get(BURST_AMMO)).toBe("0");
		}
		expect(play(DODGEBALL, X1000).cvars.get(BURST_AMMO)).toBe("20");
	});

	test("every Stop That Tank map has no gibs, the next map does", () => {
		const maps = cycleMaps().filter((map) =>
			play(map).plugins.has(TANK_PLUGIN)
		);
		expect(maps.length).toBeGreaterThan(0);
		for (const map of maps) {
			expect(configsFor(map).join(" ")).toContain("stopthattank/");
			expect(play(map).cvars.get(GIBS)).toBe("0");
			expect(play(map, X1000).cvars.get(GIBS)).toBe("1");
		}
	});
});
