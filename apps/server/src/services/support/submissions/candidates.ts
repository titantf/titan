// Player support for staff applications (/apply/candidates).
//
// An applicant who opts in gets a public candidacy: name, avatar, position and
// a short pitch. Never the private answers (email, date of birth, country).
// Eligible players back up to SUPPORT_RULES.maxActiveSupports open candidates
// with an optional public note, or raise a private concern that only staff
// read. Staff still decide; support is a signal, not a vote count that wins.
import type {
	CandidateBoard,
	CandidateDetail,
	CandidatePerson,
	CandidateSummary,
	StaffPosition,
} from "@hype/contracts/staff-applications";
import {
	CONCERN_MAX,
	isStaffPosition,
	SUPPORT_NOTE_MAX,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import type { mongoose, StaffApplicationVoteKind } from "@hype/db";
import {
	ProfileModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { supportConflict, supportForbidden, supportNotFound } from "../errors";
import type { PersonSummary } from "../people";
import { loadPeople, personOrUnknown } from "../people";
import type { Actor } from "../tickets";
import { isStaffRole } from "../tickets";

const DAY = 86_400_000;
const BOARD_LIMIT = 100;
const SUPPORTER_LIST_LIMIT = 100;

type Oid = mongoose.Types.ObjectId;

interface CandidateRow {
	_id: Oid;
	createdAt?: Date | null;
	pitch?: string | null;
	position?: string | null;
	steamId?: string | null;
	supportClosesAt?: Date | null;
	supporters?: number | null;
	ticketId: Oid;
	userId: Oid;
}

const toPerson = (p: PersonSummary): CandidatePerson => ({
	avatar: p.avatar,
	id: p.id,
	level: p.level,
	name: p.name,
	nameColor: p.nameColor,
	steamId: p.steamId,
});

/** Ticket ids (as strings) of the given tickets that are not closed. */
async function openTickets(ids: Oid[]): Promise<Map<string, number>> {
	const rows = await SupportTicketModel.find(
		{ _id: { $in: ids }, status: { $ne: TICKET_STATUS.closed } },
		{ number: 1 }
	).lean();
	return new Map(rows.map((t) => [String(t._id), t.number as number]));
}

/** Hours on titan servers per Steam id (server playtime counter, seconds). */
async function hoursBySteam(steamIds: string[]): Promise<Map<string, number>> {
	if (steamIds.length === 0) {
		return new Map();
	}
	const rows = await ServerPlaytimeModel.find(
		{ steamId: { $in: steamIds } },
		{ steamId: 1, total: 1 }
	).lean();
	return new Map(
		rows.map((r) => [r.steamId, Math.floor((r.total ?? 0) / 3600)])
	);
}

async function joinedByUser(userIds: Oid[]): Promise<Map<string, Date>> {
	const rows = await ProfileModel.find(
		{ userId: { $in: userIds } },
		{ joinedAt: 1, userId: 1 }
	).lean();
	return new Map(
		rows
			.filter((r) => r.joinedAt)
			.map((r) => [String(r.userId), r.joinedAt as Date])
	);
}

/* ------------------------------ eligibility ------------------------------- */

/** Why `actor` can't back candidates right now, or null when they can. */
async function supportBlock(actor: Actor): Promise<string | null> {
	if (isStaffRole(actor.role)) {
		return "Staff review applications, so they don't add support.";
	}
	const [joined, hours] = await Promise.all([
		ProfileModel.findOne({ userId: actor.userId }, { joinedAt: 1 }).lean(),
		actor.steamId ? hoursBySteam([actor.steamId]) : new Map<string, number>(),
	]);
	const days = joined?.joinedAt
		? (Date.now() - joined.joinedAt.getTime()) / DAY
		: 0;
	if (days < SUPPORT_RULES.minAccountDays) {
		return `Your account needs to be ${SUPPORT_RULES.minAccountDays} days old to back a candidate.`;
	}
	const h = actor.steamId ? (hours.get(actor.steamId) ?? 0) : 0;
	if (h < SUPPORT_RULES.minHours) {
		return `Play ${SUPPORT_RULES.minHours} hours on titan servers to back a candidate (you have ${h}).`;
	}
	return null;
}

/** Open candidates the actor currently backs (window open, ticket open). */
async function activeSupportCount(userId: string): Promise<number> {
	const votes = await StaffApplicationVoteModel.find(
		{ kind: "support", userId },
		{ applicationId: 1 }
	).lean();
	if (votes.length === 0) {
		return 0;
	}
	const apps = await StaffApplicationModel.find(
		{
			_id: { $in: votes.map((v) => v.applicationId) },
			supportClosesAt: { $gt: new Date() },
		},
		{ ticketId: 1 }
	).lean();
	const open = await openTickets(apps.map((a) => a.ticketId));
	return apps.filter((a) => open.has(String(a.ticketId))).length;
}

async function viewerState(actor: Actor | null) {
	if (!actor) {
		return null;
	}
	const [reason, activeSupports] = await Promise.all([
		supportBlock(actor),
		activeSupportCount(actor.userId),
	]);
	return { activeSupports, canSupport: reason === null, reason };
}

/* --------------------------------- board ---------------------------------- */

/** The viewer's vote per application id. */
async function viewerVotes(
	viewer: Actor | null,
	ids: Oid[]
): Promise<Map<string, StaffApplicationVoteKind>> {
	const mine = new Map<string, StaffApplicationVoteKind>();
	if (!viewer || ids.length === 0) {
		return mine;
	}
	const votes = await StaffApplicationVoteModel.find(
		{ applicationId: { $in: ids }, userId: viewer.userId },
		{ applicationId: 1, kind: 1 }
	).lean();
	for (const v of votes) {
		mine.set(String(v.applicationId), v.kind as StaffApplicationVoteKind);
	}
	return mine;
}

async function summaries(
	rows: CandidateRow[],
	viewer: Actor | null
): Promise<CandidateSummary[]> {
	const now = Date.now();
	const [people, hours, joined, mine] = await Promise.all([
		loadPeople(rows.map((r) => r.userId)),
		hoursBySteam(rows.flatMap((r) => (r.steamId ? [r.steamId] : []))),
		joinedByUser(rows.map((r) => r.userId)),
		viewerVotes(
			viewer,
			rows.map((r) => r._id)
		),
	]);
	return rows.map((r) => {
		const closes = r.supportClosesAt ?? new Date(0);
		return {
			hours: r.steamId ? (hours.get(r.steamId) ?? 0) : 0,
			id: String(r._id),
			memberSince: joined.get(String(r.userId))?.toISOString() ?? null,
			person: toPerson(personOrUnknown(people, r.userId)),
			pitch: r.pitch ?? "",
			// The schema defaults to moderator; anything else unknown reads as it too.
			position: isStaffPosition(r.position) ? r.position : "moderator",
			submittedAt: (r.createdAt ?? new Date(0)).toISOString(),
			supportClosesAt: closes.toISOString(),
			supportOpen: closes.getTime() > now,
			supporters: r.supporters ?? 0,
			viewerVote: mine.get(String(r._id)) ?? null,
		};
	});
}

/** Open candidacies, most supported first. Decided ones (ticket closed) drop off. */
export async function listCandidates(
	viewer: Actor | null,
	position?: StaffPosition
): Promise<CandidateBoard> {
	const rows = (await StaffApplicationModel.find({
		listed: true,
		supportClosesAt: { $exists: true },
		...(position ? { position } : {}),
	})
		.sort({ supportClosesAt: -1 })
		.limit(BOARD_LIMIT)
		.lean()) as CandidateRow[];
	const open = await openTickets(rows.map((r) => r.ticketId));
	const live = rows.filter((r) => open.has(String(r.ticketId)));
	const [items, state] = await Promise.all([
		summaries(live, viewer),
		viewerState(viewer),
	]);
	items.sort(
		(a, b) =>
			Number(b.supportOpen) - Number(a.supportOpen) ||
			b.supporters - a.supporters ||
			a.submittedAt.localeCompare(b.submittedAt)
	);
	return { items, viewer: state };
}

async function findCandidate(id: string): Promise<CandidateRow> {
	const row = (await StaffApplicationModel.findOne({
		_id: id,
		listed: true,
		supportClosesAt: { $exists: true },
	}).lean()) as CandidateRow | null;
	if (!row) {
		throw supportNotFound("Candidate not found");
	}
	return row;
}

export async function getCandidate(
	viewer: Actor | null,
	id: string
): Promise<CandidateDetail> {
	const row = await findCandidate(id);
	const staff = isStaffRole(viewer?.role);
	const open = await openTickets([row.ticketId]);
	const ticketNumber = open.get(String(row.ticketId)) ?? null;
	if (ticketNumber === null && !staff) {
		throw supportNotFound("This application has been decided");
	}
	const votes = await StaffApplicationVoteModel.find({
		applicationId: row._id,
		...(staff ? {} : { kind: "support" }),
	})
		.sort({ _id: -1 })
		.limit(SUPPORTER_LIST_LIMIT * 2)
		.lean();
	const [[candidate], state, people] = await Promise.all([
		summaries([row], viewer),
		viewerState(viewer),
		loadPeople(votes.map((v) => v.userId)),
	]);
	const entry = (v: (typeof votes)[number]) => ({
		createdAt: (v.createdAt ?? new Date(0)).toISOString(),
		person: toPerson(personOrUnknown(people, v.userId)),
	});
	return {
		candidate: candidate as CandidateSummary,
		concerns: staff
			? votes
					.filter((v) => v.kind === "concern")
					.map((v) => ({ ...entry(v), reason: v.note ?? "" }))
			: [],
		supporterList: votes
			.filter((v) => v.kind === "support")
			.slice(0, SUPPORTER_LIST_LIMIT)
			.map((v) => ({ ...entry(v), note: v.note ?? "" })),
		ticketNumber: staff ? ticketNumber : null,
		viewer: state,
	};
}

/* --------------------------------- votes ---------------------------------- */

async function recount(applicationId: Oid) {
	const supporters = await StaffApplicationVoteModel.countDocuments({
		applicationId,
		kind: "support",
	});
	await StaffApplicationModel.updateOne(
		{ _id: applicationId },
		{ $set: { supporters } }
	);
	return supporters;
}

/** Shared gate: listed, not your own, ticket still open, you're eligible. */
async function voteGate(actor: Actor, id: string, needWindow: boolean) {
	const row = await findCandidate(id);
	if (String(row.userId) === actor.userId) {
		throw supportForbidden("You can't back or flag your own application.");
	}
	const open = await openTickets([row.ticketId]);
	const windowOpen = (row.supportClosesAt?.getTime() ?? 0) > Date.now();
	if (!open.has(String(row.ticketId)) || (needWindow && !windowOpen)) {
		throw supportConflict(
			"SUPPORT_CLOSED",
			"Support for this candidate has closed."
		);
	}
	const block = await supportBlock(actor);
	if (block) {
		throw supportForbidden(block);
	}
	const existing = await StaffApplicationVoteModel.findOne({
		applicationId: row._id,
		userId: actor.userId,
	}).lean();
	return { existing, row };
}

export async function supportCandidate(actor: Actor, id: string, note: string) {
	const { existing, row } = await voteGate(actor, id, true);
	if (existing?.kind === "concern") {
		throw supportConflict(
			"VOTE_EXISTS",
			"You raised a concern about this candidate. Withdraw it first."
		);
	}
	if (
		!existing &&
		(await activeSupportCount(actor.userId)) >= SUPPORT_RULES.maxActiveSupports
	) {
		throw supportConflict(
			"SUPPORT_LIMIT",
			`You already back ${SUPPORT_RULES.maxActiveSupports} candidates. Withdraw one to back another.`
		);
	}
	await StaffApplicationVoteModel.updateOne(
		{ applicationId: row._id, userId: actor.userId },
		{
			$set: { note: note.slice(0, SUPPORT_NOTE_MAX) },
			$setOnInsert: { createdAt: new Date(), kind: "support" },
		},
		{ upsert: true }
	);
	return { supporters: await recount(row._id), viewerVote: "support" as const };
}

export async function raiseConcern(actor: Actor, id: string, reason: string) {
	const { existing, row } = await voteGate(actor, id, false);
	if (existing?.kind === "support") {
		throw supportConflict(
			"VOTE_EXISTS",
			"You back this candidate. Withdraw your support first."
		);
	}
	await StaffApplicationVoteModel.updateOne(
		{ applicationId: row._id, userId: actor.userId },
		{
			$set: { note: reason.slice(0, CONCERN_MAX) },
			$setOnInsert: { createdAt: new Date(), kind: "concern" },
		},
		{ upsert: true }
	);
	return {
		supporters: await recount(row._id),
		viewerVote: "concern" as const,
	};
}

/**
 * Remove the actor's support or concern while the ticket is open. Support is
 * frozen once the window closes, so the count staff review can't drop.
 */
export async function withdrawVote(actor: Actor, id: string) {
	const row = await findCandidate(id);
	const open = await openTickets([row.ticketId]);
	if (!open.has(String(row.ticketId))) {
		throw supportConflict("SUPPORT_CLOSED", "This application was decided.");
	}
	const windowOpen = (row.supportClosesAt?.getTime() ?? 0) > Date.now();
	await StaffApplicationVoteModel.deleteOne({
		applicationId: row._id,
		userId: actor.userId,
		...(windowOpen ? {} : { kind: "concern" }),
	});
	return { supporters: await recount(row._id), viewerVote: null };
}
