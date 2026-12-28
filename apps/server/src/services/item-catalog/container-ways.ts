// Items that come out of another item (#1622): the plain and seasonal chests,
// the Stack of Chests, the Basket of Eggs and the Mystery bundle. Every pool
// is the one the opening itself draws from (chestDropFilter + dropCandidates,
// as the chest's own contents list), so the chances here are the real ones.
// A container gives its items only while players can get the container.
import {
	catalogHref,
	SEASONAL_CHEST_SEASONS,
} from "@hype/contracts/item-catalog";
import { type mongoose, StoreItemModel } from "@hype/db";
import { BASKET_OF_EGGS_IDS, STACK_OF_CHESTS_TABLE } from "@hype/game-contract";

import { cleanItemName } from "../commerce/items";
import {
	inLegacySet,
	MYSTERY_BUNDLE,
	nextRarity,
	SEASONAL_CHESTS,
} from "../inventory/catalog";
import {
	chestEggDay,
	chestEggs,
	eggChances,
	sumChances,
} from "../inventory/chest-eggs";
import { CHEST_UPGRADE_CHANCE_PCT } from "../inventory/chest-reel";
import { chestDropFilter } from "../inventory/chests";
import { dropCandidates } from "../inventory/items";
import { poolShare } from "../inventory/random-weapons/chest";
import { getRandomWeaponSettings } from "../inventory/random-weapons/settings";
import { TIME_CAPSULE_FUNCTION } from "../inventory/time-capsule";
import type { CatalogDoc } from "./view";
import { addWay, makeWay, newWayTable, timesText, type WayTable } from "./ways";

/** What one container holds. */
export interface Container {
	/** Item id → its chance in percent (null: always) and how many. */
	contents: Map<string, { chance: number | null; detail: string }>;
	doc: CatalogDoc;
	/** Items it held until staff retired them. */
	former: string[];
}

const PLAIN_CHEST = "Chest";
/** A Stack of Chests rolls 0 to 100. */
const STACK_ROLLS = 101;

/** Item ids of a pool, read once however many chests draw from it. */
type Pools = (
	key: string,
	filter: Record<string, unknown>
) => Promise<string[]>;

function poolReader(): Pools {
	const reads = new Map<string, Promise<string[]>>();
	return (key, filter) => {
		const known = reads.get(key);
		if (known) {
			return known;
		}
		const read = StoreItemModel.find(dropCandidates(filter), { _id: 1 })
			.lean<{ _id: mongoose.Types.ObjectId }[]>()
			.then((rows) => rows.map((row) => String(row._id)));
		reads.set(key, read);
		return read;
	};
}

/** Add `share` percent, spread evenly over a pool. */
function spread(
	contents: Container["contents"],
	pool: readonly string[],
	share: number
) {
	for (const id of pool) {
		contents.set(id, {
			chance: (contents.get(id)?.chance ?? 0) + share / pool.length,
			detail: "",
		});
	}
}

/** `share`: what the weapons with random stats (#1838) and the eggs leave its pools. */
async function plainChest(
	doc: CatalogDoc,
	pools: Pools,
	share: number
): Promise<Container> {
	const quality = doc.quality ?? "Common";
	const own = chestDropFilter(doc, false);
	const next = chestDropFilter(doc, true);
	const [base, upgrade] = await Promise.all([
		own ? pools(`${doc.function}:${quality}`, own) : [],
		next ? pools(`${doc.function}:${nextRarity(quality)}`, next) : [],
	]);
	const contents: Container["contents"] = new Map();
	spread(contents, base, share * (100 - CHEST_UPGRADE_CHANCE_PCT));
	spread(contents, upgrade, share * CHEST_UPGRADE_CHANCE_PCT);
	return { contents, doc, former: [] };
}

/** A plain chest with the Pet Eggs it can give when it is made today (#3609). */
async function rarityChest(
	doc: CatalogDoc,
	docs: readonly CatalogDoc[],
	pools: Pools,
	share: number
): Promise<Container> {
	const eggs = eggChances(chestEggs(doc, new Date()), docs);
	const chest = await plainChest(doc, pools, share - sumChances(eggs) / 100);
	for (const { chancePct, item } of eggs) {
		chest.contents.set(String(item._id), {
			chance: chancePct,
			detail: `Only from chests made since ${chestEggDay()}`,
		});
	}
	return chest;
}

/** A Time Capsule (#935) rolls twice: the chance that an item is in it at all. */
async function timeCapsule(doc: CatalogDoc, pools: Pools): Promise<Container> {
	const capsule = await plainChest(doc, pools, 1);
	for (const [id, { chance, detail }] of capsule.contents) {
		const miss = 1 - (chance ?? 0) / 100;
		capsule.contents.set(id, { chance: 100 * (1 - miss * miss), detail });
	}
	return capsule;
}

async function seasonalChest(
	doc: CatalogDoc,
	docs: readonly CatalogDoc[],
	pools: Pools
): Promise<Container> {
	const fn = doc.function ?? "";
	const set = SEASONAL_CHESTS[fn];
	const filter = chestDropFilter(doc, false);
	const contents: Container["contents"] = new Map();
	if (!(set && filter)) {
		return { contents, doc, former: [] };
	}
	spread(contents, await pools(fn, filter), 100);
	return {
		contents,
		doc,
		former: docs
			.filter((item) => item.retiredAt && inLegacySet(item.legacyId, set))
			.map((item) => String(item._id)),
	};
}

