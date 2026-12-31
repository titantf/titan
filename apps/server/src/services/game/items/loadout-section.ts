// Snapshot section `loadout` (public) of the items domain: the preset in use,
// for everyone and for each class that differs (#2024). The loader is
// deterministic: it only reads stored state (random choices come from
// `GameLoadoutRoll`) and emits keys in a fixed order, so the snapshot ETag is
// stable. A painted name tag or title slot (#1357) shows its paint: `function`
// its colour, `gradient` its spec. An Unusual item
// (contracts/unusual-effects.ts: titles, gravestones, emotes, AFK sprites) has
// its effect in `unusual`. The styles of the copy (#1678) are already in it:
// still colours have no `gradient`, a quiet one has no `unusual`.
import {
	type ItemPaint,
	isColouredTextType,
	isPaintableItemType,
	isTintedItemType,
	paintColour,
	paintGradient,
} from "@hype/contracts/item-paint";
import { classOfLayer } from "@hype/contracts/loadout-presets";
import { isMiniHatSlot } from "@hype/contracts/mini-hats";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import {
	formatTitleGradient,
	parseTitleGradient,
} from "@hype/contracts/title-gradient";
import {
	unusualGameSpec,
	unusualView,
} from "@hype/contracts/unusual-effect-list";
import { canBeUnusual } from "@hype/contracts/unusual-effects";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import {
	LOADOUT_SLOT_KEYS,
	LOADOUT_SLOTS,
	type LoadoutSection,
	type LoadoutSlotView,
} from "@hype/game-contract";

