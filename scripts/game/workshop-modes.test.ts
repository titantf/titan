// Workshop maps get the config of their real file name (issues #3886 and #3808). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import {
	cycleMaps,
	DODGEBALL,
	groupMaps,
	play,
	type Server,
	X1000,
	X1000_PLUGIN,
} from "./map-cfg-loader";

describe("hub map-cfg: the mode of a Workshop map (issue #3886)", () => {
	test("every map of the x1000 list runs x1000, not another mode of its prefix (#3886)", () => {
		const maps = groupMaps("x1000");
		expect(maps).toContain("ctf_2bridgefort");
		for (const map of maps) {
			const s = play(DODGEBALL, map);
			expect(`${map}: ${s.plugins.has(X1000_PLUGIN)}`).toBe(`${map}: true`);
			expect([...s.plugins].filter((p) => p.includes("mannvsmann"))).toEqual(
				[]
			);
		}
	});

	test("Battle Fortress has the grappling hook it asks for, the next map has TF2's (#3808)", () => {
		const hook = (s: Server) =>
			["enable", "move_speed", "projectile_speed", "max_distance", "fire_delay"]
				.map((name) => s.cvars.get(`tf_grapplinghook_${name}`))
				.join();
		const map = cycleMaps().find((name) =>
			name.startsWith("cp_battlefortress")
		);
		expect(map).toBeDefined();
		expect(hook(play(X1000, map ?? ""))).toBe("1,3000,2000,3200,2");
		expect(hook(play(map ?? "", DODGEBALL))).toBe("0,750,1500,2000,0.5");
	});
});
