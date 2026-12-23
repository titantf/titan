/// <reference types="bun" />

// The Workshop box of the Mission Maker (#1490, #1531) in every state, as the
// server would send it, and its full-width buttons on a phone.
import { describe, expect, test } from "bun:test";
import type { MissionSubmission } from "@hype/contracts/mission-submissions";
import { renderToStaticMarkup } from "react-dom/server";

import { ReviewBox, type ReviewBoxProps } from "./submit-review";

const nothing = () => undefined;

const SUBMISSION: MissionSubmission = {
	allowCopy: false,
	approvedVersion: null,
	checks: [],
	decidedAt: null,
	id: "65f000000000000000000001",
	map: "mvm_decoy",
	missionName: "mvm_decoy_night_shift",
	name: "Night Shift",
	needsRafmod: false,
	reason: null,
	result: "pending",
	submittedAt: "2026-07-01T12:00:00.000Z",
	thumbnail: "",
	tier: "normal",
	title: "Night Shift",
	version: 1,
	waves: 3,
};

const html = (props: Partial<ReviewBoxProps> = {}) =>
	renderToStaticMarkup(
		<ReviewBox
			busy={null}
			failed={false}
			loading={false}
			onRetry={nothing}
			onSend={nothing}
			onTakeBack={nothing}
			submission={null}
			{...props}
		/>
	);

describe("ReviewBox", () => {
	test("offers the first send", () => {
		const page = html();
		expect(page).toContain("Submit to Workshop");
		expect(page).not.toContain("Take back");
	});

	test("loading shows no button to press", () => {
		const page = html({ loading: true });
		expect(page).toContain("Loading the review status");
		expect(page).not.toContain("<button");
	});

	test("a failed load offers another try, not a blind send", () => {
		const page = html({ failed: true });
		expect(page).toContain("Try again");
		expect(page).not.toContain("Submit to Workshop");
	});

	test("a pending mission links to its Workshop page and can be taken back", () => {
		const page = html({ submission: SUBMISSION });
		expect(page).toContain("Pending");
		expect(page).toContain(`href="/workshop/${SUBMISSION.id}"`);
		expect(page).toContain("Take back");
		expect(page).not.toContain("Send new version");
	});

	test("asked changes show what staff wrote", () => {
		const page = html({
			submission: {
				...SUBMISSION,
				decidedAt: "2026-07-02T12:00:00.000Z",
				reason: "Wave 3 has no tank path.",
				result: "changes",
			},
		});
		expect(page).toContain("Needs changes");
		expect(page).toContain("Wave 3 has no tank path.");
		expect(page).toContain("Send new version");
	});

	test("the version on the servers is named while a newer one waits", () => {
		const page = html({
			submission: { ...SUBMISSION, approvedVersion: 1, version: 2 },
		});
		expect(page).toContain("Version 1 is on the servers");
		expect(page).toContain("version 2 waits for staff");
	});

	test("buttons fill the row on a phone and shrink on a wider screen", () => {
		expect(html()).toContain("w-full sm:w-auto");
	});
});
