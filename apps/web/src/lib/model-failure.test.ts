import { describe, expect, spyOn, test } from "bun:test";

import { classOfModelUrl, reportModelFailure } from "./model-failure";

describe("model failure", () => {
	test("a converted player model names its class, the Demoman's as demo", () => {
		expect(
			classOfModelUrl("/assets/tf2/spike/models__player__soldier.glb")
		).toBe("soldier");
		expect(classOfModelUrl("/assets/tf2/real/models__player__demo.glb")).toBe(
			"demoman"
		);
		expect(
			classOfModelUrl(
				"/assets/tf2/real/models__player__items__demo__demo_cap.glb"
			)
		).toBeNull();
		expect(classOfModelUrl("/assets/tf/classes/soldier.glb")).toBeNull();
	});

	test("each view logs and reports once per page load", () => {
		const warn = spyOn(console, "warn").mockImplementation(() => undefined);
		const reports: string[] = [];
		const report = (error: Error) => {
			reports.push(error.message);
			return true;
		};
		try {
			expect(reportModelFailure("test view", new Error("404"), report)).toBe(
				true
			);
			expect(reportModelFailure("test view", "again", report)).toBe(false);
			expect(reportModelFailure("other view", "gone", report)).toBe(true);
			expect(reports).toEqual([
				"3D model did not load in test view: 404",
				"3D model did not load in other view: gone",
			]);
			expect(warn).toHaveBeenCalledTimes(2);
		} finally {
			warn.mockRestore();
		}
	});
});
