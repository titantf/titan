// The loadout presets themselves (#2024): the list a player keeps, with names,
// an order, picks per class, copies and shuffles. What replaces or removes
// picks answers an `undoId`, which takes it back for a week. The slots of a
// preset are changed by ./loadout.ts, under the number of the preset or of one
// class of it.
import { hasRole } from "@hype/auth";
import type { LoadoutSlotView } from "@hype/contracts/inventory";
import {
	addPresetBodySchema,
	changePresetBodySchema,
	copyPresetBodySchema,
	copySlotBodySchema,
	type LoadoutPresetsResponse,
	loadoutLayerSchema,
	loadoutPresetSchema,
	loadoutPresetViewSchema,
	presetOrderBodySchema,
	presetUndoSchema,
	randomPresetBodySchema,
	shufflePresetBodySchema,
} from "@hype/contracts/loadout-presets";
import { petsShownTo } from "@hype/contracts/pets";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { fillRandomSlotsFromWebsite } from "../../services/game/items/rolls";
import {
	addPreset,
	changePreset,
	copyPreset,
	deletePreset,
	duplicatePreset,
	orderPresets,
	setRandomPreset,
} from "../../services/inventory/presets/edit";
import { shuffleLayer } from "../../services/inventory/presets/shuffle";
import { copySlot } from "../../services/inventory/presets/slot-copy";
import { undoPresetChange } from "../../services/inventory/presets/undo";
import { presetsView } from "../../services/inventory/presets/view";
import { refreshGameTitles } from "../../services/titles/game-tag";
import { loadoutLimit, me } from "./shared";

const tags = ["inventory"];
const NOT_FOUND = { code: "PRESET_NOT_FOUND", status: 404 } as const;
const BAD_NAME = [
	{ code: "INVALID_NAME", status: 400 },
	{ code: "NAME_NOT_ALLOWED", status: 400 },
	{ code: "NAME_TAKEN", status: 409 },
] as const;

const slotDefSchema = z.object({
	category: z.string(),
	group: z.string(),
	label: z.string(),
	slot: z.number().int(),
});

const presetsSchema: z.ZodType<LoadoutPresetsResponse> = z.object({
	activePreset: loadoutPresetSchema,
	layers: z.record(
		z.string(),
		z.array(slotDefSchema.loose() as unknown as z.ZodType<LoadoutSlotView>)
	),
	presets: z.array(loadoutPresetViewSchema),
	randomPreset: randomPresetBodySchema.shape.when,
	serverPresets: z.record(z.string(), loadoutPresetSchema),
	slots: z.array(slotDefSchema),
});

const presetParam = validate(
	"param",
	z.object({ preset: loadoutPresetSchema })
);

