// Every way to get every item (#1622), from the parts of the site that give
// items out: the definitions themselves (./item-ways), what staff and old
// events hand out (./given-ways), the reward tables (./reward-ways), the Supply
// Store, advent calendars, Workshop and market (./stock-ways), then what comes
// out of another item (./container-ways), and for items none of them names the
// items' own history (./history-ways).
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";

import { containerWays, loadContainers } from "./container-ways";
import { givenWays } from "./given-ways";
import { type HistoryReader, historyWays } from "./history-ways";
import { itemWays } from "./item-ways";
import { campaignWays, contractWays, passWays } from "./reward-ways";
import {
	adventWays,
	marketWays,
	supplySold,
	supplyWays,
	workshopWays,
} from "./stock-ways";
import type { CatalogDoc } from "./view";
import {
	joinTables,
	newWayTable,
	statusOf,
	tidyWays,
	type WayTable,
} from "./ways";
import { loadWeaponPages, type WeaponPageOf } from "./weapon-pages";

/** The ways of each item, tidied, by its id. */
export interface ItemSources {
	/** Items a reward that has not opened yet will give. */
	planned: ReadonlySet<string>;
	ways: ReadonlyMap<string, CatalogWay[]>;
}

function definitionWays(
	docs: readonly CatalogDoc[],
	now: Date,
	weaponPage: WeaponPageOf
): WayTable {
	const table = newWayTable();
	for (const doc of docs) {
		const id = String(doc._id);
		const { planned, ways } = itemWays(doc, now, weaponPage(doc.weaponKey));
		if (planned) {
			table.planned.add(id);
		}
		if (ways.length > 0) {
			table.ways.set(id, ways);
		}
	}
	return table;
}

/** `docs` with only the copies the shops sold in `sold`. */
const withShopSales = (
	docs: readonly CatalogDoc[],
	fromSupply: ReadonlyMap<string, number>
): CatalogDoc[] =>
	docs.map((doc) => {
		const supply = fromSupply.get(String(doc._id)) ?? 0;
		return supply > 0
			? { ...doc, sold: Math.max(0, (doc.sold ?? 0) - supply) }
			: doc;
	});

/** The items of `table` players can get now. */
const openItems = (table: WayTable): Set<string> =>
	new Set(
		[...table.ways]
			.filter(([, ways]) => statusOf(ways) === "now")
			.map(([id]) => id)
	);

/**
 * The ways of `docs`. For a few items only, pass `readHistory`: the shared
 * read is the one of every definition.
 */
export async function loadItemSources(
	docs: readonly CatalogDoc[],
	now: Date,
	history?: HistoryReader
): Promise<ItemSources> {
	const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
	const [containers, fromSupply, weaponPage, ...tables] = await Promise.all([
		loadContainers(docs),
		supplySold(),
		loadWeaponPages(),
		passWays(now),
		campaignWays(now),
		contractWays(now),
		supplyWays(byId, now),
		adventWays(now),
		workshopWays(),
		marketWays(docs.map((doc) => doc._id)),
	]);
	const shopDocs = withShopSales(docs, fromSupply);
	const direct = joinTables([
		definitionWays(shopDocs, now, weaponPage),
		givenWays(shopDocs, now),
		...tables,
	]);
	const named = joinTables([
		direct,
		containerWays(docs, containers, openItems(direct)),
	]);
	const unnamed = docs.filter(
		(doc) => statusOf(named.ways.get(String(doc._id)) ?? []) === "unknown"
	);
	const all = joinTables([
		named,
		await historyWays(
			unnamed.map((doc) => doc._id),
			byId,
			now,
			history
		),
	]);
	return {
		planned: all.planned,
		ways: new Map([...all.ways].map(([id, ways]) => [id, tidyWays(ways)])),
	};
}
