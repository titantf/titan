/// <reference types="bun" />

// "Submit to Workshop" (#1490, #1531) in every state before the fields: the
// checks come first, and an error, a review or missing gems keep them away.
import { describe, expect, test } from "bun:test";
import type { MissionSubmission } from "@hype/contracts/mission-submissions";
import { renderToStaticMarkup } from "react-dom/server";

import { SubmitView, type SubmitViewProps } from "./mission-submit-form";
import { firstValues } from "./mission-submit-state";

const nothing = () => undefined;

const PENDING: MissionSubmission = {
	allowCopy: false,
	approvedVersion: 1,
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
	version: 2,
	waves: 3,
};

const start = (submission: MissionSubmission | null) => ({
	checks: [],
	entry: null,
	submission,
	values: firstValues("Night Shift"),
});

const html = (props: Partial<SubmitViewProps>) =>
	renderToStaticMarkup(
		<SubmitView
			checks={[]}
			gems={10}
			makerHref="/studio/missions?m=abc"
			onChange={nothing}
			onSend={nothing}
			sending={false}
			start={start(null)}
			values={firstValues("Night Shift")}
			{...props}
		/>
	);

describe("SubmitView", () => {
	test("problems are listed and announced, without fields to fill in", () => {
		const page = html({
			checks: [{ level: "error", message: "Wave 2 has no robots" }],
		});
		expect(page).toContain('role="alert"');
		expect(page).toContain("Wave 2 has no robots");
		expect(page).toContain("Open in the Mission Maker");
		expect(page).not.toContain("<form");
	});

	test("the Mission Maker itself offers no link to itself", () => {
		const page = html({
			checks: [{ level: "error", message: "Wave 2 has no robots" }],
			makerHref: null,
		});
		expect(page).not.toContain("Open in the Mission Maker");
	});

	test("a mission in review has no form, but a link to its page", () => {
		const page = html({ start: start(PENDING) });
		expect(page).toContain("waits for staff");
		expect(page).toContain(`href="/workshop/${PENDING.id}"`);
		expect(page).not.toContain("<form");
	});

	test("too few gems are said before anything is filled in", () => {
		const page = html({ gems: 9 });
		expect(page).toContain("They are not spent.");
		expect(page).not.toContain("<form");
	});
});
