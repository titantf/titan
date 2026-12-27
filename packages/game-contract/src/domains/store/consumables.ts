// Store domain: purchase quantities and bulk discounts, consumable slots and
// functions, the stack-of-chests and fragment roll tables, and the use and
// undelivered windows. Re-exported by domains/store.ts.

/** Purchase quantities offered by the in-game shop panel (legacy inspect.sp). */
export const PURCHASE_QUANTITIES = [1, 5, 10] as const;
export type PurchaseQuantity = (typeof PURCHASE_QUANTITIES)[number];

/**
 * Bulk discount per quantity (legacy inspect.sp: ×5 → −5 %, ×10 → −15 %),
 * applied on top of the item's sale price. The total rounds a half cent up.
 */
export const BULK_DISCOUNTS: Readonly<Record<PurchaseQuantity, number>> = {
	1: 0,
	5: 0.05,
	10: 0.15,
};

/**
 * Total price of `quantity` units at `unitCents` (sale already applied), in
 * whole numbers like the shop panel in the game (titan-store, #2216).
 */
export const bulkTotalCents = (
	unitCents: number,
	quantity: PurchaseQuantity
): number => {
	const keep = 100 - Math.round(BULK_DISCOUNTS[quantity] * 100);
	return Math.floor((unitCents * quantity * keep + 50) / 100);
};

/**
 * Highest price of one store item, in cents ($1,000,000). The staff item
 * editor and the Workshop stop at the same price (store-limits.test.ts).
 */
export const STORE_PRICE_MAX_CENTS = 100_000_000;

/** The dearest order one player can place: the highest price, any quantity. */
export const DEAREST_ORDER_CENTS = Math.max(
	...PURCHASE_QUANTITIES.map((q) => bulkTotalCents(STORE_PRICE_MAX_CENTS, q))
);

/** Consumable slot number (1–8, `sm_c <n>`) → legacy `loadoutid` (`store_loadout`). */
export const CONSUMABLE_SLOT_IDS = [1, 17, 25, 26, 27, 28, 29, 30] as const;

/** Consumables whose whole effect is server-side (never refunded as undelivered). */
export const SERVER_SIDE_CONSUMABLES = [
	"Item_StackOfChests",
	"Item_BasketOfEggs",
	"Item_QuestAlter",
	"Item_GoldenKey",
	"Item_PartyPack",
	"Item_ContractBooster",
	"Item_MvMTourTicket",
	"Item_Giftapult",
] as const;

/**
 * Giftapult (#276): fires one gift at a random other player on the server
 * (an open session with a titan.tf account: never the user, never a bot).
 * The gift is one chest rolled on STACK_OF_CHESTS_TABLE, granted by the API
 * as the user's gift. Refused and not spent when nobody else can receive it.
 */
export const GIFTAPULT_FUNCTION = "Item_Giftapult";

/**
 * MvM Tour Ticket (#295) bonus, the one place it is defined: the reward
 * kernel's `chest` kind (the chest quests and contracts grant), given when the
 * plugin spends the armed ticket on `mvm_mission_complete`.
 */
export const TOUR_TICKET_BONUS = { kind: "chest", tier: "Rare" } as const;

/**
 * Consumable item functions the in-game dispatcher knows (legacy
 * `titan/item/type/consumable.sp`). Anything else is `rejected NOT_CONSUMABLE`
 * so a unit is never removed for an effect the plugin cannot deliver.
 */
