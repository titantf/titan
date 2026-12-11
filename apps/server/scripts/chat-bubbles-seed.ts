// Creates the starter Chat Bubble items (owner seq 2286): the 24 starter
// phrases and the December one (services/inventory/chat-bubbles.ts). Item
// definitions have no create API, so staff run this once per database.
//
//   DATABASE_URL=... bun run apps/server/scripts/chat-bubbles-seed.ts [--write]
//
// Without --write it only prints the plan. Idempotent: a bubble is matched by
// its type and function, so a second run creates nothing and never changes a
// price or rarity staff set since.
import { createDb, mongoose, StoreItemModel } from "@hype/db";

import {
	STARTER_BUBBLES,
	starterItemFields,
} from "../src/services/inventory/chat-bubbles";

const write = process.argv.slice(2).includes("--write");
const url = process.env.DATABASE_URL;
if (!url) {
	console.error("DATABASE_URL is required");
	process.exit(1);
}
await createDb({ DATABASE_URL: url });

let created = 0;
for (const bubble of STARTER_BUBBLES) {
	const fields = starterItemFields(bubble);
	// biome-ignore lint/performance/noAwaitInLoops: 25 rows, one at a time keeps the log in order
	const existing = await StoreItemModel.exists({
		function: fields.function,
		type: { $in: ["Chat Bubble", "Limited Chat Bubble"] },
	});
	if (existing) {
		console.log(`exists   ${bubble.phrase}`);
		continue;
	}
	console.log(
		`${write ? "create" : "plan"}   ${bubble.phrase} (${bubble.quality}, ${bubble.price === 0 ? "free" : `$${(bubble.price / 100).toFixed(2)}`})`
	);
	if (write) {
		await StoreItemModel.create(fields);
		created += 1;
	}
}
console.log(
	write ? `created ${created} chat bubbles` : "dry run: pass --write to create"
);
await mongoose.disconnect();
