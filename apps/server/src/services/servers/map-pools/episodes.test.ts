// Which Machine Attacks episodes are in play (#1482).
import { describe, expect, test } from "bun:test";

import { filterOf } from "../../game/challenges-contracts/law";
import { episodeInPlay, isEpisodeRule } from "./episodes";

const on = (map: string) => filterOf({ map });

describe("Machine Attacks episodes", () => {
	test("in play: an episode with a mission, and any episode", () => {
		expect(episodeInPlay(on("mvm_ma_ep3_*"))).toBe(true);
		expect(episodeInPlay(on("mvm_ma_ep*"))).toBe(true);
	});

	test("out of play: an episode with no mission", () => {
		expect(episodeInPlay(on("mvm_ma_ep99_*"))).toBe(false);
	});

	test("rules for other maps are never held back", () => {
		for (const map of ["", "*mvm_*", "mvm_decoy", "*orange*"]) {
			expect(isEpisodeRule(on(map))).toBe(false);
			expect(episodeInPlay(on(map))).toBe(true);
		}
		expect(isEpisodeRule(on("mvm_ma_ep3_*"))).toBe(true);
	});
});
