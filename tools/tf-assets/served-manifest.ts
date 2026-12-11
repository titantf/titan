// Writes served-manifest.json: the converted files the web app can name in
// its own code, as they are in the asset folders the site serves. The files
// the indexes name (item models and icons from the catalogs, BLU textures,
// map skies and light) are left out; scripts/check-assets.ts in apps/web
// follows the indexes on a live origin instead. apps/web's asset-names test
// holds every name the code builds against this list, so a renamed file
// fails a test, not a page. Run it after a conversion that adds or renames
// class files, props, maps or test-conversion models:
//
//   bun tools/tf-assets/served-manifest.ts [tf folder] [tf2 folder]
//
// The folders default to TF_ASSETS (E:\party-tf\assets, served at /assets/tf)
// and TF2_ASSETS_DIR (E:\titan-avatar-assets, served at /assets/tf2).

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const tfRoot = resolve(
	process.argv[2] ?? process.env.TF_ASSETS ?? "E:\\party-tf\\assets"
);
const tf2Root = resolve(
	process.argv[3] ?? process.env.TF2_ASSETS_DIR ?? "E:\\titan-avatar-assets"
);
const out = join(import.meta.dir, "served-manifest.json");

/** /assets/tf folders whose files only an index names. */
const TF_BY_INDEX = [
	/^icons\//u,
	/^skins\/models\//u,
	/^models\/(?:player|weapons|workshop|workshop_partner)\//u,
	/^maps\/(?:sky|light)\//u,
];
/** The tools' own run reports, which the site never asks for. */
const TF_TOOL_FILES = /(?:^|\/)manifest\.json$/u;
/** /assets/tf2: each conversion's models and manifest, and its effect files. */
const TF2_NAMED = /^[\w-]+\/(?:[\w.-]+\.glb|manifest\.json|fx\/\d+\.json)$/u;

function walk(root: string, dir = root): string[] {
	const files: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			files.push(...walk(root, full));
		} else {
			files.push(relative(root, full).split(sep).join("/"));
		}
	}
	return files;
}

const tf = walk(tfRoot)
	.filter((path) => !TF_TOOL_FILES.test(path))
	.filter((path) => !TF_BY_INDEX.some((pattern) => pattern.test(path)))
	.map((path) => `/assets/tf/${path}`);
const tf2 = walk(tf2Root)
	.filter((path) => TF2_NAMED.test(path))
	.map((path) => `/assets/tf2/${path}`);
const index = JSON.parse(
	readFileSync(join(tfRoot, "maps", "index.json"), "utf8")
) as { maps: { id: string }[] };

const manifest = {
	files: [...tf, ...tf2].sort(),
	maps: index.maps.map((map) => map.id).sort(),
};
// Two-space JSON, as Biome formats .json files.
writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
	`${manifest.files.length} files (${tf.length} tf, ${tf2.length} tf2), ${manifest.maps.length} maps -> ${out}`
);
