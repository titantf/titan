// What staff see of the ban reviews (/admin/ban-reviews): every case, every
// vote and every voter's reason are open to all staff, so each decision can
// be checked by anyone on the team.
import type {
	BanReviewChoice,
	BanReviewDetail,
	BanReviewKind,
	BanReviewOutcome,
	BanReviewPerson,
	BanReviewStatus,
	BanReviewSummary,
} from "@hype/contracts/ban-reviews";
import { BanReviewModel, type mongoose } from "@hype/db";

import { loadPeople, type PersonSummary } from "../support/people";
import { tally } from "./ban-review-notify";
import { AdminError } from "./errors";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

interface Row {
	_id: ObjectId;
	banExpiresAt?: Date | null;
	bannedById?: ObjectId | null;
	banPermanent?: boolean | null;
	banReason?: string | null;
	closingNote?: string | null;
	decidedAt?: Date | null;
	decidedById?: ObjectId | null;
	dueAt: Date;
	eligibleIds: ObjectId[];
	kind: BanReviewKind;
	openedAt: Date;
	outcome?: BanReviewOutcome | null;
	override?: boolean | null;
	playerName: string;
	requestedById?: ObjectId | null;
	requestReason?: string | null;
	required: number;
	status: BanReviewStatus;
	ticketNumber?: number | null;
	userId: ObjectId;
	votes: {
		choice: BanReviewChoice;
		createdAt: Date;
		reason: string;
		voterId: ObjectId;
	}[];
}

const LIST_LIMIT = 100;

const personOf = (
	people: Map<string, PersonSummary>,
	id: Id,
	fallback = "Unknown"
): BanReviewPerson => {
	const p = people.get(String(id));
	return {
		avatar: p?.avatar || null,
		id: String(id),
		name: p && p.name !== "Unknown" ? p.name : fallback,
	};
};

const maybePerson = (
	people: Map<string, PersonSummary>,
	id: Id | null | undefined
): BanReviewPerson | null => (id ? personOf(people, id) : null);

function summary(
	row: Row,
	people: Map<string, PersonSummary>,
	viewerId: string
): BanReviewSummary {
	const counts = tally(row.votes);
	const mine = row.votes.find((v) => String(v.voterId) === viewerId);
	return {
		ban: {
			expiresAt: row.banPermanent
				? null
				: (row.banExpiresAt?.toISOString() ?? null),
			issuedBy: maybePerson(people, row.bannedById),
			permanent: row.banPermanent === true,
			reason: row.banReason ?? "",
		},
		canVote:
			row.status === "open" &&
			!mine &&
			row.eligibleIds.some((id) => String(id) === viewerId),
		createdAt: row.openedAt.toISOString(),
		decidedAt: row.decidedAt?.toISOString() ?? null,
		dueAt: row.dueAt.toISOString(),
		eligible: row.eligibleIds.length,
		id: String(row._id),
		kind: row.kind,
		lift: counts.lift,
		myVote: mine?.choice ?? null,
		outcome: row.outcome ?? null,
		override: row.override === true,
		player: personOf(people, row.userId, row.playerName),
		required: row.required,
		status: row.status,
		uphold: counts.uphold,
	};
}

const idsOf = (rows: Row[], detail: boolean): ObjectId[] =>
	rows.flatMap((r) => [
		r.userId,
		...(r.bannedById ? [r.bannedById] : []),
		...(detail
			? [
					...r.eligibleIds,
					...(r.requestedById ? [r.requestedById] : []),
					...(r.decidedById ? [r.decidedById] : []),
				]
			: []),
	]);

/** GET /api/admin/ban-reviews: open cases (oldest first) or the latest decided ones. */
export async function listBanReviews(
	viewerId: Id,
	status: BanReviewStatus
): Promise<{ items: BanReviewSummary[] }> {
	const rows = await BanReviewModel.find({ status })
		.sort({ openedAt: status === "open" ? 1 : -1 })
		.limit(LIST_LIMIT)
		.lean<Row[]>();
	const people = await loadPeople(idsOf(rows, false));
	return { items: rows.map((r) => summary(r, people, String(viewerId))) };
}

/** GET /api/admin/ban-reviews/:id */
export async function getBanReview(
	viewerId: Id,
	id: Id
): Promise<BanReviewDetail> {
	const row = await BanReviewModel.findById(id).lean<Row>();
	if (!row) {
		throw new AdminError(404, "REVIEW_NOT_FOUND", "This case does not exist.");
	}
	const people = await loadPeople(idsOf([row], true));
	const voted = new Set(row.votes.map((v) => String(v.voterId)));
	return {
		...summary(row, people, String(viewerId)),
		closingNote: row.closingNote ?? null,
		decidedBy: maybePerson(people, row.decidedById),
		requestedBy: maybePerson(people, row.requestedById),
		requestReason: row.requestReason ?? null,
		ticketNumber: row.ticketNumber ?? null,
		votes: row.votes.map((v) => ({
			choice: v.choice,
			createdAt: v.createdAt.toISOString(),
			reason: v.reason,
			voter: personOf(people, v.voterId),
		})),
		waitingOn:
			row.status === "open"
				? row.eligibleIds
						.filter((voter) => !voted.has(String(voter)))
						.map((voter) => personOf(people, voter))
				: [],
	};
}

/** Open cases the viewer still has to vote on (the staff queue count). */
export async function countMyOpenReviews(viewerId: Id): Promise<number> {
	return await BanReviewModel.countDocuments({
		eligibleIds: viewerId,
		status: "open",
		"votes.voterId": { $ne: viewerId },
	});
}
