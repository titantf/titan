/**
 * Deploy step: build every model's indexes and fail loudly.
 *   bun run --cwd apps/server db:sync-indexes          # create missing indexes
 *   bun run --cwd apps/server db:sync-indexes --drop   # also drop undeclared ones (syncIndexes)
 */
import { createDb, mongoose } from "@hype/db";
import { ensureIndexes, findMissingUniqueIndexes } from "@hype/db/lib/indexes";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";

// Say where: the target is apps/server's env (or the process env), not
// packages/migrate/.env — docs/ops/cutover.md §2 exports DATABASE_URL.
const target = describeMongoUrl(ENV.DATABASE_URL);
console.log(`sync-indexes: target ${target}`);
await createDb(ENV, { appName: "hype-sync-indexes", autoIndex: false });
const drop = process.argv.includes("--drop");
const failures = await ensureIndexes({ drop });
const missing = await findMissingUniqueIndexes();
await mongoose.disconnect();

for (const failure of failures) {
	console.error(`✗ ${failure.model} (${failure.collection}): ${failure.error}`);
}
for (const issue of missing) {
	console.error(
		`✗ missing unique index ${issue.model} ${JSON.stringify(issue.key)}`
	);
}
if (failures.length > 0 || missing.length > 0) {
	process.exit(1);
}
console.log(
	`✓ indexes in sync for ${Object.keys(mongoose.models).length} models on ${target}${drop ? " (undeclared indexes dropped)" : ""}`
);
