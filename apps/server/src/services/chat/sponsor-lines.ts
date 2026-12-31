// Sponsor lines (titantf/titan#99, #953): what staff book in
// /admin/sponsor-lines and which line a player gets in the game chat or on
// the chat page. Titan+ members and players under 18 get none, and with no
// approved line running nobody does. Every change is in the staff log.
import { isMinor } from "@hype/contracts/age";
import {
	type SponsorLine,
	type SponsorLineStatus,
	type SponsorLineValues,
	type SponsorSurface,
	type StaffSponsorLine,
	sponsorLineState,
} from "@hype/contracts/sponsor-lines";
import {
	type mongoose,
	ProfileModel,
	SponsorLineModel,
	UserModel,
} from "@hype/db";

import { changedMeanwhile } from "../../lib/edit-version";
import { conflict, notFound } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { isPlusActive } from "../core/badges";

/** Far more than will ever be booked; keeps every read bounded. */
const MAX_LISTED = 200;
/** With several lines running at once, each has the slot for this long. */
const TURN_MS = 15 * 60_000;

interface SponsorLineDoc {
	_id: mongoose.Types.ObjectId;
	endsAt: Date;
	href: string;
	note?: string;
	price: string;
	removedReason?: string;
	revision?: number;
	sponsor: string;
	startsAt: Date;
	status: SponsorLineStatus;
	surfaces: SponsorSurface[];
	text: string;
}

const toLine = (doc: SponsorLineDoc): SponsorLine => ({
	href: doc.href,
	id: String(doc._id),
	sponsor: doc.sponsor,
	text: doc.text,
});

const toStaffLine = (doc: SponsorLineDoc, now: Date): StaffSponsorLine => ({
	...toLine(doc),
	endsAt: doc.endsAt.toISOString(),
	note: doc.note ?? "",
	price: doc.price,
	removedReason: doc.removedReason ?? "",
	revision: doc.revision ?? 1,
	startsAt: doc.startsAt.toISOString(),
	state: sponsorLineState(doc, now),
	surfaces: [...doc.surfaces],
});

/** Every line, newest first. */
export async function listSponsorLines(
	now = new Date()
): Promise<StaffSponsorLine[]> {
	const docs = await SponsorLineModel.find({})
		.sort({ createdAt: -1, _id: -1 })
		.limit(MAX_LISTED)
		.lean<SponsorLineDoc[]>();
	return docs.map((doc) => toStaffLine(doc, now));
}

/** Book a line. Nobody sees it before an admin approves it. */
export async function createSponsorLine(
	actor: StaffActor,
	{ revision: _revision, ...input }: SponsorLineValues
): Promise<StaffSponsorLine> {
	const doc = await SponsorLineModel.create({
		...input,
		createdById: actor.id,
	});
	await logStaffAction(
		actor,
		`booked sponsor line "${input.sponsor}" (${String(doc._id)})`
	);
	return toStaffLine(doc.toObject() as unknown as SponsorLineDoc, new Date());
}

/** Why a change found no line: gone, removed, or changed by someone else. */
async function missing(id: string): Promise<Error> {
	const doc = await SponsorLineModel.findById(id, { status: 1 }).lean();
	if (!doc) {
		return notFound("Sponsor line not found");
	}
	return doc.status === "removed"
		? conflict("This sponsor line was removed. Book a new one.")
		: changedMeanwhile("sponsor line");
}

/**
 * Change a line; with a `revision`, only while it still has that one. It waits
 * for approval again, so no unread text goes out.
 */
export async function updateSponsorLine(
	actor: StaffActor,
	id: string,
	{ revision, ...input }: SponsorLineValues
): Promise<StaffSponsorLine> {
	const doc = await SponsorLineModel.findOneAndUpdate(
		{
			_id: id,
			status: { $ne: "removed" },
			...(revision === undefined ? {} : { revision }),
		},
		{
			$inc: { revision: 1 },
			$set: {
				...input,
				approvedAt: null,
				approvedById: null,
				status: "pending",
			},
		},
		{ returnDocument: "after" }
	).lean<SponsorLineDoc>();
	if (!doc) {
		throw await missing(id);
	}
	await logStaffAction(
		actor,
		`changed sponsor line "${doc.sponsor}" (${id}), it waits for approval`
	);
	return toStaffLine(doc, new Date());
}

/** Approve the text of one `revision`; it shows between its two dates. */
export async function approveSponsorLine(
	actor: StaffActor,
	id: string,
	revision: number,
	now = new Date()
): Promise<StaffSponsorLine> {
	const doc = await SponsorLineModel.findOneAndUpdate(
		{ _id: id, endsAt: { $gt: now }, revision, status: "pending" },
		{ $set: { approvedAt: now, approvedById: actor.id, status: "approved" } },
		{ returnDocument: "after" }
	).lean<SponsorLineDoc>();
	if (!doc) {
		if (await SponsorLineModel.exists({ _id: id })) {
			throw conflict(
				"This sponsor line changed, ended or was already decided. Read it again."
			);
		}
		throw notFound("Sponsor line not found");
	}
	await logStaffAction(
		actor,
		`approved sponsor line "${doc.sponsor}" (${id}): ${doc.text} ${doc.href}`
	);
	return toStaffLine(doc, now);
}

/** Take a line down for good, from the next time anyone asks for one. */
export async function removeSponsorLine(
	actor: StaffActor,
	id: string,
	reason: string,
	now = new Date()
): Promise<StaffSponsorLine> {
	const doc = await SponsorLineModel.findOneAndUpdate(
		{ _id: id, status: { $ne: "removed" } },
		{
			$set: {
				removedAt: now,
				removedById: actor.id,
				removedReason: reason,
				status: "removed",
			},
		},
		{ returnDocument: "after" }
	).lean<SponsorLineDoc>();
	if (!doc) {
		throw await missing(id);
	}
	await logStaffAction(
		actor,
		`removed sponsor line "${doc.sponsor}" (${id}): ${reason}`
	);
	return toStaffLine(doc, now);
}

export interface SponsorViewer {
	ageBracket: unknown;
	plusUntil: Date | null | undefined;
}

/** Titan+ members and players known to be under 18 get no sponsor line. */
export const seesSponsorLines = (viewer: SponsorViewer, now: Date): boolean =>
	!(isPlusActive(viewer.plusUntil, now) || isMinor(viewer.ageBracket));

/** The line this viewer gets on `surface` now, or null. */
export async function sponsorLineFor(
	surface: SponsorSurface,
	viewer: SponsorViewer,
	now = new Date()
): Promise<SponsorLine | null> {
	if (!seesSponsorLines(viewer, now)) {
		return null;
	}
	const docs = await SponsorLineModel.find({
		endsAt: { $gt: now },
		startsAt: { $lte: now },
		status: "approved",
		surfaces: surface,
	})
		.sort({ _id: 1 })
		.limit(MAX_LISTED)
		.lean<SponsorLineDoc[]>();
	const turn = Math.floor(now.getTime() / TURN_MS) % Math.max(docs.length, 1);
	const doc = docs[turn];
	return doc ? toLine(doc) : null;
}

/** The game chat's line for a player, by the account behind their SteamID. */
export async function gameSponsorLine(
	steamId: string,
	now = new Date()
): Promise<SponsorLine | null> {
	const [user, profile] = await Promise.all([
		UserModel.findOne({ steamId }, { ageBracket: 1 }).lean(),
		ProfileModel.findOne({ steamId }, { plusUntil: 1 }).lean(),
	]);
	return await sponsorLineFor(
		"game",
		{ ageBracket: user?.ageBracket, plusUntil: profile?.plusUntil },
		now
	);
}
