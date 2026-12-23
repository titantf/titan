import { describe, expect, test } from "bun:test";

import {
	ROLE_MARKS,
	type RoleMarkKind,
	roleMarkChatColor,
	roleMarkFor,
	roleMarkOf,
	roleMarksFor,
	staffBadgeLabel,
} from "./role-marks";

const SIX_DIGIT_HEX = /^[0-9A-F]{6}$/;

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
	const channel = (i: number) => {
		const c = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
		return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

const contrast = (a: string, b: string) => {
	const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

describe("role marks", () => {
	test("the owner is shown as Admin, with Admin's mark", () => {
		expect(roleMarkOf("root")).toBe("admin");
		expect(staffBadgeLabel("root")).toBe("Admin");
		expect(staffBadgeLabel("admin")).toBe("Admin");
		expect(staffBadgeLabel("mod")).toBe("Mod");
		expect(staffBadgeLabel("plus")).toBe("Titan+");
	});

	test("an account shows its staff role before Titan+", () => {
		expect(roleMarkFor("root", true)).toBe("admin");
		expect(roleMarkFor("mod", true)).toBe("mod");
		expect(roleMarkFor("user", true)).toBe("plus");
		expect(roleMarkFor("user", false)).toBeNull();
		expect(roleMarkFor(null, false)).toBeNull();
	});

	test("an account's own menu shows every mark: the star, then the heart", () => {
		expect(roleMarksFor("root", true)).toEqual(["admin", "plus"]);
		expect(roleMarksFor("mod", false)).toEqual(["mod"]);
		expect(roleMarksFor("user", true)).toEqual(["plus"]);
		expect(roleMarksFor("user", false)).toEqual([]);
	});

	test("no mark is called Chief Admin", () => {
		for (const mark of Object.values(ROLE_MARKS)) {
			expect(mark.label).not.toContain("Chief");
		}
	});

	test("each mark differs from the others in shape or colour", () => {
		const looks = Object.values(ROLE_MARKS).map((m) => `${m.shape} ${m.color}`);
		expect(new Set(looks).size).toBe(looks.length);
	});

	test("every colour reads on the light and the dark page (3:1)", () => {
		for (const kind of Object.keys(ROLE_MARKS) as RoleMarkKind[]) {
			const { color } = ROLE_MARKS[kind];
			expect(contrast(color, "#ffffff")).toBeGreaterThanOrEqual(3);
			expect(contrast(color, "#0a0a0a")).toBeGreaterThanOrEqual(3);
		}
	});

	test("game chat draws each mark as one symbol in a six-digit colour (#1342)", () => {
		for (const kind of Object.keys(ROLE_MARKS) as RoleMarkKind[]) {
			expect([...ROLE_MARKS[kind].glyph]).toHaveLength(1);
			expect(roleMarkChatColor(kind)).toMatch(SIX_DIGIT_HEX);
		}
		expect(roleMarkChatColor("plus")).toBe("EF4293");
	});

	test("the Contributor mark is no star, so it never reads as staff (#1342)", () => {
		expect(ROLE_MARKS.contributor.shape).not.toContain("star");
		expect(ROLE_MARKS.contributor.glyph).not.toBe(ROLE_MARKS.admin.glyph);
	});
});