import { isCollectableTier, withEffectFunctions } from "../../inventory";
import { linkedPreset } from "../../inventory/loadout-servers";
import { wornCandidates } from "../../inventory/marked-copies";
import { wornInSlot } from "../../inventory/pets/pet-slot";
import { readPresets, shownLayers } from "../../inventory/presets/list";
import { momentsOf } from "../../inventory/presets/moments";
import { rollsOf } from "../../inventory/presets/undo";
import { hasStyle } from "../../inventory/style-view";
import type { WornCandidate } from "../../inventory/worn-copy";
import { NOT_WRAPPED, wrappedOnlyDefs } from "../../inventory/wrapped";
import { titleItemColour } from "../../titles/equipped";
import type { SectionLoadCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { type AutoShuffle, autoShuffleOf, entryOf } from "./auto-shuffle";
import {
	activePreset,
	EMPTY_ITEM_FIELDS,
	type ItemDefLike,
	itemFields,
	rollSlotId,
	slotKeyOfId,
	slotSpec,
} from "./common";
import { addWornPet } from "./pet-slot";

const oid = (id: unknown) => new mongoose.Types.ObjectId(String(id));

/**
 * The definition a loadout slot sends. Collectable tiers are never used
 * (#821), so none is sent from a consumable slot (equipped before #821) or a
 * random slot (rolled before #821; the roller never picks one now).
 */
function shownDef<T extends { parentId?: unknown; quality?: string | null }>(
	def: T | undefined,
	usedSlot: boolean
): T | undefined {
	return def && usedSlot && isCollectableTier(def) ? undefined : def;
}

/** Slot rows without an item held only as a wrapped present (#1351). */
async function withoutPresents<T extends { itemId?: ObjectId | null }>(
	userId: ObjectId,
	rows: T[]
): Promise<T[]> {
	const presents = await wrappedOnlyDefs(
		userId,
		rows.flatMap((r) => (r.itemId ? [r.itemId] : []))
	);
	return rows.filter((r) => !(r.itemId && presents.has(String(r.itemId))));
}

/**
 * A slot as its paint shows it (#1357): of a name tag or title the paint's
 * colour in `function`, a gradient paint's spec in `gradient`. A trail or
 * backbling (#309) keeps its `function` and has the whole spec in `paint`.
 */
function painted(
	view: LoadoutSlotView,
	paint: ItemPaint | null | undefined
): LoadoutSlotView {
	const colour = paint ? paintColour(paint) : "";
	if (paint && colour && isTintedItemType(view.type)) {
		return { ...view, paint: paint.spec };
	}
	if (!(paint && colour && isColouredTextType(view.type))) {
		return view;
	}
	const gradient = paintGradient(paint);
	return {
		...view,
		function: colour,
		...(gradient ? { gradient: formatTitleGradient(gradient) } : {}),
	};
}

/**
 * A slot in still colours (#1678): the paint's or the item's one colour, and
 * no gradient, neither of the paint nor of the item's own `function`.
 */
function stilled(view: LoadoutSlotView): LoadoutSlotView {
	const { gradient: _moving, ...still } = view;
	return parseTitleGradient(view.function)
		? { ...still, function: titleItemColour(view) }
		: still;
}

/**
 * What one copy adds to its item: its paint (#1357), Unusual effect (#1449)
 * and styles (#1678).
 */
interface CopyMarks {
	paint?: ItemPaint | null;
	styles?: readonly string[] | null;
	unusual?: number | null;
}

/** A slot as the worn copy shows it: painted, styled and with its effect. */
function marked(
	view: LoadoutSlotView,
	marks: CopyMarks | undefined
): LoadoutSlotView {
	const paint = painted(view, marks?.paint);
	const shown =
		hasStyle(marks, "still") && isColouredTextType(view.type)
			? stilled(paint)
			: paint;
	const effect = canBeUnusual(view.type) ? unusualView(marks?.unusual) : null;
	const unusual =
		effect && !hasStyle(marks, "quiet") ? unusualGameSpec(effect.id) : null;
	return {
		...shown,
		...(unusual ? { unusual } : {}),
		// The menu names the copy in a quiet style too (#1724).
		...(effect ? { unusualName: effect.name } : {}),
	};
}

const marksOfRow = ({ paint, styles, unusual }: CopyMarks): CopyMarks => ({
	paint,
	styles,
	unusual,
});

type HeldCopy = WornCandidate & { _id: ObjectId; itemId: ObjectId };

/**
 * The copies a worn paintable item or building title may show, by item id: the
 * `picked` ones and those that look different, of all they hold unwrapped.
 * Which one it is, is the site's choice (../../inventory/worn-copy.ts), so the
 * look is that of the title over the head, a resized one (#1676) too.
 */
async function copiesByDef(
	userId: ObjectId,
	defs: { _id: ObjectId; type?: string | null }[],
	picked: ObjectId[]
): Promise<Map<string, HeldCopy[]>> {
	const ids = defs
		.filter((d) => isPaintableItemType(d.type) || canBeUnusual(d.type))
		.map((d) => d._id);
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await wornCandidates<HeldCopy>(
		{ itemId: { $in: ids }, userId, ...NOT_WRAPPED },
		picked,
		{ itemId: 1, paint: 1, styles: 1, titleSize: 1, unusual: 1 }
	);
	return Map.groupBy(rows, (row) => String(row.itemId));
}

/**
 * A slot with one item in it, in the look of the copy that is worn. A mini hat
 * is one exact copy (#1998): without it there is no hat, so null.
 */
function wornView(
	row: { inventoryId?: unknown; slot: number },
	def: ItemDefLike,
	copies: HeldCopy[] = []
): LoadoutSlotView | null {
	const worn = wornInSlot(row.slot, copies, row.inventoryId);
	if (!worn && isMiniHatSlot(row.slot)) {
		return null;
	}
	return marked(
		{ ...itemFields(def), random: false },
		worn && marksOfRow(worn)
	);
}

/** A pick of the layer `preset`; without an item it is a "Random Item". */
interface PickRow {
	inventoryId?: ObjectId | null;
	itemId?: ObjectId | null;
	preset: number;
	slot: number;
}

type RolledCopy = CopyMarks & { favourite?: boolean | null; itemId: ObjectId };

/** All that is stored of the layers a player wears. */
interface Stored {
	copiesOf: Map<string, HeldCopy[]>;
	defs: Map<string, ItemDefLike & { parentId?: unknown }>;
	/** Copy id → the copy a roll picked, while it is still theirs. */
	rolledCopies: Map<string, RolledCopy>;
	/** Slot of a roll ("<layer>:<key>") → copy id. */
	rolls: Map<string, string>;
	rows: PickRow[];
}

type SlotMap = Map<string, LoadoutSlotView>;

async function readStored(userId: ObjectId, layers: number[]): Promise<Stored> {
	const [slotRows, rolls] = await Promise.all([
		LoadoutSlotModel.find(
			{ preset: { $in: layers }, userId },
			{ inventoryId: 1, itemId: 1, preset: 1, slot: 1 }
		).lean<PickRow[]>(),
		GameLoadoutRollModel.find(
			{ ...rollsOf(layers), userId },
			{ inventoryId: 1, slot: 1 }
		).lean(),
	]);
	const rows = await withoutPresents(userId, slotRows);
	const rollRows = await InventoryItemModel.find(
		{
			_id: { $in: rolls.map((r) => r.inventoryId).filter(Boolean) },
			userId,
			...NOT_WRAPPED,
		},
		{ favourite: 1, itemId: 1, paint: 1, styles: 1, unusual: 1 }
	).lean<(RolledCopy & { _id: ObjectId })[]>();
	const itemIds = [
		...rows.map((r) => r.itemId).filter(Boolean),
		...rollRows.map((r) => r.itemId),
	];
	// Text items carry the function the game shows (the owner's own text of
	// a blank item, checked again), never the raw stored one.
	const defs = await withEffectFunctions(
		userId,
		await StoreItemModel.find(
			{ _id: { $in: itemIds } },
			{ function: 1, legacyId: 1, name: 1, parentId: 1, quality: 1, type: 1 }
		).lean()
	);
	const copiesOf = await copiesByDef(
		userId,
		defs,
		rows.flatMap((r) => (r.inventoryId ? [r.inventoryId] : []))
	);
	return {
		copiesOf,
		defs: new Map(defs.map((d) => [String(d._id), d])),
		rolledCopies: new Map(rollRows.map((r) => [String(r._id), r])),
		rolls: new Map(rolls.map((r) => [r.slot, String(r.inventoryId)])),
		rows,
	};
}

/**
 * What a slot rolled; null without a usable roll. A "Random Item" shows
 * favourites only, a shuffle from everything (`owned`) any copy they have.
 */
function rolledView(
	stored: Stored,
	layer: number,
	key: string,
	owned = false
): LoadoutSlotView | null {
	const copy = stored.rolledCopies.get(
		stored.rolls.get(rollSlotId(layer, key)) ?? ""
	);
	if (!(copy && (owned || copy.favourite))) {
		return null;
	}
	const def = shownDef(stored.defs.get(String(copy.itemId)), true);
	return def
		? marked({ ...itemFields(def), random: true }, marksOfRow(copy))
		: null;
}

/** What a preset that shuffles by itself shows in place of its picks (#2024). */
function shuffledViews(
	stored: Stored,
	preset: number,
	auto: AutoShuffle | null
): SlotMap {
	const random = new Set(
		stored.rows
			.filter((row) => row.preset === preset && !row.itemId)
			.map((row) => slotKeyOfId(row.slot))
	);
	const views: SlotMap = new Map();
	for (const key of auto?.keys ?? []) {
		const owned = auto?.from === "owned" && !random.has(key);
		const view = rolledView(stored, preset, key, owned);
		if (view) {
			views.set(key, view);
		}
	}
	return views;
}

function pickedView(
	stored: Stored,
	row: PickRow,
	key: string
): LoadoutSlotView | null {
	if (!row.itemId) {
		return (
			rolledView(stored, row.preset, key) ?? {
				...EMPTY_ITEM_FIELDS,
				random: true,
			}
		);
	}
	const def = shownDef(
		stored.defs.get(String(row.itemId)),
		LOADOUT_SLOTS[key]?.category === "Consumable"
	);
	return def
		? wornView(row, def, stored.copiesOf.get(String(row.itemId)))
		: null;
}

/** The slots of one layer as the player picked them. */
async function layerViews(
	userId: ObjectId,
	stored: Stored,
	layer: number,
	plusUntil: Date | null | undefined
): Promise<SlotMap> {
	const rows = stored.rows.filter((row) => row.preset === layer);
	const views: SlotMap = new Map();
	for (const row of rows) {
		const key = slotKeyOfId(row.slot);
		const view = key ? pickedView(stored, row, key) : null;
		if (key && view) {
			views.set(key, view);
		}
	}
	await addWornPet(userId, rows, views, plusUntil);
	return views;
}

/**
 * A class with a pick of its own never shows one thing twice: when everyone's
 * other name tag slot has the same tag, or another hat slot the same copy, that
 * slot is empty for the class.
 */
function withoutDoubles(
	stored: Stored,
	shared: { preset: number; views: SlotMap },
	layer: number,
	views: SlotMap
): SlotMap {
	const result: SlotMap = new Map(views);
	const empty = (key: string | null) => {
		if (key && shared.views.has(key) && !views.has(key)) {
			result.set(key, { ...EMPTY_ITEM_FIELDS, random: false });
		}
	};
	for (const [key, view] of views) {
		const other = otherNameTagSlot(slotSpec(key)?.id ?? 0);
		const otherKey = other === null ? null : slotKeyOfId(other);
		if (
			view.itemRef &&
			shared.views.get(otherKey ?? "")?.itemRef === view.itemRef
		) {
			empty(otherKey);
		}
	}
	const hats = stored.rows.filter((row) => isMiniHatSlot(row.slot));
	const own = new Set(
		hats
			.filter((row) => row.preset === layer)
			.map((row) => String(row.inventoryId))
	);
	for (const row of hats) {
		if (row.preset === shared.preset && own.has(String(row.inventoryId))) {
			empty(slotKeyOfId(row.slot));
		}
	}
	return result;
}

/** The slots in the order of the contract. */
function inOrder(views: SlotMap): Record<string, LoadoutSlotView> {
	const slots: Record<string, LoadoutSlotView> = {};
	for (const key of LOADOUT_SLOT_KEYS) {
		const view = views.get(key);
		if (view) {
			slots[key] = view;
		}
	}
	return slots;
}

export async function loadLoadoutSection(
	ctx: Pick<SectionLoadCtx, "profile" | "userId"> &
		Partial<Pick<SectionLoadCtx, "server">>
): Promise<LoadoutSection> {
	if (!(ctx.userId && ctx.profile)) {
		return { preset: 0, slots: {} };
	}
	const userId = oid(ctx.userId);
	const { plusUntil } = ctx.profile;
	const preset = activePreset(ctx.profile, ctx.server);
	const list = await readPresets(userId);
	const entry = entryOf(list, preset);
	const layers = entry ? shownLayers(entry) : [preset];
	const stored = await readStored(userId, layers);
	const shuffled = shuffledViews(stored, preset, autoShuffleOf(entry));
	const views: SlotMap = new Map([
		...(await layerViews(userId, stored, preset, plusUntil)),
		...shuffled,
	]);
	const classes: Record<string, Record<string, LoadoutSlotView>> = {};
	for (const layer of layers.filter((one) => one !== preset)) {
		// biome-ignore lint/performance/noAwaitInLoops: nine classes at most, and only a pet reads
		const own = await layerViews(userId, stored, layer, plusUntil);
		// A shuffle goes before every pick, also that of a class.
		for (const key of shuffled.keys()) {
			own.delete(key);
		}
		const slots = inOrder(
			withoutDoubles(stored, { preset, views }, layer, own)
		);
		if (Object.keys(slots).length > 0) {
			classes[String(classOfLayer(layer))] = slots;
		}
	}
	const linked = linkedPreset(ctx.profile, ctx.server) !== null;
	const moments = momentsOf(list, preset, linked);
	return {
		preset,
		slots: inOrder(views),
		...(Object.keys(classes).length > 0 ? { classes } : {}),
		...(moments ? { moments } : {}),
		...(entry?.name ? { name: entry.name } : {}),
	};
}
