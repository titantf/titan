// What each staff role asks of an account, side by side for the comparison
// table on /apply. The numbers are ELIGIBILITY_RULES, the ones the server
// checks (#500, #1509), so the table and the checklist can't disagree.
import {
	ELIGIBILITY_RULES,
	type EligibilityRules,
} from "@hype/contracts/staff-eligibility";

export interface RequirementRow {
	/** What admin asks for; null: nothing. */
	admin: string | null;
	label: string;
	moderator: string | null;
	note?: string;
}

const days = (n: number | undefined) => (n ? `${n} days` : null);
const count = (n: number | undefined) => (n ? String(n) : null);

const LINES: readonly {
	label: string;
	note?: string;
	of: (rules: EligibilityRules) => string | null;
}[] = [
	{ label: "Time as a moderator", of: (r) => days(r.moderatorDays) },
	{
		label: "Reports, tickets and appeals handled",
		note: "In the last 30 days",
		of: (r) => count(r.staffCases?.cases),
	},
	{ label: "Hours on Titan servers", of: (r) => count(r.hours) },
	{
		label: "Days played",
		note: "In the last 30 days",
		of: (r) => count(r.activeDays?.days),
	},
	{ label: "Level", of: (r) => count(r.level) },
	{ label: "Account age", of: (r) => days(r.accountDays) },
	{ label: "Discord linked", of: (r) => (r.discord ? "Yes" : null) },
	{ label: "Time without a ban", of: (r) => days(r.cleanDays) },
];

export const REQUIREMENT_ROWS: readonly RequirementRow[] = LINES.map(
	({ label, note, of }) => ({
		admin: of(ELIGIBILITY_RULES.admin),
		label,
		moderator: of(ELIGIBILITY_RULES.moderator),
		note,
	})
);
