/**
 * Bounty heads as items (#52): give every hunter the heads they took before a
 * head was an inventory item (services/bounty-heads/backfill.ts).
 *   bun apps/server/src/scripts/backfill-bounty-heads.ts            dry run: counts only
 *   bun apps/server/src/scripts/backfill-bounty-heads.ts --write    gives them
 * Safe to run twice: a claim gives one head ever (a unique index, which must
 * exist before the first run). Takes nothing away. Prints counts, no players.
 */
import { parseArgs } from "node:util";

import { createDb, InventoryItemModel, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { backfillBountyHeads } from "../services/bounty-heads/backfill";

const { values } = parseArgs({ options: { write: { type: "boolean" } } });
const write = values.write === true;

console.log(
	`backfill-bounty-heads: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, {
	appName: "hype-backfill-bounty-heads",
	autoIndex: false,
});

try {
	const indexes = await InventoryItemModel.collection.indexes();
	const once = indexes.some(
		(index) => index.unique && "bountyHead.claimEventId" in index.key
	);
	console.log(`  one-head-per-claim index: ${once ? "there" : "MISSING"}`);
	if (write && !once) {
		console.error("Stopped: make the index first, nothing was given.");
		process.exitCode = 2;
	} else {
		const r = await backfillBountyHeads({ write });
		console.log(
			`✓ ${r.claims} heads claimed, ${r.held} already items, ${r.given} ${write ? "given" : "to give"} to ${r.hunters} hunters, ${r.noAccount} without an account`
		);
	}
} finally {
	await mongoose.disconnect();
}
