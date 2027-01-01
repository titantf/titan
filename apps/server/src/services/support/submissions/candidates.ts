// Player support for staff applications (/apply/candidates).
//
// An applicant who opts in gets a public candidacy: name, avatar, position and
// a short pitch. Never the private answers (email, date of birth, country).
// Eligible players back up to SUPPORT_RULES.maxActiveSupports open candidates
// with an optional public note, or raise a private concern that only staff
// read. Staff still decide; support is a signal, not a vote count that wins.
import {
	APPLICATION_STATUSES,
	type ApplicationStatus,
	isDecidedApplicationStatus,
} from "@hype/contracts/application-text";
import {
	type CandidateBoard,
	type CandidateDetail,
	type CandidatePerson,
	type CandidateSummary,
	CONCERN_MAX,
	isStaffPosition,
	type StaffPosition,
	SUPPORT_NOTE_MAX,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import {
	type mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	type StaffApplicationVoteKind,
	StaffApplicationVoteModel,
	TICKET_STATUS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { joinDateOrNull } from "../../core/join-date";
import { casesById } from "../cases";
import { supportConflict, supportForbidden, supportNotFound } from "../errors";
import { LOCK_TX, lockSends } from "../mongo";
import { loadPeople, type PersonSummary, personOrUnknown } from "../people";
import { type Actor, isStaffRole } from "../tickets";
import { accountAgeDays } from "./eligibility";

const BOARD_LIMIT = 100;
const SUPPORTER_LIST_LIMIT = 100;
const CONCERN_LIST_LIMIT = 200;

const DECIDED_STATUSES = APPLICATION_STATUSES.filter(
	isDecidedApplicationStatus
);

type ClientSession = mongoose.ClientSession;
type Oid = mongoose.Types.ObjectId;

interface CandidateRow {
	_id: Oid;
	createdAt?: Date | null;
	pitch?: string | null;
	position?: string | null;
	status?: ApplicationStatus;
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
	rebirths: p.rebirths,
	steamId: p.steamId,
});

/**
 * Numbers of the conversations of the applications staff still have to decide,
 * by id. An accepted or rejected one is over, also while its conversation is
 * open: staff write the reason there after the decision.
 */
async function openThreads(
	apps: Pick<CandidateRow, "status" | "ticketId">[]
): Promise<Map<string, number>> {
	const threads = await casesById(
		apps
			.filter((a) => !isDecidedApplicationStatus(a.status))
			.map((a) => a.ticketId)
	);
	return new Map(
		[...threads]
			.filter(([, t]) => t.status !== TICKET_STATUS.closed)
			.map(([id, t]) => [id, t.number])
	);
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
		rows.flatMap((r) => {
			const joined = joinDateOrNull(r.joinedAt);
			return joined ? [[String(r.userId), joined] as const] : [];
		})
	);
}

/* ------------------------------ eligibility ------------------------------- */

/** Why `actor` can't back candidates right now, or null when they can. */
async function supportBlock(actor: Actor): Promise<string | null> {
	if (isStaffRole(actor.role)) {
		return "Staff review applications, so they don't add support.";
	}
	const [profile, hours] = await Promise.all([
		ProfileModel.findOne(
			{ userId: actor.userId },
			{ joinedAt: 1, legacyId: 1 }
		).lean<{ joinedAt?: Date | null; legacyId?: unknown }>(),
		actor.steamId ? hoursBySteam([actor.steamId]) : new Map<string, number>(),
	]);
	if (accountAgeDays(profile, Date.now()) < SUPPORT_RULES.minAccountDays) {
		return `Your account needs to be ${SUPPORT_RULES.minAccountDays} days old to back a candidate.`;
	}
	const h = actor.steamId ? (hours.get(actor.steamId) ?? 0) : 0;
	if (h < SUPPORT_RULES.minHours) {
		return `Play ${SUPPORT_RULES.minHours} hours on Titan servers to back a candidate (you have ${h}).`;
	}
	return null;
}

/**
 * Open candidates the actor currently backs (window open, application open).
 * One that staff took off the list is not counted: nobody can withdraw there.
 */