/** A container whose items the code names by legacy id. */
function fixedContainer(
	doc: CatalogDoc,
	byLegacyId: ReadonlyMap<number, string>,
	rows: readonly { chance: number | null; count?: number; legacyId: number }[]
): Container {
	const contents: Container["contents"] = new Map();
	for (const { chance, count, legacyId } of rows) {
		const id = byLegacyId.get(legacyId);
		if (id) {
			contents.set(id, { chance, detail: timesText(count) });
		}
	}
	return { contents, doc, former: [] };
}

/** The Stack of Chests' table as chances: each row wins from `min` up. */
export function stackChances(
	table: readonly { legacyId: number; min: number }[]
): { chance: number; legacyId: number }[] {
	let above = STACK_ROLLS;
	return [...table]
		.sort((a, b) => b.min - a.min)
		.map(({ legacyId, min }) => {
			const chance = ((above - min) / STACK_ROLLS) * 100;
			above = min;
			return { chance, legacyId };
		});
}

/** Every container among the definitions, with what it holds today. */
export async function loadContainers(
	docs: readonly CatalogDoc[]
): Promise<Container[]> {
	const pools = poolReader();
	const weapons = await getRandomWeaponSettings();
	const byLegacyId = new Map(
		docs.flatMap((doc) =>
			typeof doc.legacyId === "number"
				? [[doc.legacyId, String(doc._id)] as const]
				: []
		)
	);
	const found = docs.map((doc) => {
		const fn = doc.function ?? "";
		// A rarer variant of a container is a collectible: it is never opened.
		if (doc.parentId) {
			return null;
		}
		if (fn === PLAIN_CHEST) {
			return rarityChest(doc, docs, pools, poolShare(doc, weapons));
		}
		if (fn === TIME_CAPSULE_FUNCTION) {
			return timeCapsule(doc, pools);
		}
		if (Object.hasOwn(SEASONAL_CHESTS, fn)) {
			return seasonalChest(doc, docs, pools);
		}
		if (fn === "Item_StackOfChests") {
			return fixedContainer(
				doc,
				byLegacyId,
				stackChances(STACK_OF_CHESTS_TABLE)
			);
		}
		if (fn === "Item_BasketOfEggs") {
			const chance = 100 / BASKET_OF_EGGS_IDS.length;
			return fixedContainer(
				doc,
				byLegacyId,
				BASKET_OF_EGGS_IDS.map((legacyId) => ({ chance, legacyId }))
			);
		}
		if (fn === "Item_Mystery") {
			return fixedContainer(
				doc,
				byLegacyId,
				MYSTERY_BUNDLE.map(([legacyId, count]) => ({
					chance: null,
					count,
					legacyId,
				}))
			);
		}
		return null;
	});
	const containers = await Promise.all(found);
	return containers.filter((container) => container !== null);
}

/**
 * The containers players can get: those in `open` (some other way gives
 * them) and those another container they can get holds.
 */
function openContainers(
	containers: readonly Container[],
	open: ReadonlySet<string>
): Set<string> {
	const reached = new Set(
		containers.map(({ doc }) => String(doc._id)).filter((id) => open.has(id))
	);
	let before = -1;
	while (reached.size > before) {
		before = reached.size;
		for (const outer of containers) {
			if (!reached.has(String(outer.doc._id))) {
				continue;
			}
			for (const inner of containers) {
				const id = String(inner.doc._id);
				if (outer.contents.has(id)) {
					reached.add(id);
				}
			}
		}
	}
	return reached;
}

const LEADING_THE = /^the /i;

/** "Was in the Halloween 2017 chest", without "the The". */
const wasIn = (name: string): string =>
	`Was in the ${name.replace(LEADING_THE, "")}`;

/**
 * The ways `containers` give. `open`: ids of items some other way gives now.
 */
export function containerWays(
	docs: readonly CatalogDoc[],
	containers: readonly Container[],
	open: ReadonlySet<string>
): WayTable {
	const table = newWayTable();
	const reached = openContainers(containers, open);
	for (const { contents, doc, former } of containers) {
		const id = String(doc._id);
		const name = cleanItemName(doc.name);
		const href = catalogHref({
			id,
			legacyId: typeof doc.legacyId === "number" ? doc.legacyId : null,
			name,
		});
		const past = makeWay("chest", wasIn(name), { href, state: "past" });
		for (const [itemId, { chance, detail }] of contents) {
			addWay(
				table,
				itemId,
				reached.has(id)
					? makeWay("chest", name, { chance, detail, href })
					: { ...past, chance, detail }
			);
		}
		for (const itemId of former) {
			addWay(table, itemId, past);
		}
	}
	addLostChests(table, docs);
	return table;
}

/** Items of a seasonal chest whose own definition is gone. */
function addLostChests(table: WayTable, docs: readonly CatalogDoc[]) {
	const present = new Set(docs.map((doc) => doc.function ?? ""));
	for (const [fn, set] of Object.entries(SEASONAL_CHESTS)) {
		const season = SEASONAL_CHEST_SEASONS[fn];
		if (present.has(fn) || !season) {
			continue;
		}
		for (const doc of docs) {
			if (inLegacySet(doc.legacyId, set)) {
				addWay(
					table,
					doc._id,
					makeWay("chest", wasIn(`${season} chest`), { state: "past" })
				);
			}
		}
	}
}
