import { describe, expect, test } from "bun:test";

import { missionDifficulty, shownTier } from "./mission-difficulty";

const onDecoy = (id: string) => ({
	id,
	map: "mvm_decoy",
	tier: "other" as const,
});

describe("the difficulty of a mission", () => {
	test("is the one of our lists, whatever its file is called", () => {
		const mission = { ...onDecoy("mvm_decoy_adv_x"), tier: "expert" as const };
		expect(shownTier(mission)).toBe("expert");
		expect(missionDifficulty(mission)).toBe("Expert");
	});

	test("comes from the file's name for a mission on none of them", () => {
		expect(shownTier(onDecoy("mvm_decoy_adv_doe"))).toBe("advanced");
		expect(shownTier(onDecoy("int_doe"))).toBe("intermediate");
		expect(missionDifficulty(onDecoy("mvm_decoy_adv_doe"))).toBe("Advanced");
	});

	test("is unknown when the file does not say it", () => {
		expect(shownTier(onDecoy("mvm_decoy_doe_adv"))).toBe("other");
		expect(missionDifficulty(onDecoy("mvm_decoy_doe_adv"))).toBeNull();
	});
});
