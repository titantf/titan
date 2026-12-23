// The MongoDB profiler for query-plan tests: record every operation one call
// makes on the connection's database (docs/CONVENTIONS.md: no COLLSCAN, no
// blocking sort, bounded docsExamined). Profile only a suite's own database.
import { mongoose } from "@hype/db";

/**
 * Room for every operation of one call. The profiler's own collection is
 * 1 MB: when it is full the oldest entries go, and a check then counts too few.
 */
const PROFILE_BYTES = 32 * 1024 * 1024;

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
		result = await fn();
	} finally {
		await db.command({ profile: 0 });
	}
	const ops = (await db
		.collection("system.profile")
		.find(filter)
		.toArray()) as ProfiledOp[];
	await db.collection("system.profile").drop();
	return { ops, result };
}

/** `<database>.<collection>`, the `ns` of a profiled operation. */
export function namespaceOf(collection: string): string {
	const { db } = mongoose.connection;
	if (!db) {
		throw new Error("no db");
	}
	return `${db.databaseName}.${collection}`;
}
