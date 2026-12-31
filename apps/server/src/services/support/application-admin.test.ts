// bun test apps/server/src/services/support/application-admin.test.ts
// Staff applications in their own staff section (/admin/applications,
// #1363): the rules without a database. Eligibility as the apply form checks
// it (#500), the status read from the ticket, the answers read from its
// message, the list's Mongo filter, what an edit changes, and the categories
// that leave Support.
import { describe, expect, test } from "bun:test";
import {
	applicationCategory,
	STAFF_POSITIONS,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import { ELIGIBILITY_RULES } from "@hype/contracts/staff-eligibility";
import { mongoose, TICKET_STATUS } from "@hype/db";

import { categoryGroup, inOwnSection } from "./categories";
import { SupportError } from "./errors";
import {
	addedMessage,
	applicationChanges,
	assertUndecided,
} from "./submissions/application-admin";
import {
	type ApplicantFacts,
	applicantEligibility,
	NO_FACTS,
} from "./submissions/application-eligibility";
import {
	type ApplicationDoc,
	applicationFilter,
	applicationStatus,
	parseApplicationAnswers,
} from "./submissions/application-list";
import { evaluate } from "./submissions/eligibility";

const appliedAt = new Date("2026-12-01T00:00:00Z");

/** A player who meets every requirement of every position. */
const good: ApplicantFacts = {
	role: "user",
	signals: {
		accountDays: 400,
		activeBan: false,
		activeDays: 30,
		daysSinceBan: null,
		discord: true,
		hours: 1000,
		known: {
			email: "player@example.com",
			nickname: "Player",
			steamProfile: null,
		},
		level: 60,
		staffCases: 20,
		staffDays: 400,
	},
};

const failing = (facts: ApplicantFacts) =>
	applicantEligibility("moderator", facts)
		.checks.filter((c) => !c.met)
		.map((c) => c.key);

describe("eligibility (#500)", () => {
	test("the same checklist the apply form runs, without the email", () => {
		for (const p of STAFF_POSITIONS) {
			const { checks, eligible } = evaluate(p, good.signals);
			const shown = applicantEligibility(p, good);
			expect(shown).toEqual({ checks, eligible });
			expect(shown.eligible).toBe(true);
			expect("known" in shown).toBe(false);
		}
	});

	test("a requirement the applicant misses fails on its own", () => {
		const hours = ELIGIBILITY_RULES.moderator.hours ?? 0;
		const signals = { ...good.signals, hours: hours - 1 };
		expect(failing({ ...good, signals })).toEqual(["hours"]);
		const unlinked = { ...good.signals, discord: false };
		expect(failing({ ...good, signals: unlinked })).toEqual(["discord"]);
	});

	test("an unknown account misses the moderator bars", () => {
		const result = applicantEligibility("moderator", NO_FACTS);
		expect(result.eligible).toBe(false);
		expect(result.checks.length).toBeGreaterThan(1);
	});

	test("card designers only need no ban in force", () => {
		expect(applicantEligibility("card-designer", NO_FACTS).eligible).toBe(true);
		const banned = { ...NO_FACTS.signals, activeBan: true };
		expect(
			applicantEligibility("card-designer", { ...NO_FACTS, signals: banned })
				.eligible
		).toBe(false);
	});
});

describe("status", () => {
	test("the status staff set wins", () => {
		expect(
			applicationStatus({ status: "rejected" }, TICKET_STATUS.open, "user")
		).toBe("rejected");
	});

	test("otherwise it is read from the ticket and the applicant's role", () => {
		expect(applicationStatus({}, TICKET_STATUS.open, "user")).toBe("new");
		expect(applicationStatus({}, null, "user")).toBe("new");
		expect(applicationStatus({}, TICKET_STATUS.supportReply, "user")).toBe(
			"reviewing"
		);
		expect(applicationStatus({}, TICKET_STATUS.closed, "mod")).toBe("accepted");
		expect(applicationStatus({}, TICKET_STATUS.closed, "user")).toBe(
			"rejected"
		);
		expect(
			applicationStatus({ position: "admin" }, TICKET_STATUS.closed, "mod")
		).toBe("rejected");
		expect(
			applicationStatus(
				{ acceptedAt: new Date(), position: "card-designer" },
				TICKET_STATUS.closed,
				"user"
			)
		).toBe("accepted");
	});
});

describe("answers", () => {
	test("sections, inline and block answers; the public pitch is left out", () => {
		const message = [
			"#### Public pitch\n\nVote for me\n\nListed for player support: [/apply/candidates/x](/apply/candidates/x)",
			"#### About you\n\n**Nickname**: Scout\n\n**Steam ID**: 76561198000000001\n\n**Why do you want to join?**\n\nI like the servers.\n\nAnd the people.",
			"#### Experience\n\n**Past staff work**: ",
		].join("\n\n---\n\n");
		expect(parseApplicationAnswers(message)).toEqual([
			{
				answers: [
					{ label: "Nickname", value: "Scout" },
					{ label: "Steam ID", value: "76561198000000001" },
					{
						label: "Why do you want to join?",
						value: "I like the servers.\n\nAnd the people.",
					},
				],
				title: "About you",
			},
			{
				answers: [{ label: "Past staff work", value: "" }],
				title: "Experience",
			},
		]);
	});

	test("an application added by staff, and text in no known layout", () => {
		expect(
			parseApplicationAnswers(addedMessage("Mod", "Sent on Discord"))
		).toEqual([
			{
				answers: [
					{ label: "Added by", value: "Mod, on the applicant's behalf" },
					{ label: "Application", value: "Sent on Discord" },
				],
				title: "Added by staff",
			},
		]);
		expect(parseApplicationAnswers("Hello\r\n\r\nI want to help")).toEqual([
			{
				answers: [
					{ label: "", value: "Hello" },
					{ label: "", value: "I want to help" },
				],
				title: "",
			},
		]);
		expect(parseApplicationAnswers("")).toEqual([]);
	});
});

describe("list filter", () => {
	const now = new Date("2026-12-22T00:00:00Z");

	test("no filters is everything", () => {
		expect(applicationFilter({ date: "all", role: "all" }, now)).toEqual({});
	});

	test("moderator includes rows from before positions existed", () => {
		expect(applicationFilter({ date: "all", role: "moderator" }, now)).toEqual({
			position: { $in: ["moderator", null] },
		});
		expect(applicationFilter({ date: "all", role: "hero" }, now)).toEqual({
			position: "hero",
		});
	});

	test("date is the last N days", () => {
		expect(applicationFilter({ date: "7d", role: "admin" }, now)).toEqual({
			$and: [
				{ position: "admin" },
				{ createdAt: { $gte: new Date("2026-12-15T00:00:00Z") } },
			],
		});
	});
});

describe("edits", () => {
	const doc = (patch: Partial<ApplicationDoc> = {}): ApplicationDoc => ({
		_id: new mongoose.Types.ObjectId(),
		createdAt: appliedAt,
		listed: true,
		pitch: "Old pitch",
		position: "moderator",
		ticketId: new mongoose.Types.ObjectId(),
		userId: new mongoose.Types.ObjectId(),
		...patch,
	});

	test("only what differs is changed", () => {
		expect(
			applicationChanges(doc(), { pitch: "Old pitch", status: "reviewing" })
		).toEqual({ changed: ["status"], set: { status: "reviewing" } });
	});

	test("a decision is dated, and undoing it takes the date off (#1874)", () => {
		const before = Date.now();
		const rejected = applicationChanges(doc({ status: "reviewing" }), {
			status: "rejected",
		});
		expect(rejected.changed).toEqual(["status"]);
		expect(Number(rejected.set.decidedAt)).toBeGreaterThanOrEqual(before);
		const undone = applicationChanges(
			doc({ decidedAt: appliedAt, status: "rejected" }),
			{ status: "reviewing" }
		);
		expect(undone).toEqual({
			changed: ["status"],
			set: { decidedAt: null, status: "reviewing" },
		});
		// Editing something else leaves the date alone.
		expect(
			applicationChanges(doc({ decidedAt: appliedAt, status: "rejected" }), {
				pitch: "New pitch",
				status: "rejected",
			}).set
		).toEqual({ pitch: "New pitch" });
	});

	test("another status takes back the accept of a card designer", () => {
		const accepted = doc({
			acceptedAt: appliedAt,
			decidedAt: appliedAt,
			listed: false,
			position: "card-designer",
			status: "accepted",
		});
		for (const status of ["rejected", "reviewing"] as const) {
			const { changed, set } = applicationChanges(accepted, { status });
			expect(changed).toEqual(["status"]);
			expect(set).toMatchObject({ acceptedAt: null, acceptedBy: null, status });
		}
		expect(applicationChanges(accepted, { status: "accepted" }).set).toEqual(
			{}
		);
	});

	test("a move renames the type; a move to card designer unlists", () => {
		const { changed, set } = applicationChanges(doc(), {
			position: "card-designer",
		});
		expect(changed).toEqual(["position", "listed"]);
		expect(set).toMatchObject({
			listed: false,
			position: "card-designer",
			type: "Card designer Application (December 2026)",
		});
	});

	test("listing one without an end date gives players the usual days to back it", () => {
		const before = Date.now();
		const { changed, set } = applicationChanges(doc({ listed: false }), {
			listed: true,
		});
		const days = SUPPORT_RULES.windowDays * 86_400_000;
		expect(changed).toEqual(["listed"]);
		expect(Number(set.supportClosesAt)).toBeGreaterThanOrEqual(before + days);
		expect(Number(set.supportClosesAt)).toBeLessThanOrEqual(Date.now() + days);
	});

	test("listing one again does not make its time longer", () => {
		expect(
			applicationChanges(doc({ listed: false, supportClosesAt: appliedAt }), {
				listed: true,
			})
		).toEqual({ changed: ["listed"], set: { listed: true } });
	});

	test("Accept and Decline only decide an undecided one", () => {
		for (const status of [undefined, "new", "reviewing"] as const) {
			expect(() => assertUndecided(status)).not.toThrow();
		}
		for (const status of ["accepted", "rejected"] as const) {
			expect(() => assertUndecided(status)).toThrow(SupportError);
		}
	});

	test("a card designer application cannot be listed", () => {
		expect(() =>
			applicationChanges(doc({ listed: false, position: "card-designer" }), {
				listed: true,
			})
		).toThrow(SupportError);
	});
});

describe("categories", () => {
	test("every position's applications leave the Support tickets queues", () => {
		for (const p of STAFF_POSITIONS) {
			expect(inOwnSection(applicationCategory(p))).toBe(true);
		}
	});

	test("the generic staff category has no record, so it stays in Support", () => {
		expect(inOwnSection("Applying for Staff Position")).toBe(false);
		expect(categoryGroup("Applying for Staff Position")).toBe("general");
	});
});
