/**
 * MvM runs of 2018 whose SteamIDs miss their last digit (#2878): fills in the
 * full id where exactly one known player fits (services/stats/old-run-ids.ts).
 *   bun apps/server/src/scripts/repair-old-run-ids.ts            dry run: how many rows
 *   bun apps/server/src/scripts/repair-old-run-ids.ts --write    fills them in
 * Safe to run twice. Prints counts only.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { repairOldRunIds } from "../services/stats/old-run-ids";

const { values } = parseArgs({ options: { write: { type: "boolean" } } });
const write = values.write === true;

console.log(
	`repair-old-run-ids: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, {
	appName: "hype-repair-old-run-ids",
	autoIndex: false,
});

try {
	const { ids, rows } = await repairOldRunIds(write);
	console.log(
		`  short ids: ${ids.one} fit one player, ${ids.none} fit nobody, ${ids.many} fit several`
	);
	console.log(
		`  rows of the certain ones: ${rows.runs} finished runs, ${rows.waves} waves, ${rows.players} players`
	);
} finally {
	await mongoose.disconnect();
}
