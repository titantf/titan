/**
 * One-off data move behind scripts/guestbook-to-posts.ts (#1552): every
 * profile wall comment of `profile_comments` becomes a guestbook post, a row
 * of `social_posts` with the same id, author and date. The old collection is
 * only read, never written.
 *
 * Two passes, both safe to repeat (the same as ./comments-to-posts):
 * - `copy`, while the site still writes to the old collection: makes the new
 *   rows equal to the old ones, so a later run picks up new entries and
 *   removals.
 * - `catch-up`, once after the site switched to the new rows: `since` is the
 *   start of the last copy. Only what the old collection got after it is
 *   carried over, and a row changed on the new side since then wins.
 */
import { mongoose } from "@hype/db";
import type { AnyBulkWriteOperation, UpdateFilter } from "mongodb";

import type { MovePass } from "./comments-to-posts";

type ObjectIdT = mongoose.Types.ObjectId;

export interface OldEntry {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	authorSteamId?: string;
	createdAt: Date;
	deleted?: number;
	deletedAt?: Date;
	deletedById?: ObjectIdT;
	deletedReason?: string;
	legacyId?: number | string;
	legacyTextFixedAt?: Date;
	message?: string;
	targetId: ObjectIdT;
}

type NewPost = Record<string, unknown> & {
	_id: ObjectIdT;
	createdAt?: Date;
	deleted?: number;
	deletedAt?: Date;
	editedAt?: Date;
};

export interface GuestbookMoveCounts {
	added: number;
	changed: number;
}

const BATCH = 500;

const collections = () => ({
	entries: mongoose.connection.collection<OldEntry>("profile_comments"),
	posts: mongoose.connection.collection<NewPost>("social_posts"),
});

/** Fields an entry may lack; a copy drops them from the post again. */
const OPTIONAL = [
	"authorSteamId",
	"deletedAt",
	"deletedById",
	"deletedReason",
	"legacyTextFixedAt",
] as const;

/** The post an entry becomes, without the fields it does not have. */
export function guestbookPostOf(entry: OldEntry): Record<string, unknown> {
	const post: Record<string, unknown> = {
		authorId: entry.authorId,
		createdAt: entry.createdAt,
		deleted: entry.deleted ?? 0,
		guestbookOfId: entry.targetId,
		kind: "user",
		message: entry.message ?? "",
	};
	for (const field of OPTIONAL) {
		if (entry[field] !== undefined && entry[field] !== null) {
			post[field] = entry[field];
		}
	}
	// `legacyId` is unique per collection and belongs to the posts there.
	if (entry.legacyId !== undefined && entry.legacyId !== null) {
		post.legacyWallId = entry.legacyId;
	}
	return post;
}

/** What a new row starts with; players change these after the switch. */
const startOf = (entry: OldEntry) => ({
	commentCount: 0,
	likeCount: 0,
	updatedAt: entry.createdAt,
});

const same = (a: unknown, b: unknown): boolean =>
	a instanceof Date && b instanceof Date
		? a.getTime() === b.getTime()
		: String(a) === String(b);

/** The update that makes `row` equal to `post`; null when it already is. */
function updateTo(row: NewPost, post: Record<string, unknown>) {
	const set = Object.entries(post).filter(
		([key, value]) => !(key in row && same(row[key], value))
	);
	const unset = OPTIONAL.filter((key) => key in row && !(key in post));
	if (set.length + unset.length === 0) {
		return null;
	}
	return {
		...(set.length > 0 ? { $set: Object.fromEntries(set) } : {}),
		...(unset.length > 0
			? { $unset: Object.fromEntries(unset.map((key) => [key, ""])) }
			: {}),
	};
}

const time = (date?: Date | null) => date?.getTime() ?? 0;

