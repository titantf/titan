// Writes the list of Valve's MvM missions the Mission Maker ships (#1436):
// each one's name, map, difficulty, number of waves and kinds of robot, read
// from the folder mvm_presets.py wrote. The missions themselves are not in
// the repository; the site loads the one that is picked from /assets/tf2/mvm.
//
//   bun tools/tf-assets/mvm-index.ts <tf2 asset folder>

import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { readPresetFolder } from "../../apps/web/src/lib/mvm/presets/folder";

const [folder] = process.argv.slice(2);
if (!folder) {
	throw new Error("Name the folder that is served at /assets/tf2.");
}
const out = join(
	import.meta.dir,
	"../../apps/web/src/lib/mvm/presets/missions.json"
);
const { entries } = readPresetFolder(join(folder, "mvm"));
// Tabs, as Biome formats the .json files under apps/web.
writeFileSync(out, `${JSON.stringify(entries, null, "\t")}\n`);
console.log(`${entries.length} missions -> ${out}`);
