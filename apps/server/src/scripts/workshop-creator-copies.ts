/**
 * One-off for #473: did every creator get a copy of their accepted Workshop
 * item? See services/inventory/staff-items/workshop-creator-copy.
 *   bun src/scripts/workshop-creator-copies.ts           dry run: counts only
 *   bun src/scripts/workshop-creator-copies.ts --apply   give the missing copies
 * Safe to run twice. Prints counts and submission ids only.
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { checkCreatorCopies } from "../services/inventory/staff-items/workshop-creator-copy";

const apply = process.argv.includes("--apply");

console.log(
	`workshop-creator-copies: ${apply ? "APPLY" : "dry run"}, target ${describeMongoUrl(ENV.DATABASE_URL)}`
);
await createDb(ENV, {
	appName: "hype-workshop-creator-copies",
	// a one-off: never create a missing model collection on the target
	autoCreate: false,
	autoIndex: false,
});

try {
	const counts = await checkCreatorCopies({ apply });
	console.log(
		JSON.stringify({ counts, mode: apply ? "apply" : "dry-run" }, null, 2)
	);
} finally {
	await mongoose.disconnect();
}
