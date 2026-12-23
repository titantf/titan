import { describe, expect, test } from "bun:test";

import { prettyMapName } from "../format";
import { workshopMapName } from "./workshop-names";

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

test("a running Workshop map reads as its name, without folder and id", () => {
	expect(prettyMapName("workshop/gg_badworks_v18.ugc3239201271")).toBe(
		"Badworks V18"
	);
});
