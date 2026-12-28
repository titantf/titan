// The MongoDB profiler for query-plan tests: record every operation one call
// makes on the connection's database (docs/CONVENTIONS.md: no COLLSCAN, no
// blocking sort, bounded docsExamined). Profile only a suite's own database.
import { mongoose } from "@hype/db";

/**
 * Room for every operation of one call. The profiler's own collection is
 * 1 MB: when it is full the oldest entries go, and a check then counts too few.
 */
const PROFILE_BYTES = 32 * 1024 * 1024;

/** The comment on this file's own reads, so no caller counts them. */
const PROBE = "profiler-probe";
const PROBE_TRIES = 100;
const PROBE_PAUSE_MS = 20;

/**
 * Waits until the profiler really keeps entries. Just after the profile
 * collection is made, MongoDB now and then drops the entries of the first
 * reads, and a check of those reads then sees none.
 */
async function profilerRecords(db: mongoose.mongo.Db): Promise<void> {
	for (let i = 0; i < PROBE_TRIES; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one probe after the other
		await db.collection("profiler_probe").findOne({}, { comment: PROBE });
		const kept = await db
			.collection("system.profile")
			.findOne(
				{ "command.comment": PROBE, ns: `${db.databaseName}.profiler_probe` },
				{ comment: PROBE }
			);
		if (kept) {
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, PROBE_PAUSE_MS));
	}
	throw new Error("the MongoDB profiler records nothing");
}

/** One `system.profile` entry (the fields the plan checks read). */
export type ProfiledOp = mongoose.mongo.Document & {
	command?: mongoose.mongo.Document;
	docsExamined?: number;
	hasSortStage?: boolean;
	ns?: string;
	op?: string;
	planSummary?: string;
};

/**
 * Runs `fn` with level-2 profiling on and returns the profiled operations
 * that match `filter` (all by default) with `fn`'s result. The profile
 * collection is emptied before and dropped after.
 */
export async function profileOps<T>(
	fn: () => Promise<T>,
	filter: mongoose.mongo.Filter<mongoose.mongo.Document> = {}
): Promise<{ ops: ProfiledOp[]; result: T }> {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	await db.command({ profile: 0 });
	await db
		.collection("system.profile")
		.drop()
		.catch(() => undefined);
	await db.createCollection("system.profile", {
		capped: true,
		size: PROFILE_BYTES,
	});
	await db.command({ profile: 2 });
	let result: T;
	try {
		await profilerRecords(db);
		result = await fn();
	} finally {
		await db.command({ profile: 0 });
	}
	const ops = (await db
		.collection("system.profile")
		.find({ $and: [filter, { "command.comment": { $ne: PROBE } }] })
		.toArray()) as ProfiledOp[];
	await db.collection("system.profile").drop();
	return { ops, result };
}

/** How often `profileReads` runs its reads before it gives up. */
const READ_TRIES = 3;

/**
 * `profileOps` for a call that only reads. MongoDB now and then keeps no entry
 * of a call at all, also after the probe (#2200), or only some of them (#966),
 * so a call runs again until `enough` says yes: one matching operation, or the
 * number of reads the test asks for. The last run counts, whatever it kept.
 * Not for a call that writes: it can run up to three times.
 */
export async function profileReads<T>(
	fn: () => Promise<T>,
	filter: mongoose.mongo.Filter<mongoose.mongo.Document> = {},
	enough: (ops: ProfiledOp[]) => boolean = (ops) => ops.length > 0
): Promise<{ ops: ProfiledOp[]; result: T }> {
	let last = await profileOps(fn, filter);
	for (let i = 1; i < READ_TRIES && !enough(last.ops); i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		last = await profileOps(fn, filter);
	}
	return last;
}

/** `<database>.<collection>`, the `ns` of a profiled operation. */
export function namespaceOf(collection: string): string {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	return `${db.databaseName}.${collection}`;
}
