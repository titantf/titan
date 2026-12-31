// Small indexes of the store_inventory collection, kept out of items.ts: each
// holds only the few copies with one mark. A query of one player's marked
// copies must name the field as the index's partialFilterExpression does, else
// MongoDB reads every copy of that player (27,000 for the largest backpack).
// Most are read by services/inventory/marked-copies.ts, which names the index: a
// change of its keys or name here belongs there too.
import type { Schema } from "mongoose";

/** Declares the indexes of a player's copies with a mark. */
export function indexMarkedCopies(schema: Schema): void {
	// The new items of one player: their count (every /me) and the "new" filter.
	schema.index(
		{ userId: 1, unseen: 1, itemId: 1, _id: -1 },
		{ partialFilterExpression: { unseen: true } }
	);
	// The presents of one player (#1351): a list that must not tell what is inside
	// looks them up first (services/inventory/present-view.ts).
	schema.index(
		{ userId: 1, "wrap.by": 1, _id: 1 },
		{ partialFilterExpression: { "wrap.by": { $type: "objectId" } } }
	);
	// The Unusual copies of one player (#1724): a grouped list gives them stacks of
	// their own (services/inventory/unusual-stacks.ts).
	schema.index(
		{ userId: 1, unusual: 1, _id: 1 },
		{ partialFilterExpression: { unusual: { $gt: 0 } } }
	);
	// A pet wears one title (#1949), also when two are put on it at once.
	schema.index(
		{ userId: 1, onPet: 1 },
		{
			partialFilterExpression: { onPet: { $type: "objectId" } },
			unique: true,
		}
	);
	// Their Shiny copies (#313), which have stacks of their own as well.
	schema.index(
		{ userId: 1, shiny: 1, _id: 1 },
		{ partialFilterExpression: { shiny: true } }
	);
	// With the Unusual ones, the copies that look different from their item
	// (CHANGED_LOOK in services/inventory/marked-copies.ts): the shop's Equip buttons
	// ask for all of a player's (#1459).
	schema.index(
		{ userId: 1, "paint.key": 1 },
		{ partialFilterExpression: { "paint.key": { $gt: "" } } }
	);
	schema.index(
		{ userId: 1, "titleSize.percent": 1 },
		{ partialFilterExpression: { "titleSize.percent": { $gt: 0 } } }
	);
	schema.index(
		{ userId: 1, styles: 1 },
		{ partialFilterExpression: { "styles.0": { $exists: true } } }
	);
	// The copies they named or described (#1358). With the Strange ones
	// (./item-tags.ts), each has a row of its own in the backpack in game, which
	// counts all others from an index (services/game/items/backpack-rows.ts).
	schema.index(
		{ userId: 1, "customName.at": 1 },
		{ partialFilterExpression: { "customName.at": { $exists: true } } }
	);
	schema.index(
		{ userId: 1, "customText.at": 1 },
		{ partialFilterExpression: { "customText.at": { $exists: true } } }
	);
	// Their pets, whose species is a number (services/inventory/pets/worn.ts).
	schema.index(
		{ userId: 1, "pet.species": 1 },
		{ partialFilterExpression: { "pet.species": { $gt: 0 } } }
	);
	// Their kept MvM weapons and the repaired ones, which every join of a game
	// server asks for (services/inventory/loadout-weapons.ts).
	schema.index(
		{ userId: 1, "weapon.classType": 1, _id: -1 },
		{ partialFilterExpression: { "weapon.classType": { $exists: true } } }
	);
	schema.index(
		{ userId: 1, updatedAt: -1 },
		{ partialFilterExpression: { "weapon.repairs": { $gt: 0 } } }
	);
}
