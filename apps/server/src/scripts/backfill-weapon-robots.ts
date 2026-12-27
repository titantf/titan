/**
 * A robot for the Mythic and Exotic weapons with random stats from before #2929
 * (services/game/items/weapon-robots.ts).
 *   bun apps/server/src/scripts/backfill-weapon-robots.ts                  dry run: counts them
 *   bun apps/server/src/scripts/backfill-weapon-robots.ts --write <file>   saves them as they are to <file>, then gives each a robot
 * Safe to run twice: a weapon that has a robot keeps it.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import {
	giveWeaponRobots,
	type TieredWeapon,
	tieredWeapons,
	withoutRobot,
} from "../services/game/items/weapon-robots";

const { values } = parseArgs({ options: { write: { type: "string" } } });
const file = values.write;

function count(when: string, weapons: readonly TieredWeapon[]) {
	const missing = withoutRobot(weapons).length;
	console.log(
		`${when}: ${weapons.length} Mythic and Exotic weapons with random stats, ${missing} without a robot`
	);
	const groups = new Map<string, number>();
	for (const { place, weapon } of weapons) {
		const robot = weapon.robot ? "with a robot" : "without a robot";
		const group = `${place}, ${weapon.tier}, ${robot}`;
		groups.set(group, (groups.get(group) ?? 0) + 1);
	}
	for (const [group, rows] of [...groups].sort()) {
		console.log(`  ${group}: ${rows}`);
	}
}

console.log(
	`backfill-weapon-robots: target ${describeMongoUrl(ENV.DATABASE_URL)}${file ? "" : " (dry run)"}`
);
await createDb(ENV, {
	appName: "hype-backfill-weapon-robots",
	autoIndex: false,
});

try {
	const before = await tieredWeapons();
	count("before", before);
	if (file) {
		const missing = withoutRobot(before);
		// "wx": never over an earlier backup.
		writeFileSync(file, JSON.stringify(missing), { flag: "wx" });
		console.log(`saved ${missing.length} weapons to ${file}`);
		console.log(`given a robot: ${await giveWeaponRobots(missing)}`);
		count("after", await tieredWeapons());
	}
} finally {
	await mongoose.disconnect();
}
