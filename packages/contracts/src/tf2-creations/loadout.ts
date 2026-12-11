// Loadouts (TF2 tool 1): one class, the items it wears and the weapon in its
// hands, exactly what the TF2 builder on /loadout shows. The item rules that
// need no catalog are in ./loadout-item; the server adds the item catalog
// checks on top.

import { z } from "zod";

import { tfClassSchema } from "./common";
import type { CreationTypes } from "./creation";
import { defineCreationContract } from "./creation";
import { loadoutItemsSchema } from "./loadout-item";

/** The weapon slots a merc can hold up in the builder. */
export const HELD_SLOTS = ["primary", "secondary", "melee"] as const;
export const heldSlotSchema = z.enum(HELD_SLOTS);
export type HeldSlot = z.infer<typeof heldSlotSchema>;

export const loadoutContract = defineCreationContract({
	body: {},
	filters: { class: tfClassSchema.optional() },
	kind: "loadout",
	limits: { maxPerOwner: 200, maxRequestBytes: 16 * 1024 },
	path: "loadouts",
	preview: {
		class: tfClassSchema,
		/** The weapon slot in the merc's hands. */
		held: heldSlotSchema,
		items: loadoutItemsSchema,
		schemaVersion: z.literal(1),
	},
});

export type Loadout = CreationTypes<typeof loadoutContract>;
