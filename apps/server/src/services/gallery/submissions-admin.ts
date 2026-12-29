// Screenshot submissions, the staff reads and bans: the queue at
// /admin/gallery (with each uploader's history), and who may not submit.

import { GALLERY_ADMIN_PAGE_SIZE } from "@hype/contracts/gallery-submissions";
import type {
	GalleryAdminPage,
	GalleryAdminQuery,
	GalleryAdminSubmission,
	GalleryBan,
	GalleryBans,
} from "@hype/contracts/gallery-submissions-schemas";
import {
	GallerySubmissionModel,
	GallerySubmitBanModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { loadProfileCards, type ProfileCard } from "../core/user-cards";
import {
	type SubmissionRow,
	submissionNotFound,
	toSubmissionDto,
} from "./submissions";
import { GallerySubmissionError } from "./submissions-picture";
import { submissionStores } from "./submissions-storage";

type ObjectId = mongoose.Types.ObjectId;

const PENDING: { $in: ("pending" | "accepting")[] } = {
	$in: ["pending", "accepting"],
};
const BAN_LIST_MAX = 200;

interface Person {
	avatar: string;
	id: string;
	name: string;
	steamId: string;
}

const person = (id: string, card: ProfileCard | undefined): Person => ({
	avatar: card?.avatar ?? "",
	id,
	name: card?.name || "Unknown player",
	steamId: card?.steamId ?? "",
});

type History = GalleryAdminSubmission["uploader"]["history"];

/** Submissions per status of each player. */
async function histories(userIds: ObjectId[]): Promise<Map<string, History>> {
	const rows = await GallerySubmissionModel.aggregate<{
		_id: { status: string; userId: ObjectId };
		n: number;
	}>([
		{ $match: { storedAt: { $ne: null }, userId: { $in: userIds } } },
		{
			$group: { _id: { status: "$status", userId: "$userId" }, n: { $sum: 1 } },
		},
	]);
	const out = new Map<string, History>();
	for (const row of rows) {
		const key = String(row._id.userId);
		const h = out.get(key) ?? { accepted: 0, pending: 0, rejected: 0 };
		const status = row._id.status === "accepting" ? "pending" : row._id.status;
		if (
			status === "accepted" ||
			status === "pending" ||
			status === "rejected"
		) {
			h[status] += row.n;
		}
		out.set(key, h);
	}
	return out;
}

/** Staff rows of `rows`, with uploader cards, history and bans. */
export async function toAdminRows(
	rows: SubmissionRow[]
): Promise<GalleryAdminSubmission[]> {
	const userIds = [...new Set(rows.map((r) => String(r.userId)))].map(
		(id) => new mongoose.Types.ObjectId(id)
	);
	const [cards, history, bans] = await Promise.all([
		loadProfileCards([
			...userIds,
			...rows.map((r) => r.decidedById).filter(Boolean),
		]),
		histories(userIds),
		GallerySubmitBanModel.find({ userId: { $in: userIds } }, { userId: 1 })
			.lean<{ userId: ObjectId }[]>()
			.then((found) => new Set(found.map((b) => String(b.userId)))),
	]);
	return rows.map((row) => {
		const userId = String(row.userId);
		const decider = row.decidedById ? String(row.decidedById) : null;
		return {
			...toSubmissionDto(row),
			bytes: row.bytes,
			decidedBy: decider ? person(decider, cards.get(decider)) : null,
			fileName: row.fileName ?? "",
			uploader: {
				...person(userId, cards.get(userId)),
				banned: bans.has(userId),
				history: history.get(userId) ?? {
					accepted: 0,
					pending: 0,
					rejected: 0,
				},
			},
		};
	});
}

const encodeCursor = (row: SubmissionRow) =>
	`${row.createdAt.getTime().toString(36)}_${row._id.toString()}`;

function decodeCursor(cursor: string | undefined) {
	const [time, id] = cursor?.split("_") ?? [];
	const ms = time ? Number.parseInt(time, 36) : Number.NaN;
	return id && mongoose.Types.ObjectId.isValid(id) && Number.isFinite(ms)
		? { at: new Date(ms), id: new mongoose.Types.ObjectId(id) }
		: null;
}

/**
 * The staff queue: pending oldest first (first come, first served),
 * decided newest first. `userId` narrows it to one player's history.
 */
export async function listSubmissionsForStaff(
	query: GalleryAdminQuery
): Promise<GalleryAdminPage> {
	const oldestFirst = query.status === "pending";
	const filter: Record<string, unknown> = {
		status: oldestFirst ? PENDING : query.status,
		storedAt: { $ne: null },
	};
	if (query.userId) {
		filter.userId = new mongoose.Types.ObjectId(query.userId);
	}
	const after = decodeCursor(query.cursor);
	if (after) {
		const op = oldestFirst ? "$gt" : "$lt";
		filter.$or = [
			{ createdAt: { [op]: after.at } },
			{ _id: { [op]: after.id }, createdAt: after.at },
		];
	}
	const dir = oldestFirst ? 1 : -1;
	const [rows, pending] = await Promise.all([
		GallerySubmissionModel.find(filter)
			.sort({ createdAt: dir, _id: dir })
			.limit(GALLERY_ADMIN_PAGE_SIZE + 1)
			.lean<SubmissionRow[]>(),
		GallerySubmissionModel.countDocuments({
			status: PENDING,
			storedAt: { $ne: null },
		}),
	]);
	const page = rows.slice(0, GALLERY_ADMIN_PAGE_SIZE);
	const last = page.at(-1);
	return {
		items: await toAdminRows(page),
		nextCursor:
			rows.length > GALLERY_ADMIN_PAGE_SIZE && last ? encodeCursor(last) : null,
		pending,
	};
}

/** Pending screenshots, for the staff queue counts; null while closed. */
export const countPendingSubmissions = async (): Promise<number | null> =>
	submissionStores()
		? await GallerySubmissionModel.countDocuments({
				status: PENDING,
				storedAt: { $ne: null },
			})
		: null;

/** One submission as staff see it (after a decision). */
export async function adminRow(row: SubmissionRow) {
	const [out] = await toAdminRows([row]);
	if (!out) {
		throw submissionNotFound();
	}
	return out;
}

/** Everyone stopped from submitting, newest first. */
export async function listSubmitBans(): Promise<GalleryBans> {
	const bans = await GallerySubmitBanModel.find({})
		.sort({ createdAt: -1 })
		.limit(BAN_LIST_MAX)
		.lean<
			{ byId: ObjectId; createdAt: Date; reason: string; userId: ObjectId }[]
		>();
	const cards = await loadProfileCards(bans.flatMap((b) => [b.userId, b.byId]));
	const items: GalleryBan[] = bans.map((b) => ({
		by: person(String(b.byId), cards.get(String(b.byId))),
		createdAt: b.createdAt.toISOString(),
		reason: b.reason,
		user: person(String(b.userId), cards.get(String(b.userId))),
	}));
	return { items };
}

const noSuchPlayer = () =>
	new GallerySubmissionError(404, "PLAYER_NOT_FOUND", "No such player.");

/** Stops a player from sending in screenshots and videos (or changes the reason). */
export async function banSubmitter(
	staff: StaffActor,
	userId: string,
	reason: string
): Promise<void> {
	const profile = await ProfileModel.findOne(
		{ userId: new mongoose.Types.ObjectId(userId) },
		{ name: 1, steamId: 1 }
	).lean<{ name?: string; steamId?: string }>();
	if (!profile) {
		throw noSuchPlayer();
	}
	await GallerySubmitBanModel.updateOne(
		{ userId },
		{
			$set: {
				byId: staff.id,
				reason,
				...(profile.steamId ? { steamId: profile.steamId } : {}),
			},
		},
		{ upsert: true }
	);
	await logStaffAction(
		staff,
		`stopped ${profile.name || userId} (${profile.steamId ?? userId}) from sending in screenshots and videos. Reason: ${reason}`
	);
}

/** Lets a player send in screenshots and videos again. False when they were not stopped. */
export async function unbanSubmitter(
	staff: StaffActor,
	userId: string
): Promise<boolean> {
	const { deletedCount } = await GallerySubmitBanModel.deleteOne({ userId });
	if (deletedCount === 0) {
		return false;
	}
	await logStaffAction(
		staff,
		`let player ${userId} send in screenshots and videos again`
	);
	return true;
}
