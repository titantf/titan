/**
 * Count-only pass of the retention sweep: prints per rule how many rows are
 * past their period, how many a hold keeps and how many a deleting run would
 * remove, or close (open support tickets with no reply for 12 months, rule
 * idle_support_tickets, in their own row and column), plus the profiles that
 * still have lastIp. Reads only, whatever RETENTION_MODE says, and builds no
 * indexes.
 *   bun run --cwd apps/server retention:count
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { runRetention } from "../services/retention/sweep";

console.log(`retention:count: target ${describeMongoUrl(ENV.DATABASE_URL)}`);
await createDb(ENV, {
	appName: "hype-retention-count",
	autoCreate: false,
	autoIndex: false,
});
try {
	const report = await runRetention({ mode: "count" });
	if ("collections" in report) {
		console.table(
			report.collections.map((c) => ({
				rule: c.rule,
				collection: c.collection,
				cutoff: c.cutoff,
				held: c.held,
				"older than cutoff": c.older,
				"would delete": c.wouldDelete,
				"would close": c.wouldClose,
				...c.dependents,
			}))
		);
		console.log(
			`holds: ${report.holds.activeBans} active bans, ${report.holds.openTickets} open tickets, ${report.holds.players} players held`
		);
		console.log(`profiles with lastIp: ${report.lastIp.remaining}`);
	}
} finally {
	await mongoose.disconnect();
}
