import { describe, expect, test } from "bun:test";

import { prettyMapName } from "../format";
import { workshopMapName, workshopVoteName } from "./workshop-names";

describe("workshopMapName", () => {
	test("a Workshop id becomes the map's name, in both spellings", () => {
		expect(workshopMapName("workshop_3239201271")).toBe("gg_badworks_v18");
		expect(workshopMapName("workshop/3239201271")).toBe("gg_badworks_v18");
	});

	test("an unknown id and a plain name stay as they are", () => {
		expect(workshopMapName("workshop_1")).toBe("workshop_1");
		expect(workshopMapName("SlideRace")).toBe("SlideRace");
		expect(workshopMapName("workshop/gg_x.ugc3239201271")).toBe(
			"workshop/gg_x.ugc3239201271"
		);
	});
});

describe("workshopVoteName", () => {
	test("the file name of an older version becomes the name now (#3886)", () => {
		expect(workshopVoteName("workshop_2703770791", "arena_carfall")).toBe(
			"car_fall"
		);
		expect(
			workshopVoteName(
				"workshop_3854437318",
				"br_bigcity_royale_v5 (Battle Royale)"
			)
		).toBe("br_bigcity_royale_v7 (Battle Royale)");
	});

	test("words that staff wrote, unknown ids and other maps stay", () => {
		expect(workshopVoteName("workshop_2703770791", "Car Fall")).toBe(
			"Car Fall"
		);
		expect(workshopVoteName("workshop_1", "arena_old")).toBe("arena_old");
		expect(workshopVoteName("pl_upward", "pl_old")).toBe("pl_old");
	});
});

test("a running Workshop map reads as its name, without folder and id", () => {
	expect(prettyMapName("workshop/gg_badworks_v18.ugc3239201271")).toBe(
		"Badworks"
	);
});
