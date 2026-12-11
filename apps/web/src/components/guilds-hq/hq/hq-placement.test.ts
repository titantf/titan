/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { panelPlacement } from "./hq-placement";

describe("HQ panel placement", () => {
	test("with every part the layout is the designed one", () => {
		expect(
			panelPlacement({ level: true, rival: true, tools: true, trophies: true })
		).toEqual({
			activity: "lg:col-start-3 lg:row-start-3",
			level: "lg:col-start-3 lg:row-start-2",
			members: "lg:col-span-2 lg:col-start-1 lg:row-start-1",
			rival: "lg:col-start-3 lg:row-start-1",
			tools: "lg:col-span-2 lg:col-start-1 lg:row-start-3",
			trophies: "lg:col-span-2 lg:col-start-1 lg:row-start-2",
		});
		expect(
			panelPlacement({ level: true, rival: true, tools: false, trophies: true })
				.activity
		).toBe("lg:col-span-3 lg:row-start-3");
	});

	test("the members alone take the whole width", () => {
		expect(
			panelPlacement({
				level: false,
				rival: false,
				tools: false,
				trophies: false,
			}).members
		).toBe("lg:col-span-3 lg:row-start-1");
	});
});
