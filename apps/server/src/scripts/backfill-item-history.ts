// One-off backfill of the item ownership history: gives every item that
// existed before the history a serial and a first entry ("in this inventory
// since <date>, earlier history not recorded"), and adds the past trades and
// sales that can be matched with certainty.
//
//   bun run --cwd apps/server items:backfill
//
// Run it once after deploying the history (and after `db:sync-indexes`).
// Idempotent: a second run reports zeros. Safe next to live traffic. What it
// can and cannot recover: src/services/inventory/history-backfill.ts.
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { backfillItemHistory } from "../services/inventory/history-backfill";

const target = describeMongoUrl(ENV.DATABASE_URL);
console.log(`backfill-item-history: target ${target}`);
await createDb(ENV, {
	appName: "hype-backfill-item-history",
	autoIndex: false,
});

const report = await backfillItemHistory({
	log: (message, data) => console.log(`· ${message}`, data ?? ""),
});
await mongoose.disconnect();

console.log(
	[
		`✓ item history backfilled on ${target}`,
		`  inventory rows numbered: ${report.inventoryRows}`,
		`  held rows numbered:      ${report.heldRows}`,
		`  listed copies numbered:  ${report.listings}`,
		`  past steps recovered:    ${report.recoveredSteps}`,
		`  past steps skipped (chain did not link up, nothing guessed): ${report.skippedSteps}`,
		`  pending trade items linked: ${report.tradeItemsLinked}`,
	].join("\n")
);