/** Whether the old side of an already moved entry is the one to keep. */
function oldSideWins(entry: OldEntry, row: NewPost, pass: MovePass): boolean {
	if (pass.mode === "copy") {
		return true;
	}
	const since = pass.since.getTime();
	if (Math.max(time(row.deletedAt), time(row.editedAt)) > since) {
		return false;
	}
	const restored = !entry.deleted && Boolean(row.deleted);
	return (
		restored || Math.max(time(entry.createdAt), time(entry.deletedAt)) > since
	);
}

async function moveBatch(
	batch: OldEntry[],
	pass: MovePass,
	write: boolean,
	tally: GuestbookMoveCounts
): Promise<void> {
	const { posts } = collections();
	const rows = await posts
		.find({ _id: { $in: batch.map((entry) => entry._id) } })
		.toArray();
	const byId = new Map(rows.map((row) => [String(row._id), row]));
	const ops = batch.flatMap((entry): AnyBulkWriteOperation<NewPost>[] => {
		const post = guestbookPostOf(entry);
		const row = byId.get(String(entry._id));
		if (!row) {
			tally.added += 1;
			const update = { $setOnInsert: { ...post, ...startOf(entry) } };
			return [
				{
					updateOne: {
						filter: { _id: entry._id },
						update: update as UpdateFilter<NewPost>,
						upsert: true,
					},
				},
			];
		}
		const update = oldSideWins(entry, row, pass) ? updateTo(row, post) : null;
		if (!update) {
			return [];
		}
		tally.changed += 1;
		return [
			{
				updateOne: {
					filter: { _id: entry._id },
					update: update as UpdateFilter<NewPost>,
				},
			},
		];
	});
	if (write && ops.length > 0) {
		await posts.bulkWrite(ops, { ordered: false });
	}
}

/** Run one pass. `write: false` counts what it would do. */
export async function moveGuestbook(
	pass: MovePass,
	write: boolean
): Promise<GuestbookMoveCounts> {
	const tally: GuestbookMoveCounts = { added: 0, changed: 0 };
	let after: ObjectIdT | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after the other
		const batch: OldEntry[] = await collections()
			.entries.find(after ? { _id: { $gt: after } } : {})
			.sort({ _id: 1 })
			.limit(BATCH)
			.toArray();
		const last = batch.at(-1);
		if (!last) {
			return tally;
		}
		after = last._id;
		await moveBatch(batch, pass, write, tally);
	}
}

interface SideCounts {
	authors: number;
	guestbooks: number;
	removed: number;
	rows: number;
	visible: number;
}

const summary = (guestbookOf: string) => [
	{
		$group: {
			_id: null,
			authors: { $addToSet: "$authorId" },
			guestbooks: { $addToSet: guestbookOf },
			removed: { $sum: { $cond: [{ $gt: ["$deleted", 0] }, 1, 0] } },
			rows: { $sum: 1 },
		},
	},
	{
		$project: {
			_id: 0,
			authors: { $size: "$authors" },
			guestbooks: { $size: "$guestbooks" },
			removed: 1,
			rows: 1,
			visible: { $subtract: ["$rows", "$removed"] },
		},
	},
];

/** Only the posts that were an entry: new ones have no row on the old side. */
const MOVED = [
	{ $match: { guestbookOfId: { $exists: true } } },
	{
		$lookup: {
			as: "entry",
			foreignField: "_id",
			from: "profile_comments",
			localField: "_id",
			pipeline: [{ $project: { _id: 1 } }],
		},
	},
	{ $match: { "entry.0": { $exists: true } } },
];

const NONE: SideCounts = {
	authors: 0,
	guestbooks: 0,
	removed: 0,
	rows: 0,
	visible: 0,
};

/** The same counts of both sides, to compare before and after a run. */
export async function compareGuestbook(): Promise<{
	entries: SideCounts;
	posts: SideCounts;
}> {
	const { entries, posts } = collections();
	const [before, after] = await Promise.all([
		entries.aggregate<SideCounts>(summary("$targetId")).next(),
		posts
			.aggregate<SideCounts>([...MOVED, ...summary("$guestbookOfId")])
			.next(),
	]);
	return { entries: before ?? NONE, posts: after ?? NONE };
}
