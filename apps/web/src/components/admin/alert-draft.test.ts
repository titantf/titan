/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { SiteAlert } from "@hype/contracts/admin";

import { ApiError } from "@/lib/api-client";
import { alertPayload, newerAlert } from "./alert-draft";

const alert: SiteAlert = {
	active: true,
	background: " https://example.com/a.png ",
	color: "info",
	icon: " bullhorn ",
	key: "global",
	message: "Text",
	messageHtml: "<p>Text</p>",
	title: "Title",
	version: "2026-12-28T10:00:00.000Z",
	videoLink: "",
	videoType: "none",
};

describe("the site alert form (#4264)", () => {
	test("sends the version it was opened with", () => {
		expect(alertPayload(alert)).toEqual({
			background: "https://example.com/a.png",
			color: "info",
			icon: "bullhorn",
			message: "Text",
			title: "Title",
			version: "2026-12-28T10:00:00.000Z",
			videoLink: "",
			videoType: "none",
		});
	});

	test("finds the newer alert in a refused save only", () => {
		const refused = new ApiError(409, "ALERT_CHANGED", "Changed", { alert });
		expect(newerAlert(refused)).toEqual(alert);
		expect(
			newerAlert(new ApiError(409, "ALERT_CHANGED", "Changed"))
		).toBeNull();
		expect(newerAlert(new ApiError(400, "INVALID_VIDEO", "No"))).toBeNull();
		expect(newerAlert(new Error("offline"))).toBeNull();
	});
});
