import { describe, expect, test } from "bun:test";

import { GALLERY_SUBMISSION_LIMITS as LIMITS } from "@hype/contracts/gallery-submissions";

import { ApiError } from "@/lib/api-client";

import {
	fileProblem,
	leftToday,
	pixelProblem,
	screenshotRules,
	sendErrorText,
	yearFromName,
} from "./submissions";

/** What GET /status gives, from the same limits the server checks. */
const limits = {
	minHeight: LIMITS.minHeight,
	minWidth: LIMITS.minWidth,
	perDay: LIMITS.perDay,
	uploadBytes: LIMITS.uploadBytes,
};

describe("a screenshot before it is sent", () => {
	test("the file: a picture type, not empty, within the size limit", () => {
		expect(fileProblem({ size: 10, type: "image/png" }, limits)).toBeNull();
		// Some systems give no type: the server reads the bytes.
		expect(fileProblem({ size: 10, type: "" }, limits)).toBeNull();
		expect(fileProblem({ size: 10, type: "image/gif" }, limits)).toContain(
			"JPG"
		);
		expect(fileProblem({ size: 0, type: "image/png" }, limits)).toContain(
			"empty"
		);
		expect(
			fileProblem({ size: LIMITS.uploadBytes + 1, type: "image/png" }, limits)
		).toContain("8 MB");
	});

	test("the pixels: at least 720p, not larger than the wall reads", () => {
		expect(pixelProblem(1280, 720, limits)).toBeNull();
		expect(pixelProblem(7680, 2160, limits)).toBeNull();
		expect(pixelProblem(1279, 720, limits)).toContain("1279 × 720");
		expect(pixelProblem(7681, 720, limits)).toContain("too large");
		expect(pixelProblem(7680, 4320, limits)).toContain("too large");
	});

	test("an upright one is measured by its long side, as on the server", () => {
		expect(pixelProblem(720, 1280, limits)).toBeNull();
		expect(pixelProblem(1080, 1920, limits, "video")).toBeNull();
		expect(pixelProblem(720, 1279, limits)).toContain("720 × 1279");
		expect(pixelProblem(719, 1280, limits)).toContain("719 × 1280");
	});

	test("the rules say the limits the server gave", () => {
		expect(
			screenshotRules({ ...limits, minHeight: 1080, minWidth: 1920 })[0]
		).toBe("JPG, PNG or WebP, up to 8 MB and at least 1920 × 1080");
	});

	test("the year comes from Steam's own file name only", () => {
		const now = new Date("2026-06-01T00:00:00Z");
		expect(yearFromName("20190412183000_1.jpg", now)).toBe(2019);
		expect(yearFromName("best of 2019.png", now)).toBeNull();
		// A wrong clock: the form offers no year after this one.
		expect(yearFromName("20310412183000_1.jpg", now)).toBeNull();
	});

	test("what is left today never goes under zero", () => {
		expect(leftToday({ limits, usedToday: 3 })).toBe(2);
		expect(leftToday({ limits, usedToday: 6 })).toBe(0);
	});

	test("a failure says the server's reason when there is one", () => {
		expect(
			sendErrorText(new ApiError(409, "SCREENSHOT_DUPLICATE", "Already sent"))
		).toBe("Already sent");
		expect(sendErrorText(new TypeError("Failed to fetch"))).toContain(
			"Try again"
		);
	});
});
