// One-off migration (ARCHITECTURE.md §9.2, §15.1 item 6): new GameServer
// registrations default to `trust: "community"`; the servers imported from
// the legacy `heartbeat_nodes` registry are the official ones.
//
//   bun run apps/server/scripts/game/set-official-trust.ts [--dry-run] [--address host:port ...]
//
// Without --address: every server with a legacy id (imported) and no explicit
// trust change by an admin since. With --address: exactly those servers.
import { createDb, GameServerModel, mongoose } from "@hype/db";

const dryRun = process.argv.includes("--dry-run");
const addresses = process.argv
	.map((a, i, all) => (all[i - 1] === "--address" ? a : null))
	.filter((a): a is string => a !== null);
const url = process.env.DATABASE_URL;
if (!url) {
	console.error("DATABASE_URL is required");
	process.exit(1);
}
await createDb({ DATABASE_URL: url });

const filter: Record<string, unknown> =
	addresses.length > 0
		? { address: { $in: addresses } }
		: { legacyId: { $type: "number" }, trust: { $ne: "official" as const } };
const servers = await GameServerModel.find(filter)
	.select("address trust")
	.lean();
for (const s of servers) {
	console.log(
		`${dryRun ? "[dry-run] " : ""}${s.address}: ${s.trust} → official`
	);
}
if (!dryRun && servers.length > 0) {
	await GameServerModel.updateMany(
		{ _id: { $in: servers.map((s) => s._id) } },
		{ $set: { trust: "official" } }
	);
}
console.log(`${servers.length} server(s)${dryRun ? " would be" : ""} updated`);
await mongoose.disconnect();
