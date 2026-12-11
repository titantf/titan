// TEST ONLY: the trading board on dependencies a suite controls: the fixture
// catalog, backpacks the suite fills per Steam id (in place of Steam) and a
// clock it can move (bump cooldowns).

import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import type { OwnedItem } from "@hype/contracts/tf2-trading/items";
import { specDisplayName } from "@hype/contracts/tf2-trading/naming";
import { toAccountId } from "@hype/db/lib/steamid";

import type { TradingDeps } from "../deps";
import { DEFINDEX, EFFECT, fixtureCatalog } from "./fixture-catalog";

const catalog = fixtureCatalog();

export interface TestBoard {
	/** Moves the board's clock forward. */
	advance: (ms: number) => void;
	deps: TradingDeps;
	/** How many times a backpack was read. */
	reads: () => number;
	setBackpack: (steamId: string, items: readonly OwnedItem[]) => void;
}

export function createTestBoard(): TestBoard {
	const backpacks = new Map<string, readonly OwnedItem[]>();
	let offset = 0;
	let reads = 0;
	return {
		advance: (ms) => {
			offset += ms;
		},
		deps: {
			backpack: (steamId) => {
				reads += 1;
				return Promise.resolve(backpacks.get(steamId) ?? []);
			},
			catalog: () => Promise.resolve(catalog),
			inventory: (steamId) => {
				reads += 1;
				const items = backpacks.get(steamId) ?? [];
				return Promise.resolve({
					fetchedAt: new Date(Date.now() + offset).toISOString(),
					items: [...items],
					stale: false,
					steamId,
					totalAssets: items.length,
				});
			},
			now: () => new Date(Date.now() + offset),
		},
		reads: () => reads,
		setBackpack: (steamId, items) => {
			backpacks.set(steamId, items);
		},
	};
}

/** A concrete backpack item, named the way the board names its spec. */
export function ownedItem(
	assetId: string,
	spec: ItemSpec,
	{ tradable = true }: { tradable?: boolean } = {}
): OwnedItem {
	const item = catalog.item(spec.defindex);
	if (!item) {
		throw new Error(
			`ownedItem: defindex ${spec.defindex} is not in the fixture`
		);
	}
	const concrete: ItemSpec = {
		australium: false,
		craftable: true,
		elevatedStrange: false,
		festivized: false,
		killstreak: 0,
		quality: "unique",
		...spec,
	};
	return {
		assetId,
		classes: [...item.classes],
		iconUrl: item.iconUrl,
		name: specDisplayName(
			concrete,
			item.name,
			concrete.effect === undefined
				? undefined
				: catalog.effectName(concrete.effect)
		),
		spec: concrete,
		tradable,
	};
}

export const TEAM_SPIRIT = 0xb8_38_3b;

/** An unusual Team Captain: Burning Flames unless told otherwise. */
export const unusualCaptain = (
	assetId: string,
	effect: number = EFFECT.burningFlames,
	paint?: number
): OwnedItem =>
	ownedItem(assetId, {
		defindex: DEFINDEX.teamCaptain,
		effect,
		quality: "unusual",
		...(paint === undefined ? {} : { paint }),
	});

export const australiumRocketLauncher = (assetId: string): OwnedItem =>
	ownedItem(assetId, {
		australium: true,
		defindex: DEFINDEX.rocketLauncher,
		killstreak: 3,
		quality: "strange",
	});

export const scattergun = (
	assetId: string,
	options: { tradable?: boolean } = {}
): OwnedItem => ownedItem(assetId, { defindex: DEFINDEX.scattergun }, options);

export const key = (assetId: string): OwnedItem =>
	ownedItem(assetId, { defindex: DEFINDEX.key });

/** The trade offer link of a Steam account (the token is any 8 characters). */
export const offerLink = (steamId: string, token = "AbCd1234"): string =>
	`https://steamcommunity.com/tradeoffer/new/?partner=${toAccountId(steamId)}&token=${token}`;
