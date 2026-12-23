import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ELIGIBILITY_RULES, type EligibilityRules } from "./staff-eligibility";

const { admin, hero, moderator } = ELIGIBILITY_RULES;

/** A file of this repo, by its path from the root. */
const read = (path: string) =>
	readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

describe("staff requirements (#1509)", () => {
	test("moderator stays at or under admin on every line", () => {
		const pairs = [
			[moderator.accountDays, admin.accountDays],
			[moderator.activeDays?.days, admin.activeDays?.days],
			[moderator.cleanDays, admin.cleanDays],
			[moderator.hours, admin.hours],
			[moderator.level, admin.level],
			[Number(moderator.discord), Number(admin.discord)],
		];
		for (const [mod, adm] of pairs) {
			expect(mod ?? 0).toBeLessThanOrEqual(adm ?? 0);
		}
	});

	test("only admin asks for a moderator's record", () => {
		expect(admin.moderatorDays).toBeGreaterThan(0);
		expect(admin.staffCases?.cases).toBeGreaterThan(0);
		for (const [position, rules] of Object.entries(ELIGIBILITY_RULES)) {
			if (position !== "admin") {
				expect(rules.moderatorDays).toBeUndefined();
				expect(rules.staffCases).toBeUndefined();
			}
		}
	});
});

/** What a table shows where a position does not ask. */
const NONE = "–";
const count = (n: number | undefined) => (n === undefined ? NONE : String(n));
const days = (n: number | undefined) => (n === undefined ? NONE : `${n} days`);

/** The table row of each rule. A new rule fails the type check until it has one. */
const ROWS: Record<
	keyof EligibilityRules,
	{ cell: (r: EligibilityRules) => string; label: string }
> = {
	accountDays: { cell: (r) => days(r.accountDays), label: "Account age" },
	activeDays: {
		cell: (r) => count(r.activeDays?.days),
		label: `Days played in the last ${admin.activeDays?.window} days`,
	},
	cleanDays: { cell: (r) => days(r.cleanDays), label: "Time without a ban" },
	discord: {
		cell: (r) => (r.discord ? "yes" : NONE),
		label: "Discord linked",
	},
	hours: { cell: (r) => count(r.hours), label: "Hours on Titan servers" },
	level: { cell: (r) => count(r.level), label: "Level" },
	moderatorDays: {
		cell: (r) => days(r.moderatorDays),
		label: "Time as a moderator",
	},
	staffCases: {
		cell: (r) => count(r.staffCases?.cases),
		label: `Reports, tickets and appeals handled in the last ${admin.staffCases?.window} days`,
	},
};

/** The cells after `label`, in lower case, of every table row that has it. */
const rowsOf = (doc: string, label: string) =>
	doc
		.split("\n")
		.filter((line) => line.startsWith(`| ${label} |`))
		.map((line) =>
			line
				.split("|")
				.slice(2, -1)
				.map((cell) => cell.trim().toLowerCase())
		);

const TEAM_DAYS_RE = /at least (\d+) days on the team/g;

describe("the docs quote the staff requirements (#1509)", () => {
	const tables = [
		{
			head: "| | Moderator | Admin |",
			path: "docs/staff-roles.md",
			positions: [moderator, admin],
		},
		{
			head: "| | Moderator | Admin | Hero |",
			path: "apps/fumadocs/content/docs/help/applications.mdx",
			positions: [moderator, admin, hero],
		},
	];

	for (const { head, path, positions } of tables) {
		test(`the table in ${path}`, () => {
			const doc = read(path);
			expect(doc.split("\n").map((line) => line.trim())).toContain(head);
			for (const { cell, label } of Object.values(ROWS)) {
				expect({ label, rows: rowsOf(doc, label) }).toEqual({
					label,
					rows: [positions.map(cell)],
				});
			}
		});
	}

	test("one table row holds one window", () => {
		for (const rules of [moderator, hero]) {
			expect(rules.activeDays?.window).toBe(admin.activeDays?.window);
		}
	});

	test("the moderator pledge in the player docs", () => {
		expect(read("apps/fumadocs/content/docs/help/applications.mdx")).toContain(
			`at least **${moderator.hours} hours of playtime**`
		);
	});

	test("the help articles", () => {
		const pack = read(
			"apps/server/src/services/support/help/pack/administration.ts"
		);
		for (const line of [
			`with at least ${moderator.hours} hours of playtime.`,
			`You are a moderator now, and have been for at least ${admin.moderatorDays} days.`,
			`You handled ${admin.staffCases?.cases} reports, tickets or appeals in the last ${admin.staffCases?.window} days.`,
			`You have ${admin.hours} hours on Titan servers and played on ${admin.activeDays?.days} of the last ${admin.activeDays?.window} days.`,
			`You are level ${admin.level} or higher.`,
			`Your account is at least ${admin.accountDays} days old, with Discord linked and no bans in the last ${admin.cleanDays} days.`,
		]) {
			expect(pack).toContain(line);
		}
		const quoted = [...pack.matchAll(TEAM_DAYS_RE)].map((m) => Number(m[1]));
		expect(quoted.length).toBeGreaterThan(0);
		expect(new Set(quoted)).toEqual(new Set([Number(admin.moderatorDays)]));
	});
});
