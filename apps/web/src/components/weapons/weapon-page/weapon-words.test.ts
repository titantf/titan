/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { noStageText } from "./weapon-words";

describe("noStageText", () => {
	test("a list that did not load is not a weapon without a model", () => {
		expect(noStageText("loading")).toBe("Loading the 3D view");
		expect(noStageText("failed")).toContain("Couldn't load");
		expect(noStageText("ready")).toBe("This weapon can't be shown in 3D.");
	});
});
