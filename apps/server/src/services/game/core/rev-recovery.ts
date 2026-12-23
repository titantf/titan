// What keeps the rev watcher (./rev-watcher.ts) complete across failures
// (ARCHITECTURE.md §7.2): change-stream pre-images for the `beforeImage`
// collections, recognising a resume token that left the oplog, and the
// catch-up that bumps everything changed since the last checkpoint.
import { mongoose } from "@hype/db";

import { logGameError } from "./log";
import {
	applyChanges,
	beforeImageCollections,
	type ChangeEvent,
	KEY_PROJECTION,
	watchedCollections,
} from "./rev-changes";

const NAMESPACE_EXISTS = 48;

/** The names among `collections` whose pre-images are already on. */
async function withBeforeImages(
	db: NonNullable<typeof mongoose.connection.db>,
	collections: string[]
): Promise<Set<string>> {
	const infos = (await db
		.listCollections({ name: { $in: collections } })
		.toArray()) as {
		name: string;
		options?: { changeStreamPreAndPostImages?: { enabled?: boolean } };
	}[];
	return new Set(
		infos
			.filter((info) => info.options?.changeStreamPreAndPostImages?.enabled)
			.map((info) => info.name)
	);
}

/**
 * Turn on change-stream pre-images for the `beforeImage` collections
 * (idempotent; MongoDB ≥ 6.0). Without them deletes and owner changes bump
 * nothing and the plugin's 10 min revalidation bounds staleness, so a failure
 * (e.g. no collMod privilege) is logged, not fatal.
 *
 * A collection that already has them is left alone: `collMod` waits for every
 * open transaction on the collection, and one left behind by a crashed API
 * lives for 60 s or more. The API opens its port only after this step, so
 * every crash kept it down for that long (#1493).
 */
export async function enableBeforeImages(
	log: (msg: string, err?: unknown) => void = logGameError
): Promise<void> {
	const { db } = mongoose.connection;
	if (!db) {
		return;
	}
	const option = { changeStreamPreAndPostImages: { enabled: true } };
	const collections = [...beforeImageCollections()];
	const done = await withBeforeImages(db, collections).catch(
		() => new Set<string>()
	);
	for (const coll of collections) {
		if (done.has(coll)) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of collections, once at start
			await db.createCollection(coll, option).catch((err: unknown) => {
				if ((err as { code?: number }).code !== NAMESPACE_EXISTS) {
					throw err;
				}
				return db.command({ collMod: coll, ...option });
			});
		} catch (err) {
			log(`[game-revs] cannot enable pre-images on ${coll}`, err);
		}
	}
}

export { isHistoryLost } from "../../../lib/change-stream";

/** Documents a catch-up reads per query (key fields only). */
const CATCH_UP_BATCH = 500;

/**
 * After the change stream lost its history (resume token too old, e.g. a long
 * partition or a restore), bump the watched sections of every document
 * inserted or updated since `since` (the cursor's last checkpoint), with the
 * current wall-clock rev. Deletes in that window cannot be seen; the
 * plugin's 10 min revalidation covers them. Rare recovery path: the
 * `updatedAt` / `_id` range may scan a collection.
 */
export async function catchUpSince(since: Date): Promise<number> {
	const { db } = mongoose.connection;
	if (!db) {
		return 0;
	}
	const clusterTime = {
		t: Math.floor(Date.now() / 1000),
		i: 0,
	};
	const fromId = mongoose.Types.ObjectId.createFromTime(
		Math.floor(since.getTime() / 1000)
	);
	let bumped = 0;
	for (const coll of watchedCollections()) {
		const cursor = db
			.collection(coll)
			.find(
				{ $or: [{ updatedAt: { $gte: since } }, { _id: { $gte: fromId } }] },
				{ projection: KEY_PROJECTION }
			)
			.batchSize(CATCH_UP_BATCH);
		let batch: ChangeEvent[] = [];
		// biome-ignore lint/performance/noAwaitInLoops: streamed in batches
		for await (const doc of cursor) {
			batch.push({
				_id: null,
				clusterTime,
				documentKey: { _id: doc._id },
				fullDocument: doc,
				ns: { coll },
				operationType: "replace",
			});
			if (batch.length >= CATCH_UP_BATCH) {
				bumped += await applyChanges(batch);
				batch = [];
			}
		}
		bumped += await applyChanges(batch);
	}
	return bumped;
}
