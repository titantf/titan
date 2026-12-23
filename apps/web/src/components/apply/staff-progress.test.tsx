/// <reference types="bun" />

// Staff application progress on the profile (#1480): the owner's alone, gone
// once they are staff, and the same rows as the apply page's checklist.
import { describe, expect, test } from "bun:test";
import type { EligibilityCheck } from "@hype/contracts/staff-eligibility";
import { renderToStaticMarkup } from "react-dom/server";

import { showsStaffProgress } from "./staff-progress";
import { StaffProgressCard } from "./staff-progress-card";

const OWN = "76561190000000001";
const OTHER = "76561190000000002";

const check = (over: Partial<EligibilityCheck> = {}): EligibilityCheck => ({
	detail: "Counted on titan servers.",
	have: 40,
	key: "hours",
	label: "Playtime",
	met: false,
	need: 100,
	unit: "hours",
	...over,
});

describe("showsStaffProgress", () => {
	test("a player sees it on their own profile only", () => {
		expect(showsStaffProgress({ role: "user", steamId: OWN }, OWN)).toBe(true);
		expect(showsStaffProgress({ role: "user", steamId: OWN }, OTHER)).toBe(
			false
		);
	});

	test("nobody signed in, or no Steam account: no card", () => {
		expect(showsStaffProgress(null, OWN)).toBe(false);
		expect(showsStaffProgress({ role: "user", steamId: null }, OWN)).toBe(
			false
		);
	});

	test("staff do not get it, on their own profile or on a player's", () => {
		for (const role of ["mod", "admin", "root"]) {
			expect(showsStaffProgress({ role, steamId: OWN }, OWN)).toBe(false);
			expect(showsStaffProgress({ role, steamId: OWN }, OTHER)).toBe(false);
		}
	});
});

describe("StaffProgressCard", () => {
	test("shows the numbers and links to the apply page", () => {
		const html = renderToStaticMarkup(
			<StaffProgressCard
				eligibility={{
					checks: [
						check(),
						check({
							have: 12,
							key: "level",
							met: true,
							need: 10,
							unit: "level",
						}),
					],
					eligible: false,
				}}
			/>
		);
		expect(html).toContain("40 h / 100 h");
		expect(html).toContain("Lv 12 / Lv 10");
		expect(html).toContain('href="/apply"');
		expect(html).not.toContain("Counted on titan servers.");
	});

	test("every requirement met: straight to the moderator form", () => {
		const html = renderToStaticMarkup(
			<StaffProgressCard
				eligibility={{
					checks: [check({ have: 100, met: true })],
					eligible: true,
				}}
			/>
		);
		expect(html).toContain('href="/apply?position=moderator"');
	});
});
