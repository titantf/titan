// The staff board (#497): which column an item is in and where it may be
// moved, worked out from the item's own state. Pure, tested in state.test.ts.
//
// A move is offered only when the source has an action that really does it: a
// ticket's status and assignee, a report's status, GitHub's status labels.
// ./move.ts runs them.
import type { BoardColumn, BoardMoveKind } from "@hype/contracts/staff-board";
import { TICKET_STATUS } from "@hype/db";

/** A support ticket, a bug report or a player report. */
export type CaseMoveKind = Exclude<BoardMoveKind, "issue">;

export interface CaseState {
	assigned: boolean;
	/** One of TICKET_STATUS. */
	status: number;
}

/**
 * Closed: done. Staff answered last: waiting for the player. Someone is on it,
 * or the player answered: in progress. Open with nobody on it: new.
 */
export function caseColumn({ assigned, status }: CaseState): BoardColumn {
	if (status === TICKET_STATUS.closed) {
		return "done";
	}
	if (status === TICKET_STATUS.supportReply) {
		return "waiting";
	}
	return assigned || status === TICKET_STATUS.userReply ? "in-progress" : "new";
}

/**
 * The card is somewhere else than the board showed it: the player answered
 * since then, or other staff moved it. `from` is missing on an older page.
 */
export const columnChanged = (now: BoardColumn, from?: BoardColumn): boolean =>
	from !== undefined && from !== now;

/** Tickets can be given to someone, so they move both ways. */
function ticketMoves(state: CaseState): BoardColumn[] {
	const { assigned, status } = state;
	switch (caseColumn(state)) {
		case "new":
			return ["in-progress", "waiting", "done"];
		case "in-progress":
			// The player's answer keeps it in progress, whoever is on it.
			return status === TICKET_STATUS.userReply
				? ["waiting", "done"]
				: ["new", "waiting", "done"];
		case "waiting":
			return assigned
				? ["in-progress", "done"]
				: ["new", "in-progress", "done"];
		default:
			return assigned ? ["in-progress"] : ["new", "in-progress"];
	}
}

/** Reports only have a status: opened again, they are where they were. */
function reportMoves(state: CaseState): BoardColumn[] {
	const opened: BoardColumn = state.assigned ? "in-progress" : "new";
	switch (caseColumn(state)) {
		case "waiting":
			return [opened, "done"];
		case "done":
			return [opened];
		default:
			return ["waiting", "done"];
	}
}

export const caseMoves = (
	kind: CaseMoveKind,
	state: CaseState
): BoardColumn[] =>
	kind === "ticket" ? ticketMoves(state) : reportMoves(state);

/* --------------------------------- GitHub --------------------------------- */

export const IN_PROGRESS_LABEL = "status:in-progress";
export const BLOCKED_LABEL = "status:blocked";
/** Any of these: the issue waits for something or someone. */
export const WAITING_LABELS: readonly string[] = [
	BLOCKED_LABEL,
	"status:needs-decision",
	"needs-owner",
];

export interface IssueState {
	labels: readonly string[];
	open: boolean;
}

/** Waiting wins over in progress: work that is blocked is not moving. */
export function issueColumn({ labels, open }: IssueState): BoardColumn {
	if (!open) {
		return "done";
	}
	if (labels.some((label) => WAITING_LABELS.includes(label))) {
		return "waiting";
	}
	return labels.includes(IN_PROGRESS_LABEL) ? "in-progress" : "new";
}

const OPEN_COLUMNS = ["new", "in-progress", "waiting"] as const;

/** Labels only: an issue is closed by the change that fixes it, or on GitHub. */
export function issueMoves(state: IssueState): BoardColumn[] {
	if (!state.open) {
		return [];
	}
	const now = issueColumn(state);
	return OPEN_COLUMNS.filter((column) => column !== now);
}

/** The labels a move adds and takes off, given the ones the issue has. */
export function issueLabelChange(
	labels: readonly string[],
	to: BoardColumn
): { add: string[]; remove: string[] } {
	const has = (label: string) => labels.includes(label);
	const waiting = WAITING_LABELS.filter(has);
	const working = [IN_PROGRESS_LABEL].filter(has);
	if (to === "in-progress") {
		return {
			add: working.length > 0 ? [] : [IN_PROGRESS_LABEL],
			remove: waiting,
		};
	}
	if (to === "waiting") {
		return { add: waiting.length > 0 ? [] : [BLOCKED_LABEL], remove: working };
	}
	return { add: [], remove: [...working, ...waiting] };
}

const PRIORITY_PREFIX = "priority:";

/** "priority:high" → "High"; null without such a label. */
export function issuePriority(labels: readonly string[]): string | null {
	const word = labels
		.find((label) => label.startsWith(PRIORITY_PREFIX))
		?.slice(PRIORITY_PREFIX.length)
		.trim();
	return word ? word[0]?.toUpperCase() + word.slice(1) : null;
}

const URGENT = new Set(["critical", "high", "urgent"]);

/** Whether a priority or a bug's severity puts the card first. */
export const isUrgent = (priority: string | null | undefined): boolean =>
	URGENT.has((priority ?? "").toLowerCase());
