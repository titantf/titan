#!/usr/bin/env bun
/**
 * Deploy step (once, safe to re-run): loads the picture walls from the
 * manifests on R2 (https://media.titan.tf/gallery/<set>/manifest.json) into
 * GalleryImage. Idempotent: re-running adds nothing twice and keeps pictures
 * staff hid.
 *   bun run --cwd apps/server gallery:import            # both walls
 *   bun run --cwd apps/server gallery:import history    # one wall
 *   bun dist/gallery-import.mjs                         # in the API image
 *   bun dist/gallery-import.mjs --base https://example.test/gallery  # other host
 * Env: DATABASE_URL (apps/server env). Reads only the public manifests: no
 * R2 key needed.
 */
import { GALLERY_SETS, type GallerySetId } from "@hype/contracts/gallery";
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import { importGalleryArchive } from "../services/gallery/images-import";

const args = process.argv.slice(2);
const baseAt = args.indexOf("--base");
const base = baseAt >= 0 ? args[baseAt + 1] : undefined;
const asked = args.filter((_, i) => i !== baseAt && i !== baseAt + 1);
if (baseAt >= 0 && !base?.startsWith("https://")) {
	console.error("--base needs an https:// address");
	process.exit(1);
}
const unknown = asked.filter(
	(set) => !(GALLERY_SETS as readonly string[]).includes(set)
);
if (unknown.length > 0) {
	console.error(
		`Unknown set ${unknown.join(", ")} (expected ${GALLERY_SETS.join(" or ")})`
	);
	process.exit(1);
}
const sets = (asked.length > 0 ? asked : GALLERY_SETS) as GallerySetId[];

console.log(`gallery-import: target ${describeMongoUrl(ENV.DATABASE_URL)}`);
await createDb(ENV, { appName: "hype-gallery-import", autoIndex: false });
try {
	const results = await importGalleryArchive({
		base,
		sets,
	});
	for (const r of results) {
		console.log(
			`✓ ${r.set}: ${r.total} pictures in the manifest, ${r.added} added, ${r.updated} updated`
		);
	}
} catch (error) {
	console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
} finally {
	await mongoose.disconnect();
}
