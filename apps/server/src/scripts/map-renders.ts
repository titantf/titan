/**
 * Saves the map stills drawn from the map files (titantf/titan#969): reads
 * the renderer's folder (scripts/game/mapstills: <folder>/<map>/stills.json and
 * its pictures), puts the pictures on the media bucket and records them as
 * `spectator` MapShots. Deletes nothing: older drawn stills are hidden.
 *   bun run --cwd apps/server maps:renders <folder>            dry run: counts, writes nothing
 *   bun run --cwd apps/server maps:renders <folder> --write    saves them
 *   bun run --cwd apps/server maps:renders <folder> --write cp_foo pl_bar
 * Settings (environment): the same as map-stills.ts. Safe to run twice.
 * Exit 0: done; 1: a map failed; 2: setup.
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { renderSchema, saveRender } from "../services/maps/stills/renders";
import { mediaBucketFrom } from "../services/maps/stills/store";

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { write: { type: "boolean" } },
});
const write = values.write === true;
const [folder, ...only] = positionals;

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!(databaseUrl && folder)) {
	console.error("map-renders: needs a folder and DATABASE_URL");
	process.exit(2);
}
const root = resolve(folder);
const bucket = write ? mediaBucketFrom(process.env) : null;
if (write && !bucket) {
	console.error("map-renders: --write needs the MEDIA_S3_* settings");
	process.exit(2);
}

console.log(
	`map-renders: target ${describeMongoUrl(databaseUrl)}${write ? "" : " (dry run)"}`
);
await createDb(
	{ DATABASE_URL: databaseUrl, NODE_ENV: "production" },
	{
		appName: "hype-map-renders",
		autoCreate: false,
		autoIndex: false,
		requireReplicaSet: false,
	}
);
await bucket?.probe();

const maps = readdirSync(root)
	.filter((name) => existsSync(join(root, name, "stills.json")))
	.filter((name) => only.length === 0 || only.includes(name))
	.sort();
const total = { covers: 0, empty: 0, hidden: 0, saved: 0 };
const failed: string[] = [];
for (const name of maps) {
	try {
		// biome-ignore lint/performance/noAwaitInLoops: one map at a time keeps the load on the live box small
		const report = await readFile(join(root, name, "stills.json"), "utf8");
		const render = renderSchema.parse(JSON.parse(report));
		const result = await saveRender(join(root, name), render, bucket);
		total.covers += result.coverSet ? 1 : 0;
		total.empty += result.saved === 0 ? 1 : 0;
		total.hidden += result.hidden;
		total.saved += result.saved;
		console.log(
			`  ${render.map}: ${result.saved} of ${render.stills.length}${result.coverSet ? ", cover" : ""}${result.hidden > 0 ? `, ${result.hidden} older hidden` : ""}`
		);
	} catch (error) {
		failed.push(name);
		console.error(`  ${name}: ${String(error)}`);
	}
}
await mongoose.disconnect();

console.log(
	`${maps.length} maps: ${total.saved} stills ${write ? "saved" : "to save"}, ${total.covers} covers set, ${total.hidden} older hidden, ${total.empty} maps with nothing to save, ${failed.length} failed`
);
if (failed.length > 0) {
	console.log(`Failed: ${failed.join(" ")}`);
	process.exit(1);
}