export const loadoutPresetRoutes = new Hono<AppEnv>()
	.get(
		"/loadout/presets",
		describe({
			description:
				"The presets in your order. `layers` holds the slots that have something in them, by layer: the number of a preset for what every class wears, and that number plus 100000 times the class (1 to 9) for the picks of one class.",
			response: presetsSchema,
			summary: "Your loadout presets and what is in them",
			tags,
		}),
		requireUser,
		async (c) =>
			c.json(
				await presetsView(
					currentProfile(c),
					petsShownTo(hasRole(currentUser(c).role, "mod"))
				)
			)
	)
	.post(
		"/loadout/presets",
		describe({
			errors: [...BAD_NAME, { code: "TOO_MANY_PRESETS", status: 409 }],
			response: loadoutPresetViewSchema,
			summary: "Add an empty loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		validate("json", addPresetBodySchema),
		async (c) => c.json(await addPreset(me(c), c.req.valid("json").name))
	)
	.put(
		"/loadout/presets/order",
		describe({
			response: presetOrderBodySchema,
			summary: "Put your loadout presets in another order",
			tags,
		}),
		requireUser,
		loadoutLimit,
		validate("json", presetOrderBodySchema),
		async (c) => c.json(await orderPresets(me(c), c.req.valid("json").ids))
	)
	.put(
		"/loadout/presets/random",
		describe({
			description:
				"Take one of your presets at random on every spawn, round or map; null turns it off. A preset tied to your class or to the server goes first.",
			response: randomPresetBodySchema,
			summary: "Use a random loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		validate("json", randomPresetBodySchema),
		async (c) => c.json(await setRandomPreset(me(c), c.req.valid("json").when))
	)
	.post(
		"/loadout/presets/copy",
		describe({
			description:
				"Copy a class to other classes, or a preset to other presets (layers, as in the list). What was there is replaced; `undoId` takes it back.",
			errors: [NOT_FOUND],
			response: presetUndoSchema,
			summary: "Copy a loadout preset or one class of it",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		validate("json", copyPresetBodySchema),
		async (c) => {
			const owner = me(c);
			const { from, to } = c.req.valid("json");
			const undo = await copyPreset(owner, from, to);
			await refreshGameTitles([owner.steamId]);
			return c.json(undo);
		}
	)
	.post(
		"/loadout/presets/slot",
		describe({
			description:
				"Use what is in one slot of a layer on other classes, in one or more presets; without classes it comes off every class that has it. A preset with one set for all classes changes only when every class is chosen. `undoId` takes it back.",
			errors: [
				NOT_FOUND,
				{ code: "INVALID_SLOT", status: 400 },
				{ code: "SLOT_EMPTY", status: 409 },
				{ code: "NOTHING_TO_CHANGE", status: 409 },
			],
			response: presetUndoSchema,
			summary: "Use the item of a loadout slot on other classes",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		validate("json", copySlotBodySchema),
		async (c) => {
			const owner = me(c);
			const undo = await copySlot(owner, c.req.valid("json"));
			await refreshGameTitles([owner.steamId]);
			return c.json(undo);
		}
	)
	.post(
		"/loadout/presets/undo",
		describe({
			errors: [{ code: "UNDO_GONE", status: 404 }],
			response: z.object({ layers: z.array(loadoutLayerSchema) }),
			summary: "Take back a change of your loadout presets",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		validate("json", z.object({ undoId: objectId })),
		async (c) => {
			const owner = me(c);
			const done = await undoPresetChange(owner, c.req.valid("json").undoId);
			await refreshGameTitles([owner.steamId]);
			return c.json(done);
		}
	)
	.patch(
		"/loadout/presets/:preset",
		describe({
			description:
				"Only what you send changes. `name: null` is the letter again; `classes` are the classes that take this preset by themselves; `perClass` lets classes have picks of their own; `locks` are the slots a shuffle leaves alone; `shuffle` rolls the preset again by itself.",
			errors: [...BAD_NAME, NOT_FOUND],
			response: loadoutPresetViewSchema,
			summary: "Rename or set up a loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		presetParam,
		validate("json", changePresetBodySchema),
		async (c) => {
			const owner = me(c);
			const change = c.req.valid("json");
			const changed = await changePreset(
				owner,
				c.req.valid("param").preset,
				change
			);
			// Titles of single classes come and go with it (#6957).
			if (change.perClass !== undefined) {
				await refreshGameTitles([owner.steamId]);
			}
			return c.json(changed);
		}
	)
	.post(
		"/loadout/presets/:preset/duplicate",
		describe({
			errors: [NOT_FOUND, { code: "TOO_MANY_PRESETS", status: 409 }],
			response: loadoutPresetViewSchema,
			summary: "Duplicate a loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		presetParam,
		async (c) =>
			c.json(await duplicatePreset(me(c), c.req.valid("param").preset))
	)
	.post(
		"/loadout/presets/:layer/shuffle",
		describe({
			description:
				"Put other items of yours in the slots of a preset, or of one class of it: from everything you own or only your favourites. Locked slots stay. Nothing is used up or changed.",
			errors: [NOT_FOUND, { code: "NOTHING_TO_SHUFFLE", status: 409 }],
			response: presetUndoSchema.extend({ shuffled: z.number().int() }),
			summary: "Shuffle a loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		validate("param", z.object({ layer: loadoutLayerSchema })),
		validate("json", shufflePresetBodySchema),
		async (c) =>
			c.json(
				await shuffleLayer(
					me(c),
					c.req.valid("param").layer,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/loadout/presets/:preset",
		describe({
			errors: [NOT_FOUND, { code: "LAST_PRESET", status: 409 }],
			response: presetUndoSchema.extend({ activePreset: loadoutPresetSchema }),
			summary: "Delete a loadout preset",
			tags,
		}),
		requireUser,
		loadoutLimit,
		idempotent({ required: false }),
		presetParam,
		async (c) => {
			const owner = me(c);
			const done = await deletePreset(owner, c.req.valid("param").preset);
			// The preset used now may have random slots without a roll (#4286).
			await fillRandomSlotsFromWebsite(owner);
			await refreshGameTitles([owner.steamId]);
			return c.json(done);
		}
	);
