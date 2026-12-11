// Release step of the name tag slot after the name (slot 60). Run once on
// deploy, after `db:sync-indexes` and BEFORE the new server version serves
// requests (the workshop step swaps every stored Name Dye written in the old
// order). Safe to run again: step 1 only moves what is still in slot 3, step 2
// records a marker in `data_migrations`.
//
//   DATABASE_URL=mongodb://… bun run --cwd apps/server name-tags:release [--dry-run]
import { mongoose } from "@hype/db";

import {
	fixWorkshopNameDyeOrder,
	moveStarredTagsToBackSlot,
} from "../src/services/inventory/name-tag-release";

const url = process.env.DATABASE_URL;
if (!url) {
	console.error("name-tags-release: DATABASE_URL is not set");
	process.exit(2);
}
const dryRun = process.argv.includes("--dry-run");

await mongoose.connect(url, { autoIndex: false });
try {
	const starred = await moveStarredTagsToBackSlot({ dryRun });
	const workshop = await fixWorkshopNameDyeOrder({ dryRun });
	console.log(
		JSON.stringify(
			{
				dryRun,
				starredTags: starred,
				workshopNameDyes: workshop ?? "already done",
			},
			null,
			2
		)
	);
} finally {
	await mongoose.disconnect();
}
