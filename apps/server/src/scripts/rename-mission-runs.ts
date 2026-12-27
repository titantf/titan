/**
 * Gives MvM runs that were saved under a mission's title the name of its file
 * (#2944, services/stats/mission-run-rename.ts).
 *   bun apps/server/src/scripts/rename-mission-runs.ts --map mvm_production_rc6 \
 *     --from int_low_carbon_steal --to mvm_production_rc6_int_low_carbon_steal
 * Dry run: how many rows. With --write it renames them. Safe to run twice.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { renameMissionRuns } from "../services/stats/mission-run-rename";

const { values } = parseArgs({
	options: {
		from: { type: "string" },
		map: { type: "string" },
		to: { type: "string" },
		write: { type: "boolean" },
	},
});
const { from, map, to, write = false } = values;
if (!(from && map && to?.startsWith("mvm_"))) {
	throw new Error("Needs --map, --from and --to (the mission file's name).");
}

console.log(
	`rename-mission-runs: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, {
	appName: "hype-rename-mission-runs",
	autoIndex: false,
});

try {
	const done = await renameMissionRuns({ from, map, to }, write);
	console.log(
		`  ${done.runs} rows of finished runs, ${done.waves} of waves, ${done.stars} of paid stars, ${done.starTimes} of star times`
	);
} finally {
	await mongoose.disconnect();
}
