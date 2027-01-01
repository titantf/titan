/**
 * EXP packs that gave more XP than their label (#2050): take the extra back
 * from the players on the list (services/inventory/exp-pack-correction.ts).
 *   bun apps/server/src/scripts/correct-exp-packs.ts [--write] [--lower-spent] < list
 * The list has one SteamID64 per line. A dry run without --write. A player
 * whose score would fall below the XP spent on rebirths is left alone, unless
 * --lower-spent takes the extra from before the last rebirth off that too.
 * Safe to run twice: a pack is corrected once, with one message per player.
 * Prints each player before and after as JSON: keep the output private.
 */
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { correctExpPacks } from "../services/inventory/exp-pack-correction";

const { values } = parseArgs({
	options: {
		"lower-spent": { type: "boolean" },
		write: { type: "boolean" },
	},
});
const write = values.write === true;
const whenShort = values["lower-spent"] === true ? "lowerSpent" : "stop";

const lines = (await text(process.stdin)).split("\n").map((l) => l.trim());
const players = [...new Set(lines.filter((line) => line !== ""))];
if (players.length === 0 || players.some((id) => !isSteamId64(id))) {
	console.error("The list needs one SteamID64 per line");
	process.exit(2);
}

console.log(
	`correct-exp-packs: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}, ${players.length} players`
);
await createDb(ENV, {
	appName: "hype-correct-exp-packs",
	autoCreate: false,
	autoIndex: false,
});
try {
	for (const steamId of players) {
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time, in list order
		const report = await correctExpPacks({ steamId, whenShort, write });
		console.log(JSON.stringify({ steamId, ...report }));
		if (report.stopped) {
			process.exitCode = 1;
		}
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
} finally {
	await mongoose.disconnect();
}
