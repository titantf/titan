// One-off item schema upgrade (owner seq 2097, 2113, 2117):
//  1. link rarity variants: definitions of one type sharing a name across
//     rarities get `parentId` = the lowest rarity definition (TF2 style);
//  2. strip the type explanation the legacy shop pasted into item
//     descriptions (services/inventory/legacy-explanations.ts); the text now
//     lives once per type in @hype/contracts/item-schema. The "No
//     description." placeholder goes too where a shared explanation shows;
//  3. with --levels only: give existing copies of definitions that have a
//     level range their one server roll (copies that already have a level are
//     never rerolled).
//
//   DATABASE_URL=... bun run apps/server/scripts/item-schema-upgrade.ts [--write --backup <file>] [--levels]
//
// Without --write it only prints the plan (counts per type, examples, the
// audit that no other text is lost, repeated paragraphs that stay). --write
// needs --backup: the file gets every description it changes (before and
// after) and every link, so staff can restore any of them. Idempotent:
// linked families, stripped descriptions and rolled copies are skipped on a
// second run.
import { writeFileSync } from "node:fs";

import { itemLevelRange } from "@hype/contracts/item-schema";
import {
	createDb,
	InventoryItemModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";

import { rollLevelIn } from "../src/services/inventory/levels";
import type { DescriptionStrip } from "../src/services/inventory/schema-upgrade";
import {
	lostText,
	planExplanationStrips,
	planVariantLinks,
} from "../src/services/inventory/schema-upgrade";

const args = process.argv.slice(2);
const write = args.includes("--write");
const levels = args.includes("--levels");
const backupAt = args.indexOf("--backup");
const backup = backupAt >= 0 ? args[backupAt + 1] : undefined;
const url = process.env.DATABASE_URL;
if (!url) {
	console.error("DATABASE_URL is required");
	process.exit(1);
}
if (write && !backup) {
	console.error("--write needs --backup <file>");
	process.exit(1);
}
// A dry run reads only: no index builds or collection creation on the target.
await createDb({ DATABASE_URL: url }, { autoCreate: false, autoIndex: false });

const defs = await StoreItemModel.find(
	{},
	{
		description: 1,
		maxLevel: 1,
		minLevel: 1,
		name: 1,
		parentId: 1,
		quality: 1,
		type: 1,
	}
).lean();

const variants = planVariantLinks(defs);
const explanations = planExplanationStrips(defs);
const lost = explanations.strips.flatMap((s) =>
	lostText(s).map((text) => ({ id: s.id, text }))
);
if (lost.length > 0) {
	console.error("Refusing: a strip would remove other text", lost);
	process.exit(1);
}

/**
 * One example per type, up to `n`: first types where the item keeps its own
 * text after the strip, then the most stripped types.
 */
function examples(strips: DescriptionStrip[], n: number) {
	const order = Object.entries(explanations.perType).sort(
		(a, b) => b[1] - a[1]
	);
	const candidates = order.flatMap(([type]) => {
		const withNote = strips.find((s) => s.type === type && s.after);
		const pick = withNote ?? strips.find((s) => s.type === type);
		return pick ? [pick] : [];
	});
	const picks = [
		...candidates.filter((s) => s.after),
		...candidates.filter((s) => !s.after),
	].slice(0, n);
	return picks.map(({ after, before, id, type }) => ({
		after,
		before,
		id,
		type,
	}));
}

if (write && backup) {
	writeFileSync(
		backup,
		JSON.stringify(
			{
				at: new Date().toISOString(),
				links: variants.links,
				strips: explanations.strips,
			},
			null,
			2
		)
	);
	if (variants.links.length > 0) {
		await StoreItemModel.bulkWrite(
			variants.links.map((l) => ({
				updateOne: {
					// Only still-unlinked rows: a hand-made link always wins.
					filter: { _id: l.id, parentId: null },
					update: { $set: { parentId: l.parentId } },
				},
			}))
		);
	}
	if (explanations.strips.length > 0) {
		await StoreItemModel.bulkWrite(
			explanations.strips.map((s) => ({
				updateOne: {
					// Unchanged since the plan was made, or skip.
					filter: { _id: s.id, description: s.before },
					update: { $set: { description: s.after } },
				},
			}))
		);
	}
}

let rolled = 0;
if (levels) {
	const ranges = new Map(
		defs.flatMap((d) => {
			const range = itemLevelRange(d);
			return range ? [[String(d._id), range] as const] : [];
		})
	);
	for await (const copy of InventoryItemModel.find(
		{
			itemId: { $in: [...ranges.keys()] },
			level: { $exists: false },
		},
		{ _id: 1, itemId: 1 }
	)
		.lean()
		.cursor()) {
		const range = ranges.get(String(copy.itemId));
		if (range && write) {
			// The level filter makes the roll happen once per copy.
			const res = await InventoryItemModel.updateOne(
				{ _id: copy._id, level: { $exists: false } },
				{ $set: { level: rollLevelIn(range) } }
			);
			rolled += res.modifiedCount;
		} else if (range) {
			rolled += 1;
		}
	}
}

console.log(
	JSON.stringify(
		{
			definitions: defs.length,
			descriptions: {
				changed: explanations.strips.length,
				examples: examples(explanations.strips, 5),
				explanationStrippedPerType: explanations.perType,
				explanationStrippedTotal: Object.values(explanations.perType).reduce(
					(a, b) => a + b,
					0
				),
				otherTextLost: lost.length,
				placeholdersCleared: explanations.placeholders,
				repeatedParagraphsKept: explanations.repeatedKept.slice(0, 15),
			},
			levels: levels ? { copiesLevelled: rolled } : "skipped (no --levels)",
			variants: {
				ambiguousNames: variants.ambiguous,
				familiesLinked: variants.families,
				variantsLinked: variants.links.length,
			},
			write,
		},
		null,
		2
	)
);
await mongoose.disconnect();
