/**
 * Old titan.tf data into hype, one importer at a time:
 *   map-ratings    map_ratings.tsv (maprate export) → MapRating + map totals
 *                  (services/maps/legacy-ratings.ts)
 *   contract-runs  migrated `job_run` + `legacy_job_run_task` → the runs
 *                  players held at cutover, opened again
 *                  (services/game/challenges-contracts/import-run-tasks.ts)
 *   unreleased     `legacy_unreleased` → UnreleasedEntry, never public
 *                  (services/updates/legacy-unreleased.ts)
 *
 *   cd apps/server
 *   bun src/scripts/legacy-imports.ts <importer> --target <mongodb-url> [--file <tsv>]            dry run
 *   bun src/scripts/legacy-imports.ts <importer> --target <mongodb-url> [--file <tsv>] --write    imports
 *   bun src/scripts/legacy-imports.ts <importer> --target <mongodb-url> --undo [--write]          undo
 *
 * The database is only ever `--target`: DATABASE_URL and .env are ignored
 * (and DATABASE_URL is set to the target for every module loaded after).
 * Without `--write` nothing is written. Every importer is safe to run twice.
 * Prints one JSON report on stdout; exit 2 on a usage error.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const KINDS = ["map-ratings", "contract-runs", "unreleased"] as const;
type Kind = (typeof KINDS)[number];

const USAGE = `usage: bun src/scripts/legacy-imports.ts <${KINDS.join("|")}> --target <mongodb-url> [--file <map_ratings.tsv>] [--undo] [--write]
  dry run unless --write; --target is required (DATABASE_URL is never used)
  map-ratings needs --file (the TSV export) unless --undo`;

const MONGO_URL_RE = /^mongodb(\+srv)?:\/\//;

function fail(message: string): never {
	console.error(`legacy-imports: ${message}\n${USAGE}`);
	process.exit(2);
}

function parse() {
	try {
		return parseArgs({
			allowPositionals: true,
			options: {
				file: { type: "string" },
				target: { type: "string" },
				undo: { type: "boolean" },
				write: { type: "boolean" },
			},
		});
	} catch (error) {
		return fail(error instanceof Error ? error.message : String(error));
	}
}
const { positionals, values } = parse();
const kind = positionals[0] as Kind;
if (positionals.length !== 1 || !KINDS.includes(kind)) {
	fail("name exactly one importer");
}
const target = values.target ?? "";
if (!MONGO_URL_RE.test(target)) {
	fail("--target <mongodb-url> is required");
}
const write = values.write === true;
const undo = values.undo === true;
const file = values.file ?? "";
if (kind === "map-ratings" && !undo && !existsSync(file)) {
	fail(file ? `no file ${file}` : "--file <map_ratings.tsv> is required");
}

// every module loaded from here on sees the target only
process.env.DATABASE_URL = target;

const { describeMongoUrl } = await import("@hype/db/lib/mongo-url");
const { mongoose } = await import("@hype/db");

console.error(
	`legacy-imports: ${kind}${undo ? " undo" : ""} on ${describeMongoUrl(target)} (${write ? "WRITE" : "dry run, nothing written"})`
);
await mongoose.connect(target, {
	appName: "hype-legacy-imports",
	autoIndex: false,
});

async function run(): Promise<unknown> {
	const dryRun = !write;
	if (write) {
		const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
		if (!hello?.setName) {
			throw new Error("the target is no replica set (transactions needed)");
		}
	}
	if (kind === "map-ratings") {
		const m = await import("../services/maps/legacy-ratings");
		return undo
			? await m.undoLegacyMapRatings({ dryRun })
			: await m.importLegacyMapRatings({
					dryRun,
					text: readFileSync(file, "utf8"),
				});
	}
	if (kind === "contract-runs") {
		if (undo) {
			const m = await import(
				"../services/game/challenges-contracts/import-run-tasks-undo"
			);
			return await m.undoLegacyOpenRuns({ dryRun });
		}
		const m = await import(
			"../services/game/challenges-contracts/import-run-tasks"
		);
		return await m.importLegacyOpenRuns({ dryRun });
	}
	const m = await import("../services/updates/legacy-unreleased");
	if (undo) {
		return await m.undoLegacyUnreleased({ dryRun });
	}
	if (write) {
		const { UnreleasedEntryModel } = await import("@hype/db");
		await UnreleasedEntryModel.createIndexes();
	}
	return await m.importLegacyUnreleased({ dryRun });
}

let code = 0;
try {
	console.log(JSON.stringify(await run(), null, 2));
} catch (error) {
	console.error(`legacy-imports: failed: ${String(error)}`);
	code = 1;
} finally {
	await mongoose.disconnect();
}
process.exit(code);
