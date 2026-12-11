/**
 * Deploy step after the contracts hub ships: create the class contract
 * ladder's starting contracts (S Class to 100 Year Quest, two per rank).
 * Safe to run again: existing contracts are left untouched.
 *   bun run --cwd apps/server contracts:seed-ranks              # enabled
 *   bun run --cwd apps/server contracts:seed-ranks --disabled   # staff enable later
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { seedRankContracts } from "../services/game/challenges-contracts/rank-contracts-seed";

const target = describeMongoUrl(ENV.DATABASE_URL);
console.log(`seed-rank-contracts: target ${target}`);
await createDb(ENV, { appName: "hype-seed-rank-contracts" });
const report = await seedRankContracts({
	enabled: !process.argv.includes("--disabled"),
});
await mongoose.disconnect();

for (const name of report.created) {
	console.log(`✓ created ${name}`);
}
for (const name of report.existing) {
	console.log(`· exists ${name}`);
}
for (const { missing, name } of report.skipped) {
	console.error(`✗ skipped ${name}: missing ${missing.join(", ")}`);
}
if (report.skipped.length > 0) {
	process.exit(1);
}