async function activeSupportCount(
	userId: string,
	session?: ClientSession
): Promise<number> {
	const votes = await StaffApplicationVoteModel.find(
		{ kind: "support", userId },
		{ applicationId: 1 }
	)
		.session(session ?? null)
		.lean();
	if (votes.length === 0) {
		return 0;
	}
	const apps = await StaffApplicationModel.find(
		{
			_id: { $in: votes.map((v) => v.applicationId) },
			listed: true,
			supportClosesAt: { $gt: new Date() },
		},
		{ status: 1, ticketId: 1 }
	).lean<Pick<CandidateRow, "status" | "ticketId">[]>();
	const open = await openThreads(apps);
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

/**
 * Open candidacies, most supported first. Decided or closed ones drop off
 * before the limit: they stay listed, and would take the places of open ones
 * (#6197).
 */
export async function listCandidates(
	viewer: Actor | null,
	position?: StaffPosition
): Promise<CandidateBoard> {
	const rows = (await StaffApplicationModel.find({
		listed: true,
		status: { $nin: DECIDED_STATUSES },
		supportClosesAt: { $exists: true },
		...(position ? { position } : {}),
	})
		.sort({ supportClosesAt: -1 })
		.lean()) as CandidateRow[];
	const open = await openThreads(rows);
	const live = rows
		.filter((r) => open.has(String(r.ticketId)))
		.slice(0, BOARD_LIMIT);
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

/** The newest votes of one kind on an application. */
const newestVotes = (
	applicationId: Oid,
	kind: StaffApplicationVoteKind,
	limit: number
) =>
	StaffApplicationVoteModel.find({ applicationId, kind })
		.sort({ _id: -1 })
		.limit(limit)
		.lean();

export async function getCandidate(
	viewer: Actor | null,
	id: string
): Promise<CandidateDetail> {
	const row = await findCandidate(id);
	const staff = isStaffRole(viewer?.role);
	const open = await openThreads([row]);
	const ticketNumber = open.get(String(row.ticketId)) ?? null;
	if (ticketNumber === null && !staff) {
		throw supportNotFound("This application has been decided");
	}
	// Each kind has its own limit: many supporters must not push the concerns
	// out of what staff read (#6198).
	const [supports, concerns] = await Promise.all([
		newestVotes(row._id, "support", SUPPORTER_LIST_LIMIT),
		staff ? newestVotes(row._id, "concern", CONCERN_LIST_LIMIT) : [],
	]);
	const [[candidate], state, people] = await Promise.all([
		summaries([row], viewer),
		viewerState(viewer),
		loadPeople([...supports, ...concerns].map((v) => v.userId)),
	]);
	const entry = (v: (typeof supports)[number]) => ({
		createdAt: (v.createdAt ?? new Date(0)).toISOString(),
		person: toPerson(personOrUnknown(people, v.userId)),
	});
	return {
		candidate: candidate as CandidateSummary,
		concerns: concerns.map((v) => ({ ...entry(v), reason: v.note ?? "" })),
		supporterList: supports.map((v) => ({ ...entry(v), note: v.note ?? "" })),
		ticketNumber: staff ? ticketNumber : null,
		viewer: state,
	};
}

/* --------------------------------- votes ---------------------------------- */

/**
 * Store one vote and the new number of supporters. Votes of one player at once
 * (two tabs) run one after the other, so `write` sees the earlier ones. Two
 * players at once write the same number, so one of them runs again.
 */
const storeVote = (
	actor: Actor,
	applicationId: Oid,
	write: (session: ClientSession) => Promise<unknown>
): Promise<number> =>
	withTransaction(async (session) => {
		await lockSends(`candidate-votes:${actor.userId}`, session);
		await write(session);
		const supporters = await StaffApplicationVoteModel.countDocuments({
			applicationId,
			kind: "support",
		}).session(session);
		await StaffApplicationModel.updateOne(
			{ _id: applicationId },
			{ $set: { supporters } },
			{ session }
		);
		return supporters;
	}, LOCK_TX);

/** What the actor said about this candidate so far. */
const ownVote = (actor: Actor, applicationId: Oid, session: ClientSession) =>
	StaffApplicationVoteModel.findOne({ applicationId, userId: actor.userId })
		.session(session)
		.lean();

/** Shared gate: listed, not your own, still open, you're eligible. */
async function voteGate(actor: Actor, id: string, needWindow: boolean) {
	const row = await findCandidate(id);
	if (String(row.userId) === actor.userId) {
		throw supportForbidden("You can't back or flag your own application.");
	}
	const open = await openThreads([row]);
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
	return row;
}

export async function supportCandidate(actor: Actor, id: string, note: string) {
	const row = await voteGate(actor, id, true);
	const supporters = await storeVote(actor, row._id, async (session) => {
		const existing = await ownVote(actor, row._id, session);
		if (existing?.kind === "concern") {
			throw supportConflict(
				"VOTE_EXISTS",
				"You raised a concern about this candidate. Withdraw it first."
			);
		}
		if (
			!existing &&
			(await activeSupportCount(actor.userId, session)) >=
				SUPPORT_RULES.maxActiveSupports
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
			{ session, upsert: true }
		);
	});
	return { supporters, viewerVote: "support" as const };
}

export async function raiseConcern(actor: Actor, id: string, reason: string) {
	const row = await voteGate(actor, id, false);
	const supporters = await storeVote(actor, row._id, async (session) => {
		const existing = await ownVote(actor, row._id, session);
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
			{ session, upsert: true }
		);
	});
	return { supporters, viewerVote: "concern" as const };
}

/**
 * Remove the actor's support or concern while the application is open. Support is
 * frozen once the window closes, so the count staff review can't drop.
 */
export async function withdrawVote(actor: Actor, id: string) {
	const row = await findCandidate(id);
	const open = await openThreads([row]);
	if (!open.has(String(row.ticketId))) {
		throw supportConflict("SUPPORT_CLOSED", "This application was decided.");
	}
	const windowOpen = (row.supportClosesAt?.getTime() ?? 0) > Date.now();
	const supporters = await storeVote(actor, row._id, (session) =>
		StaffApplicationVoteModel.deleteOne(
			{
				applicationId: row._id,
				userId: actor.userId,
				...(windowOpen ? {} : { kind: "concern" }),
			},
			{ session }
		)
	);
	return { supporters, viewerVote: null };
}
