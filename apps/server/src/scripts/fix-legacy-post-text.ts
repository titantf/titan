/**
 * One-off: rewrite the raw, slash-escaped text of feed posts, feed comments
 * and wall comments imported from the legacy site into clean text (real line
 * breaks, no backslashes before quotes). See services/social/legacy-text-fix.
 *   bun src/scripts/fix-legacy-post-text.ts            dry run: counts only
 *   bun src/scripts/fix-legacy-post-text.ts --apply    back up, then fix
 * Every changed original is first copied into `legacy_text_backups`; nothing
 * is deleted. Safe to run twice. Prints counts only, never post text.
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import {
	BACKUP_COLLECTION,
	countBackups,
	fixLegacyPostText,
} from "../services/social/legacy-text-fix";

const apply = process.argv.includes("--apply");

console.log(
	`fix-legacy-post-text: ${apply ? "APPLY" : "dry run"}, target ${describeMongoUrl(ENV.DATABASE_URL)}`
);
await createDb(ENV, {
	appName: "hype-fix-legacy-post-text",
	// a one-off: never create a missing model collection on the target
	autoCreate: false,
	autoIndex: false,
});
const before = await countBackups();
const counts = await fixLegacyPostText({ apply });
const after = await countBackups();
const remaining = apply ? await fixLegacyPostText({ apply: false }) : null;
await mongoose.disconnect();

console.log(
	JSON.stringify(
		{
			backups: { after, before, collection: BACKUP_COLLECTION },
			counts,
			mode: apply ? "apply" : "dry-run",
			...(remaining ? { pendingAfterRun: remaining } : {}),
		},
		null,
		2
	)
);
