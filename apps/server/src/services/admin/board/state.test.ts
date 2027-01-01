// The staff board (#497): the column of every item state, and the moves that
// are offered from there.
import { describe, expect, test } from "bun:test";
import {
	type BoardCard,
	type BoardMoveInput,
	boardMoveInput,
} from "@hype/contracts/staff-board";
import { TICKET_STATUS } from "@hype/db";

import { boardOrder, boardSearch, buildBoard } from "./board";
import {
	type CaseState,
	caseColumn,
	caseMoves,
	columnChanged,
	issueColumn,
	issueLabelChange,
	issueMoves,
	issuePriority,
	isUrgent,
} from "./state";

const { closed, open, supportReply, userReply } = TICKET_STATUS;
const state = (status: number, assigned = false): CaseState => ({
	assigned,
	status,
});

describe("tickets and reports", () => {
	test("the column follows the status and the assignee", () => {
		expect(caseColumn(state(open))).toBe("new");
		expect(caseColumn(state(open, true))).toBe("in-progress");
		expect(caseColumn(state(userReply))).toBe("in-progress");
		expect(caseColumn(state(supportReply))).toBe("waiting");
		expect(caseColumn(state(supportReply, true))).toBe("waiting");
		expect(caseColumn(state(closed, true))).toBe("done");
	});

	test("a ticket can be taken, put to waiting, closed and opened again", () => {
		expect(caseMoves("ticket", state(open))).toEqual([
			"in-progress",
			"waiting",
			"done",
		]);
		expect(caseMoves("ticket", state(open, true))).toContain("new");
		expect(caseMoves("ticket", state(closed))).toEqual(["new", "in-progress"]);
		expect(caseMoves("ticket", state(closed, true))).toEqual(["in-progress"]);
	});

	test("the player's answer cannot be put back to New", () => {
		expect(caseMoves("ticket", state(userReply, true))).toEqual([
			"waiting",
			"done",
		]);
	});

	test("a card the player answered since the board was read is not where it was", () => {
		const now = caseColumn(state(userReply));
		expect(columnChanged(now, "waiting")).toBe(true);
		expect(columnChanged(now, "in-progress")).toBe(false);
		expect(columnChanged(now)).toBe(false);
		const move = { kind: "ticket", number: 12, to: "done" };
		expect(boardMoveInput.parse(move)).toEqual(move as BoardMoveInput);
		expect(boardMoveInput.parse({ ...move, from: "waiting" }).from).toBe(
			"waiting"
		);
	});

	test("a report has no way to be taken, only a status", () => {
		for (const kind of ["bug", "report"] as const) {
			expect(caseMoves(kind, state(open))).toEqual(["waiting", "done"]);
			expect(caseMoves(kind, state(supportReply))).toEqual(["new", "done"]);
			expect(caseMoves(kind, state(closed, true))).toEqual(["in-progress"]);
		}
	});

	test("no move leads to the column the card is in", () => {
		for (const kind of ["bug", "report", "ticket"] as const) {
			for (const status of Object.values(TICKET_STATUS)) {
				for (const assigned of [false, true]) {
					const s = state(status, assigned);
					expect(caseMoves(kind, s)).not.toContain(caseColumn(s));
				}
			}
		}
	});
});

