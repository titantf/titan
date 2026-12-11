/**
 * One-off after the Marketplace sales history ships: write a MarketSale for
 * every listing that sold before sales were recorded, then roll the finished
 * days into daily price buckets. Moves no credits and no items. Safe to run
 * twice: a listing that has its sale is skipped (unique {listingId} index).
 *   bun run --cwd apps/server market:backfill-sales
 * Run `db:sync-indexes` first: the unique index is the second guard.
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { backfillSales } from "../services/market/sales-rollup";

console.log(
	`backfill-market-sales: target ${describeMongoUrl(ENV.DATABASE_URL)}`
);
await createDb(ENV, {
	appName: "hype-backfill-market-sales",
	autoIndex: false,
});
const result = await backfillSales();
await mongoose.disconnect();
console.log(
	`✓ ${result.scanned} sold listings read, ${result.created} sales created, ${result.buckets} daily buckets written`
);
