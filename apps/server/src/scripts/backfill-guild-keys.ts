/**
 * One-off at the deploy that ships the guild look-alike keys: give guilds
 * created before it their `tagLookKey` / `nameLookKey`
 * (services/guilds/keys-backfill.ts). Moves nothing else.
 *   bun run --cwd apps/server guilds:backfill-keys            dry run: counts only
 *   bun run --cwd apps/server guilds:backfill-keys --write    writes the keys
 * Safe to run twice. Clashes (two old guilds that read the same) are listed
 * by tag; rename the newer one (staff tools), then run it again.
 */
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { backfillGuildKeys } from "../services/guilds/keys-backfill";

const { values } = parseArgs({ options: { write: { type: "boolean" } } });
const write = values.write === true;

console.log(
	`backfill-guild-keys: target ${describeMongoUrl(ENV.DATABASE_URL)}${write ? "" : " (dry run)"}`
);
await createDb(ENV, { appName: "hype-backfill-guild-keys", autoIndex: false });
const result = await backfillGuildKeys({ write });
await mongoose.disconnect();
for (const clash of result.clashes) {
	console.log(
		`  clash: [${clash.tag}] ${clash.field} reads like [${clash.with}]`
	);
}
console.log(
	`✓ ${result.scanned} guilds read, ${result.updated} ${write ? "updated" : "to update"}, ${result.unchanged} already right, ${result.clashes.length} clashes`
);
