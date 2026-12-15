#!/usr/bin/env bun
/**
 * Updates hub tasks. Every task but `legacy` is for a development database
 * and refuses NODE_ENV=production (on prod the hourly job imports Steam):
 *
 *   cd apps/server
 *   bun src/scripts/updates.ts import        # Steam history + hype records
 *   bun src/scripts/updates.ts sync          # hype records only
 *   bun src/scripts/updates.ts export <dir>  # <dir>/updates.json + <dir>/media/
 *   bun src/scripts/updates.ts seed <dir>    # load an export, then sync
 *   bun src/scripts/updates.ts legacy <file> # legacy public tables export
 *
 * `import` reads the titantf Steam group from Steam itself (1 request a
 * second, services/updates/steam-client.ts) and needs UPDATES_STEAM_IMPORT
 * on, like the hourly job. `seed` needs nothing from the network. `legacy`
 * needs UPDATES_LEGACY_IMPORT on, which stays off while Security holds the
 * legacy import; it is the one task meant for prod, run once by hand on
 * Infra's export of the old site's public tables after the hold lifts.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

process.env.JOBS_ENABLED = "false";
process.env.PUSH_ENABLED = "false";

const { ENV } = await import("../env.server");
const [command, dir] = process.argv.slice(2);
if (ENV.NODE_ENV === "production" && command !== "legacy") {
	console.error(
		"Refusing to run this updates task with NODE_ENV=production (only `legacy` runs on prod)."
	);
	process.exit(1);
}
const usage =
	"Usage: bun src/scripts/updates.ts import | sync | export <dir> | seed <dir> | legacy <file>";
if (
	!(command && ["import", "sync", "export", "seed", "legacy"].includes(command))
) {
	console.error(usage);
	process.exit(1);
}
if (
	(command === "export" || command === "seed" || command === "legacy") &&
	!dir
) {
	console.error(usage);
	process.exit(1);
}

const { createDb, mongoose, UpdateEntryModel } = await import("@hype/db");
const { syncHypeRecords } = await import("../services/updates/hype-sync");
await createDb(ENV, { appName: "hype-updates-script" });
await UpdateEntryModel.createIndexes();

try {
	if (command === "import") {
		const { steamImportEnabled } = await import("../jobs/pkg-updates");
		if (!steamImportEnabled()) {
			throw new Error("UPDATES_STEAM_IMPORT is off.");
		}
		const { politeSteamFetch } = await import(
			"../services/updates/steam-client"
		);
		const { importSteamAnnouncements } = await import(
			"../services/updates/steam-import"
		);
		const steam = await importSteamAnnouncements({ fetch: politeSteamFetch });
		console.log(
			JSON.stringify({ hype: await syncHypeRecords(), steam }, null, 2)
		);
	} else if (command === "sync") {
		console.log(JSON.stringify(await syncHypeRecords(), null, 2));
	} else if (command === "export" && dir) {
		const { exportUpdates } = await import("../services/updates/transfer");
		const { data, pictures } = await exportUpdates();
		mkdirSync(join(dir, "media"), { recursive: true });
		for (const picture of pictures) {
			writeFileSync(join(dir, "media", picture.file), picture.bytes);
		}
		writeFileSync(
			join(dir, "updates.json"),
			`${JSON.stringify(data, null, "\t")}\n`
		);
		console.log(
			`Exported ${data.entries.length} entries and ${pictures.length} pictures to ${dir}`
		);
	} else if (command === "seed" && dir) {
		const { loadUpdates } = await import("../services/updates/transfer");
		const raw = JSON.parse(readFileSync(join(dir, "updates.json"), "utf8"));
		const result = await loadUpdates(raw, (file) =>
			Promise.resolve(new Uint8Array(readFileSync(join(dir, "media", file))))
		);
		console.log(JSON.stringify(result, null, 2));
	} else if (command === "legacy" && dir) {
		const { legacyImportEnabled } = await import("../jobs/pkg-updates");
		if (!legacyImportEnabled()) {
			throw new Error(
				"UPDATES_LEGACY_IMPORT is off (Security holds the legacy import)."
			);
		}
		const { importLegacyPublic } = await import(
			"../services/updates/legacy-import"
		);
		const result = await importLegacyPublic(
			JSON.parse(readFileSync(dir, "utf8"))
		);
		console.log(JSON.stringify(result, null, 2));
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	await mongoose.disconnect();
}
