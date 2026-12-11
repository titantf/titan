/**
 * One-off data fix behind scripts/fix-legacy-post-text.ts: feed posts, feed
 * comments and wall comments were imported from the legacy site with their
 * raw, slash-escaped text ("\\n" instead of line breaks). For every imported
 * document not fixed yet it
 *   1. copies the original text into `legacy_text_backups` (insert only,
 *      never overwritten, never deleted),
 *   2. writes the clean text (`fixLegacyText`) and stamps
 *      `legacyTextFixedAt`, only while the stored text is still the original.
 * A dry run (the default) only counts. Safe to run again: fixed documents are
 * skipped, a stopped run resumes where it left off.
 */
import {
	CommentModel,
	mongoose,
	PostModel,
	ProfileCommentModel,
} from "@hype/db";
import { fixLegacyText } from "@hype/db/lib/legacy-content";

export const BACKUP_COLLECTION = "legacy_text_backups";

/** One saved original (`_id` = `<collection>:<document id>:message`). */
export interface LegacyTextBackup {
	_id: string;
	backedUpAt: Date;
	collection: string;
	docId: mongoose.Types.ObjectId;
	field: "message";
	fixed: string;
	original: string;
}

export interface FixCounts {
	/** Applied: backups inserted by this run. */
	backedUp: number;
	/** Of those, documents whose text changes (and get a backup). */
	changed: number;
	/** Applied: documents fixed and stamped by this run. */
	fixed: number;
	/** Imported documents not fixed yet. */
	pending: number;
	/** Applied: skipped because the text changed meanwhile (an edit). */
	skipped: number;
	/** Text already clean: only the stamp is written. */
	unchanged: number;
}

/** Collections whose imported text the fix rewrites. */
export type LegacyTextCollection =
	| "social_posts"
	| "social_comments"
	| "profile_comments";

interface Target {
	filter: Record<string, unknown>;
	model: mongoose.Model<unknown>;
}

const TARGETS: Record<LegacyTextCollection, Target> = {
	social_posts: {
		filter: { kind: "user" },
		model: PostModel as unknown as mongoose.Model<unknown>,
	},
	social_comments: {
		filter: {},
		model: CommentModel as unknown as mongoose.Model<unknown>,
	},
	profile_comments: {
		filter: {},
		model: ProfileCommentModel as unknown as mongoose.Model<unknown>,
	},
};

const BATCH = 500;

const backupId = (collection: string, id: mongoose.Types.ObjectId) =>
	`${collection}:${String(id)}:message`;

const backups = () =>
	mongoose.connection.collection<LegacyTextBackup>(BACKUP_COLLECTION);

interface Row {
	_id: mongoose.Types.ObjectId;
	message?: string | null;
}

async function fixBatch(
	collection: LegacyTextCollection,
	target: Target,
	rows: Row[],
	counts: FixCounts
): Promise<void> {
	const now = new Date();
	const changed = rows.filter(
		(r) => fixLegacyText(r.message ?? "") !== (r.message ?? "")
	);
	if (changed.length > 0) {
		const result = await backups().bulkWrite(
			changed.map((r) => ({
				updateOne: {
					filter: { _id: backupId(collection, r._id) },
					update: {
						$setOnInsert: {
							backedUpAt: now,
							collection,
							docId: r._id,
							field: "message" as const,
							fixed: fixLegacyText(r.message ?? ""),
							original: r.message ?? "",
						},
					},
					upsert: true,
				},
			})),
			{ ordered: true }
		);
		counts.backedUp += result.upsertedCount;
	}
	const result = await target.model.bulkWrite(
		rows.map((r) => ({
			updateOne: {
				filter: {
					_id: r._id,
					legacyTextFixedAt: { $exists: false },
					// null also matches a missing message, so such rows get stamped too.
					message: r.message ?? null,
				},
				update: {
					$set: {
						legacyTextFixedAt: now,
						message: fixLegacyText(r.message ?? ""),
					},
				},
			},
		})),
		{ ordered: false }
	);
	counts.fixed += result.modifiedCount;
	counts.skipped += rows.length - result.matchedCount;
}

/** Count (dry run) or fix one collection. */
async function fixTarget(
	collection: LegacyTextCollection,
	apply: boolean
): Promise<FixCounts> {
	const target = TARGETS[collection];
	const counts: FixCounts = {
		backedUp: 0,
		changed: 0,
		fixed: 0,
		pending: 0,
		skipped: 0,
		unchanged: 0,
	};
	const filter = {
		...target.filter,
		legacyId: { $exists: true },
		legacyTextFixedAt: { $exists: false },
	};
	let after: mongoose.Types.ObjectId | null = null;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after the other
		const rows: Row[] = await target.model
			.find(after ? { ...filter, _id: { $gt: after } } : filter)
			.sort({ _id: 1 })
			.limit(BATCH)
			.select({ message: 1 })
			.lean<Row[]>();
		const last = rows.at(-1);
		if (!last) {
			break;
		}
		after = last._id;
		for (const r of rows) {
			counts.pending += 1;
			if (fixLegacyText(r.message ?? "") === (r.message ?? "")) {
				counts.unchanged += 1;
			} else {
				counts.changed += 1;
			}
		}
		if (apply) {
			await fixBatch(collection, target, rows, counts);
		}
	}
	return counts;
}

/** Every collection, in order. `apply: false` writes nothing. */
export async function fixLegacyPostText(options: {
	apply: boolean;
}): Promise<Record<LegacyTextCollection, FixCounts>> {
	return {
		social_posts: await fixTarget("social_posts", options.apply),
		social_comments: await fixTarget("social_comments", options.apply),
		profile_comments: await fixTarget("profile_comments", options.apply),
	};
}

/** Saved originals per collection (for the run report). */
export async function countBackups(): Promise<Record<string, number>> {
	const rows = await backups()
		.aggregate<{ _id: string; n: number }>([
			{ $group: { _id: "$collection", n: { $sum: 1 } } },
		])
		.toArray();
	return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}