export const CONSUMABLE_FUNCTIONS = [
	"Item_AbyssBreak",
	"Item_Anomaly",
	"Item_Armageddon",
	"Item_BasketOfEggs",
	"Item_BeastSoul",
	"Item_BeHorsemann",
	"Item_BeLegend1",
	"Item_BeLegend2",
	"Item_BeLegend3",
	"Item_BeLegend4",
	"Item_BeLegend5",
	"Item_BeLegend6",
	"Item_BeLegend7",
	"Item_BeMerasmus",
	"Item_BeSaxtonHale",
	"Item_BountyBalloon",
	"Item_ChangeClass",
	"Item_ChaosRTD",
	"Item_ChatMegaphone",
	"Item_CongaLine",
	"Item_ContractBooster",
	"Item_Deflator",
	"Item_DrTrager",
	"Item_DudNuke",
	"Item_DuckRain",
	"Item_StruckByLightning",
	"Item_TeamCriticals",
	"Item_LuckyRTD",
	"Item_CashMagnet",
	"Item_SpinTheWheel",
	"Item_RoyalDelivery",
	"Item_LootRadar",
	"Item_MoonBoots",
	"Item_EmoteEnlarger",
	"Item_Showdown",
	"Item_RoyaleEmote",
	"Item_RoyaleEmoteMythic",
	"Item_BotSpawner",
	"Item_BuddyBond",
	"Item_SaxtonHaleEgg",
	"Item_EncoreTicket",
	"Item_EntryTicket",
	"Item_EscapeTicket",
	"Item_EternalMidnight",
	"Item_FireworksFinale",
	"Item_KillFeedGlow",
	"Item_HauntTicket",
	"Item_MiniMonoculus",
	"Item_CrumpkinPatch",
	"Item_FireworksShow",
	"Item_GiantYourself",
	"Item_RoyalTitan",
	"Item_MegaHulk",
	"Item_Giftapult",
	"Item_GlowingDust",
	"Item_GoldenKey",
	"Item_GrandFinale",
	"Item_GraveSurprise",
	"Item_HorsemannEgg",
	"Item_HotPotato",
	"Item_SimonSays",
	"Item_InflatableHands",
	"Item_InflatableHead",
	"Item_InflatableTorso",
	"Item_JuggernautDisc",
	"Item_KickYourself",
	"Item_LegendEgg1",
	"Item_LegendEgg2",
	"Item_LegendEgg3",
	"Item_LegendEgg4",
	"Item_LegendEgg5",
	"Item_LegendEgg6",
	"Item_LegendEgg7",
	"Item_MagicCircle",
	"Item_MapBallot",
	"Item_MedalShower",
	"Item_MerasmusEgg",
	"Item_MonoculusEgg",
	"Item_MvMCashPack",
	"Item_MvMCashPackHuge",
	"Item_MvMCashPackJackpot",
	"Item_MvMCashPackLarge",
	"Item_MvMTourTicket",
	"Item_NecroSmashAll",
	"Item_Nuke",
	"Item_PandorasCamp",
	"Item_PartyPack",
	"Item_PartyPopper",
	"Item_Shield",
	"Item_Launchpad",
	"Item_CallOfSentry",
	"Item_RiseFromTheDead",
	"Item_SpellCaller",
	"Item_ChainLightning",
	"Item_MeteorShower",
	"Item_AirDive",
	"Item_Mirror",
	"Item_BlackHole",
	"Item_TimeController",
	"Item_Pinata",
	"Item_PocketRTD",
	"Item_QuestAlter",
	"Item_QueueCutter",
	"Item_RandomTeleport",
	"Item_Reanimate",
	"Item_SameRTD",
	"Item_Saxxy",
	"Item_SkeletonHordeEgg",
	"Item_Slender_SpecialRound",
	"Item_SpaceWarp",
	"Item_SpellBruisedPurpleFootprints",
	"Item_SpellChromaticCorruption",
	"Item_SpellCorpseGrayFootprints",
	"Item_SpellDemomansCadaverousCroak",
	"Item_SpellDieJob",
	"Item_SpellEngineersGravellyGrowl",
	"Item_SpellExorcism",
	"Item_SpellGangreenFootprints",
	"Item_SpellGourdGrenades",
	"Item_SpellHeadlessHorseshoes",
	"Item_SpellHeavysBottomlessBass",
	"Item_SpellMedicsBloodCurdlingBellow",
	"Item_SpellPutrescentPigmentation",
	"Item_SpellPyrosMuffledMoan",
	"Item_SpellRottenOrangeFootprints",
	"Item_SpellScoutsSpectralSnarl",
	"Item_SpellSentryQuadPumpkins",
	"Item_SpellSinisterStaining",
	"Item_SpellSnipersDeepDownunderDrawl",
	"Item_SpellSoldiersBoomingBark",
	"Item_SpellSpectralFlame",
	"Item_SpellSpectralSpectrum",
	"Item_SpellSpysCreepyCroon",
	"Item_SpellSquashRockets",
	"Item_SpellTeamSpiritFootprints",
	"Item_SpellViolentVioletFootprints",
	"Item_SSfSS",
	"Item_StackOfChests",
	"Item_TheDesigner",
	"Item_ThanosSnap",
	"Item_TriviaBlitz",
	"Item_WeatherMachine",
	"Item_ZombieHordeEgg",
] as const;
export type ConsumableFunction = (typeof CONSUMABLE_FUNCTIONS)[number];

/**
 * Stack of Chests (legacy stackofchests.sp): every player on the server gets
 * one chest; roll `randomInt(0, 101)` and take the first row whose `min` is
 * ≤ the roll. Legacy weights kept as-is (Legendary 45/101 … Common 1/101).
 */
export const STACK_OF_CHESTS_TABLE: readonly {
	legacyId: number;
	min: number;
	quality: string;
}[] = [
	{ legacyId: 870, min: 100, quality: "Common" },
	{ legacyId: 2515, min: 85, quality: "Uncommon" },
	{ legacyId: 2516, min: 70, quality: "Rare" },
	{ legacyId: 2517, min: 45, quality: "Epic" },
	{ legacyId: 2518, min: 0, quality: "Legendary" },
];

