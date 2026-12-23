/// <reference types="bun" />

// A mission's Workshop page (#1531): what everyone reads, what only its maker
// reads, and when it can be opened as a copy.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { MissionAside, MissionSections } from "./mission-detail";
import type { WorkshopMissionView } from "./types";

const ID = "65f000000000000000000001";

const mission: WorkshopMissionView = {
	allowCopy: true,
	approvedVersion: null,
	canReview: false,
	checks: [],
	credits: 1000,
	map: "mvm_decoy",
	needsRafmod: true,
	servers: [],
	slug: null,
	tier: "advanced",
	version: 1,
	waveList: [
		{ credits: 400, robots: 12, tanks: 0 },
		{ credits: 600, robots: 20, tanks: 1 },
	],
};

const nothing = () => undefined;

const sections = (change: Partial<WorkshopMissionView> = {}) =>
	renderToStaticMarkup(<MissionSections mission={{ ...mission, ...change }} />);

const aside = (change: Partial<WorkshopMissionView> = {}, own = false) =>
	renderToStaticMarkup(
		<MissionAside
			id={ID}
			mission={{ ...mission, ...change }}
			onChanged={nothing}
			own={own}
			result="pending"
		/>
	);

describe("the sections of a mission", () => {
	test("each wave says its robots, tanks and credits", () => {
		const html = sections();
		expect(html).toContain("2 waves");
		expect(html).toContain("Wave 1");
		expect(html).toContain("12 robots, 400 credits");
		expect(html).toContain("20 robots, 1 tank, 600 credits");
	});

	test("servers show once a version was accepted", () => {
		expect(sections()).not.toContain("Play it on");
		expect(sections({ approvedVersion: 1 })).toContain("No server has this");
		const html = sections({
			approvedVersion: 1,
			servers: [{ id: "65f0000000000000000000aa", name: "MvM Chicago" }],
		});
		expect(html).toContain('href="/servers/65f0000000000000000000aa"');
		expect(html).toContain("MvM Chicago");
	});

	test("checks show only when the API sent some", () => {
		expect(sections()).not.toContain("Checks");
		expect(
			sections({ checks: [{ level: "warning", message: "Wave 2 is empty" }] })
		).toContain("Wave 2 is empty");
	});
});

describe("the side column of a mission", () => {
	test("a player can open a copy when its maker allows it", () => {
		expect(aside()).toContain(`/studio/missions?copy=${ID}`);
		expect(aside({ allowCopy: false })).not.toContain("copy=");
	});

	test("its maker opens the saved mission, not a copy", () => {
		const html = aside({ slug: "abc123" }, true);
		expect(html).toContain("/studio/missions?m=abc123");
		expect(html).not.toContain("copy=");
	});

	test("it says which version plays while a new one waits", () => {
		expect(aside({ approvedVersion: 1, version: 2 })).toContain(
			"Version 1 is on the servers, version 2 waits for staff."
		);
	});
});
