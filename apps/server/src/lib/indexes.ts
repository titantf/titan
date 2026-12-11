import { mongoose } from "@hype/db";
import type { IndexIssue } from "@hype/db/lib/indexes";
import { ensureIndexes, findMissingUniqueIndexes } from "@hype/db/lib/indexes";

import { log } from "evlog";

import { ENV } from "../env.server";

const describeIssue = (issue: IndexIssue) =>
	`${issue.model} (${issue.collection}) ${JSON.stringify(issue.key)}${issue.error ? `: ${issue.error}` : ""}`;

/**
 * Startup guard: exactly-once economy guards are unique indexes. Outside
 * production autoIndex builds them (we wait for it and report failures); in
 * production they must exist already (`bun run db:sync-indexes` on deploy),
 * otherwise the server refuses to start.
 */
export async function assertCriticalIndexes({
	production = ENV.NODE_ENV === "production",
}: {
	/** Defaults to `NODE_ENV === "production"`; tests pass it explicitly. */
	production?: boolean;
} = {}): Promise<void> {
	if (!production) {
		const results = await Promise.allSettled(
			Object.values(mongoose.models).map((model) => model.init())
		);
		if (results.some((result) => result.status === "rejected")) {
			// Usually a declaration whose options changed (e.g. a new partial
			// filter): rebuild those indexes like `db:sync-indexes` does.
			for (const failure of await ensureIndexes()) {
				log.error({
					action: "indexes.build_failed",
					index: describeIssue(failure),
				});
			}
		}
	}
	const missing = await findMissingUniqueIndexes();
	if (missing.length === 0) {
		return;
	}
	const list = missing.map(describeIssue).join("\n  ");
	if (production) {
		throw new Error(
			`Missing unique indexes (run \`bun run db:sync-indexes\`):\n  ${list}`
		);
	}
	log.error({
		action: "indexes.missing_unique",
		indexes: missing.map(describeIssue),
	});
}