/** Basket of Eggs (legacy egg/basketofeggs.sp): every player gets one random egg. */
export const BASKET_OF_EGGS_IDS = [3686, 3687, 3688, 5073] as const;

/** Max recipients of a server-wide consumable grant (one per present player). */
export const MAX_CONSUMABLE_RECIPIENTS = 101;

/**
 * Supply fragments (legacy misc/fragment/supply{drop,chest}.sp): rolls per use
 * (`[min, max]` inclusive) of each pool.
 */
export const FRAGMENT_ROLLS = {
	Chest_SupplyChest_Fragment: {
		cards: [0, 1],
		consumables: [1, 2],
		exclusives: [0, 0],
	},
	Chest_SupplyDrop_Fragment: {
		cards: [0, 2],
		consumables: [1, 3],
		exclusives: [1, 2],
	},
} as const satisfies Record<
	string,
	Record<"cards" | "consumables" | "exclusives", readonly [number, number]>
>;
export type FragmentFunction = keyof typeof FRAGMENT_ROLLS;

/** Rolls out of which the fragment consumable odds are counted. */
export const FRAGMENT_CONSUMABLE_ROLL_SPACE = 1_000_000;

/**
 * Chance per fragment consumable roll, in rolls per million, rarest first.
 * The legacy table gave Exotic 0.09%, Corrupted 0.01%, Lost 1 in a million,
 * Mythic 0.3% and Legendary nothing, so 7 Legendary consumables never dropped.
 * Exotic is now 0.45% (1 in 222 rolls) and every tier above it scales with it.
 * Sacred has no consumables, so it has no share; a roll for a tier with no
 * items steps down a tier (`pickConsumableAtOrBelow`). The odds are shown to
 * players in docs economy/chests.mdx, pinned by fragment-odds.test.ts.
 */
export const FRAGMENT_CONSUMABLE_ODDS: readonly {
	perMillion: number;
	quality: string;
}[] = [
	{ perMillion: 50, quality: "Lost" },
	{ perMillion: 450, quality: "Corrupted" },
	{ perMillion: 4500, quality: "Exotic" },
	{ perMillion: 10_000, quality: "Mythic" },
	{ perMillion: 40_000, quality: "Legendary" },
	{ perMillion: 130_000, quality: "Epic" },
	{ perMillion: 200_000, quality: "Rare" },
	{ perMillion: 270_000, quality: "Uncommon" },
	{ perMillion: 345_000, quality: "Common" },
];

/**
 * Consumable rarity roll of a fragment: `randomInt(1, 1_000_001)` ≥ `min`,
 * derived from `FRAGMENT_CONSUMABLE_ODDS` so each row covers exactly its share.
 */
export const FRAGMENT_CONSUMABLE_RARITY: readonly {
	min: number;
	quality: string;
}[] = (() => {
	let top = FRAGMENT_CONSUMABLE_ROLL_SPACE;
	return FRAGMENT_CONSUMABLE_ODDS.map(({ perMillion, quality }, i) => {
		const last = i === FRAGMENT_CONSUMABLE_ODDS.length - 1;
		const min = last ? 0 : top - perMillion + 1;
		top -= perMillion;
		return { min, quality };
	});
})();

/** Trading-card rarity roll of a fragment: `randomInt(1, 101)` ≥ `min`. */
export const FRAGMENT_CARD_RARITY: readonly { min: number; quality: string }[] =
	[
		{ min: 100, quality: "Legendary" },
		{ min: 85, quality: "Epic" },
		{ min: 70, quality: "Rare" },
		{ min: 45, quality: "Uncommon" },
		{ min: 0, quality: "Common" },
	];

/** Legacy supply-drop exclusive pool (`item_id BETWEEN 3379 AND 3472`). */
export const FRAGMENT_EXCLUSIVE_RANGE = [3379, 3472] as const;

/** Per-player cooldown between two `store.use` (legacy CHEST_OPEN_COOLDOWN_TIME). */
export const STORE_USE_COOLDOWN_SECONDS = 5;

/**
 * A `store.consume` may arrive this late (#1403): in-game effects run from the
 * plugin's cache, so the unit must still be spent after an API outage. Items the
 * server opens keep the plugin's own deadline.
 */
export const CONSUME_MAX_LATENCY_MS = 24 * 3_600_000;

/**
 * `store.consume.undelivered` must arrive within this many seconds of the consume.
 * After an outage the plugin can learn late that a use counted, so this is as long as a consume may take.
 */
export const UNDELIVERED_WINDOW_SECONDS = CONSUME_MAX_LATENCY_MS / 1000;