describe("GitHub issues", () => {
	const issue = (...labels: string[]) => ({ labels, open: true });

	test("the column follows the status labels", () => {
		expect(issueColumn(issue("type:bug"))).toBe("new");
		expect(issueColumn(issue("status:in-progress"))).toBe("in-progress");
		expect(issueColumn(issue("needs-owner"))).toBe("waiting");
		expect(issueColumn(issue("status:in-progress", "status:blocked"))).toBe(
			"waiting"
		);
		expect(issueColumn({ labels: ["status:blocked"], open: false })).toBe(
			"done"
		);
	});

	test("an open issue moves between the open columns, a closed one stays", () => {
		expect(issueMoves(issue())).toEqual(["in-progress", "waiting"]);
		expect(issueMoves({ labels: [], open: false })).toEqual([]);
	});

	test("a move ends in its column, whatever labels there were", () => {
		const sets = [
			[],
			["status:in-progress"],
			["needs-owner", "status:blocked"],
			["status:in-progress", "status:needs-decision", "area:web"],
		];
		for (const labels of sets) {
			for (const to of ["new", "in-progress", "waiting"] as const) {
				const { add, remove } = issueLabelChange(labels, to);
				const after = [...labels.filter((l) => !remove.includes(l)), ...add];
				expect(issueColumn({ labels: after, open: true })).toBe(to);
				expect(after.includes("area:web")).toBe(labels.includes("area:web"));
			}
		}
	});

	test("priority labels", () => {
		expect(issuePriority(["area:web", "priority:high"])).toBe("High");
		expect(issuePriority(["area:web"])).toBeNull();
		expect(isUrgent("High")).toBe(true);
		expect(isUrgent("Low")).toBe(false);
		expect(isUrgent(null)).toBe(false);
	});
});

const card = (fields: Partial<BoardCard>): BoardCard => ({
	assignees: [],
	column: "new",
	detail: null,
	href: null,
	issue: null,
	key: `ticket:${fields.number ?? 1}`,
	kind: "ticket",
	label: `Ticket #${fields.number ?? 1}`,
	labels: [],
	moves: [],
	number: 1,
	priority: null,
	source: "ticket",
	title: "Crate gave nothing",
	updatedAt: "2026-12-24T10:00:00.000Z",
	urgent: false,
	where: null,
	...fields,
});

describe("the board", () => {
	const issue = card({
		key: "issue:12",
		kind: "issue",
		label: "Issue #12",
		moves: ["in-progress", "waiting"],
		number: 12,
		source: "github",
		title: "Board on phones",
	});
	const items = [
		card({ number: 123 }),
		issue,
		card({ column: "done", number: 5 }),
	];
	const github = { enabled: true, syncedAt: null };
	const snapshot = { cut: [], github, items };

	test("search needs every word, and #12 is not #123", () => {
		expect(items.filter(boardSearch("#12"))).toEqual([issue]);
		expect(items.filter(boardSearch("PHONES board"))).toEqual([issue]);
		expect(items.filter(boardSearch("phones crate"))).toEqual([]);
		expect(items.filter(boardSearch(" "))).toHaveLength(3);
	});

	test("urgent cards come first, then the newest", () => {
		const old = card({ number: 1, updatedAt: "2026-12-01T00:00:00.000Z" });
		const urgent = card({ ...old, key: "ticket:2", urgent: true });
		const fresh = card({ number: 3 });
		expect([old, fresh, urgent].sort(boardOrder)).toEqual([urgent, fresh, old]);
	});

	test("a source filter narrows the columns, not the counts", () => {
		const board = buildBoard(snapshot, "admin", {
			limit: 30,
			source: "github",
		});
		expect(board.columns.map((c) => c.total)).toEqual([1, 0, 0, 0]);
		expect(board.open).toEqual({ discord: 0, forum: 0, github: 1, ticket: 1 });
	});

	test("a column shows its first cards and says how many there are", () => {
		const [first] = buildBoard(snapshot, "mod", { limit: 1 }).columns;
		expect(first?.cards).toHaveLength(1);
		expect(first?.total).toBe(2);
	});

	test("only an admin with a GitHub token may move an issue", () => {
		const movesOf = (role: string, enabled: boolean) => {
			const board = buildBoard(
				{ ...snapshot, github: { enabled, syncedAt: null } },
				role,
				{ limit: 30, source: "github" }
			);
			return board.columns[0]?.cards[0];
		};
		expect(movesOf("admin", true)?.moves).toEqual(["in-progress", "waiting"]);
		expect(movesOf("mod", true)?.moves).toEqual([]);
		expect(movesOf("mod", true)?.where).toContain("Admins");
		expect(movesOf("admin", false)?.moves).toEqual([]);
	});
});
