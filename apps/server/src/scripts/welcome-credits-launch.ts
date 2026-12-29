/**
 * The launch of the credit part of the welcome boost (#1716): starting credits
 * and extra credits for new players (services/welcome-boost/launch-credits.ts).
 *   bun run --cwd apps/server welcome-credits:launch            dry run: counts only
 *   bun run --cwd apps/server welcome-credits:launch --write    turns it on and pays
 *   ... --write --limit 3                                   the same, but ends after 3 payouts
 * Safe to run twice: nobody is paid a second time.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";
import { formatCredits } from "@hype/db/lib/wallet";

import { ENV } from "../env.server";
import { launchWelcomeCredits } from "../services/welcome-boost/launch-credits";

const { values } = parseArgs({
	options: { limit: { type: "string" }, write: { type: "boolean" } },
});
const write = values.write === true;
const limit = values.limit === undefined ? undefined : Number(values.limit);
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
	throw new Error("--limit takes a whole number above 0");
}

console.log(
	`welcome-credits-launch: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, {
	appName: "hype-welcome-credits-launch",
	autoIndex: false,
});
const r = await launchWelcomeCredits({ limit, write });
await mongoose.disconnect();
console.log(`  new players with a running boost, not paid yet: ${r.players}`);
console.log(`  paid now: ${r.due}, $${formatCredits(r.dueCents)} in total`);
console.log(`  paid after their minutes of play: ${r.waiting}`);
console.log(`  paid before this run: ${r.already}`);
if (r.left > 0) {
	console.log(`  left for the next run: ${r.left}`);
}
console.log(
	`✓ ${write ? `${r.paid} paid, $${formatCredits(r.paidCents)}, the setting is on` : "nothing written"}`
);
