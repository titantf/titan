/// <reference types="bun" />

// The comparison table asks for what the server checks (#1509), and the admin
// card sends a player who isn't a moderator to the moderator application.
import { describe, expect, test } from "bun:test";
import { ELIGIBILITY_RULES } from "@hype/contracts/staff-eligibility";
import { renderToStaticMarkup } from "react-dom/server";

import { AdminAfterModerator } from "./admin-after-moderator";
import { RoleCompare } from "./role-compare";
import { REQUIREMENT_ROWS } from "./role-requirements";

const row = (label: string) => REQUIREMENT_ROWS.find((r) => r.label === label);

describe("requirements in the comparison table", () => {
	test("the numbers are the server's rules", () => {
		const { admin, moderator } = ELIGIBILITY_RULES;
		expect(row("Level")).toMatchObject({
			admin: String(admin.level),
			moderator: String(moderator.level),
		});
		expect(row("Time as a moderator")).toMatchObject({
			admin: `${admin.moderatorDays} days`,
			moderator: null,
		});
	});

	test("the notes name the windows the server uses", () => {
		for (const r of Object.values(ELIGIBILITY_RULES)) {
			expect(r.activeDays?.window ?? 30).toBe(30);
			expect(r.staffCases?.window ?? 30).toBe(30);
		}
	});

	test("every row is in the table", () => {
		const html = renderToStaticMarkup(<RoleCompare />);
		for (const r of REQUIREMENT_ROWS) {
			expect(html).toContain(r.label);
		}
	});
});

describe("AdminAfterModerator", () => {
	test("links to the moderator application while it is open to them", () => {
		const open = renderToStaticMarkup(<AdminAfterModerator canApply />);
		expect(open).toContain("Admin comes after Moderator");
		expect(open).toContain("/apply?position=moderator");
		const waiting = renderToStaticMarkup(
			<AdminAfterModerator canApply={false} />
		);
		expect(waiting).not.toContain("/apply?position=moderator");
	});
});
