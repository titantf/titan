// Facts staff need before touching an item: who holds copies, what is listed
// on the market, and every place that gives the item out.
//
// Copies: `InventoryItem` rows of the definition, counted from the
// { itemId, userId, quantity } index and kept for a while (`ownedKept`). The
// list keeps its own counts (./owned-counts.ts). A change that depends on the
// copies counts them live (./copies.ts).
import { artOfItem } from "@hype/contracts/art-pieces";
import { blueprintOfItem } from "@hype/contracts/blueprint-items";
import { NEVER_DROPPED_QUALITIES } from "@hype/contracts/items";
import type {
	StaffItemFacts,
	StaffItemRewardUse,
} from "@hype/contracts/staff-items";
import { WEAPON_KITS } from "@hype/contracts/weapon-kits";
import {
	BankItemModel,
	BattlepassRewardModel,
	CampaignModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID,
	ContractModel,
	GameContractRewardModel,
	InventoryItemModel,
	MarketListingModel,
	type mongoose,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";
import { BASKET_OF_EGGS_IDS, STACK_OF_CHESTS_TABLE } from "@hype/game-contract";

import { cached, clearCache, STALE_MS } from "../../stats/cache";
import {
	CARD_SERIES,
	DROP_EXCLUDED_FUNCTION_RE,
	inLegacySet,
	MYSTERY_BUNDLE,
	SEASONAL_CHESTS,
	SUPPLY_EXCLUSIVE_RANGE,
} from "../catalog";
import { isPricedInGems } from "../variants";
import { type StaffItemDoc, valuesOf } from "./dto";
import { clearOwnedCounts, copies } from "./owned-counts";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const OWNED_TTL_MS = 60_000;
/** Under `ITEM_NUMBERS_CACHE_PREFIX` (../../commerce/item-sales.ts). */
const OWNED_CACHE_PREFIX = "items:numbers:owned:";
const REWARDS_TTL_MS = 60_000;
const REWARD_ROWS_MAX = 50;

/** Copies and distinct owners of one item (also inside a transaction). */
export async function ownedOf(
	itemId: ObjectId,
	session?: Session
): Promise<{ copies: number; players: number }> {
	const aggregate = InventoryItemModel.aggregate<{
		copies: number;
		players: number;
	}>([
		{ $match: { itemId } },
		{ $group: { _id: "$userId", n: copies } },
		{ $group: { _id: null, copies: { $sum: "$n" }, players: { $sum: 1 } } },
	]);
	if (session) {
		aggregate.session(session);
	}
	const [row] = await aggregate;
	return { copies: row?.copies ?? 0, players: row?.players ?? 0 };
}

/**
 * `ownedOf`, kept for a minute: one count for the staff page, the item's page,
 * its card and the shop. It walks every holder of the item, up to 3 s for the
 * common ones, so for an hour past its minute the last count still answers
 * while the next one runs (#1459, #4617, #5284).
 */
export const ownedKept = (
	itemId: ObjectId
): Promise<{ copies: number; players: number }> =>
	cached(
		`${OWNED_CACHE_PREFIX}${itemId}`,
		OWNED_TTL_MS,
		() => ownedOf(itemId),
		STALE_MS
	);

/** Active market listings per item id: how many and the lowest price. */
export async function listedByItem(
	itemIds: readonly ObjectId[]
): Promise<Map<string, { lowest: number; n: number }>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const rows = await MarketListingModel.aggregate<{
		_id: ObjectId;
		lowest: number;
		n: number;
	}>([
		{ $match: { itemId: { $in: [...itemIds] }, status: "active" } },
		{ $group: { _id: "$itemId", lowest: { $min: "$price" }, n: { $sum: 1 } } },
	]);
	return new Map(
		rows.map((row) => [String(row._id), { lowest: row.lowest, n: row.n }])
	);
}

const REWARD_MODELS = [
	ChallengeRewardModel,
	ChallengeSetRewardModel,
	GameContractRewardModel,
	BattlepassRewardModel,
] as const;

let rewardIds: { at: number; ids: Set<string> } | null = null;

/** Ids of the items named by a reward table (at most REWARDS_TTL_MS old). */
export async function rewardItemIds(): Promise<Set<string>> {
	if (rewardIds && Date.now() - rewardIds.at < REWARDS_TTL_MS) {
		return rewardIds.ids;
	}
	const lists = await Promise.all(
		REWARD_MODELS.map((model) =>
			(model as typeof ChallengeRewardModel).distinct("itemId")
		)
	);
	const ids = new Set(lists.flat().map(String));
	rewardIds = { at: Date.now(), ids };
	return ids;
}

/** Forget the kept counts and reward ids (tests). */
export function clearStaffItemFactCaches(): void {
	clearOwnedCounts();
	clearCache(OWNED_CACHE_PREFIX);
	rewardIds = null;
}

interface NameDoc {
	_id: unknown;
	name?: string | null;
}

const NAME_ONLY = { name: 1 } as const;

const nameMap = (docs: NameDoc[]): Map<string, string> =>
	new Map(docs.map((doc) => [String(doc._id), doc.name ?? ""]));

const quoted = (name: string | undefined, id: unknown): string =>
	name ? `"${name}"` : String(id);

/** Reward tables in the database that name the item. */
async function tableRewards(itemId: ObjectId): Promise<StaffItemRewardUse[]> {
	const [challenge, pack, contract, pass] = await Promise.all([
		ChallengeRewardModel.find({ itemId }).limit(REWARD_ROWS_MAX).lean(),
		ChallengeSetRewardModel.find({ itemId }).limit(REWARD_ROWS_MAX).lean(),
		GameContractRewardModel.find({ itemId }).limit(REWARD_ROWS_MAX).lean(),
		BattlepassRewardModel.find({ itemId }).limit(REWARD_ROWS_MAX).lean(),
	]);
	const idsIn = (ids: unknown[]) => ({ _id: { $in: ids } });
	const [challenges, packs, contracts, campaigns] = (
		await Promise.all([
			ChallengeModel.find(
				idsIn(challenge.map((row) => row.challengeId)),
				NAME_ONLY
			).lean<NameDoc[]>(),
			ChallengeSetModel.find(
				idsIn(pack.map((row) => row.setId)),
				NAME_ONLY
			).lean<NameDoc[]>(),
			ContractModel.find(
				idsIn(contract.map((row) => row.contractId)),
				NAME_ONLY
			).lean<NameDoc[]>(),
			CampaignModel.find(
				idsIn(pass.map((row) => row.campaignId)),
				NAME_ONLY
			).lean<NameDoc[]>(),
		])
	).map(nameMap) as [
		Map<string, string>,
		Map<string, string>,
		Map<string, string>,
		Map<string, string>,
	];
	return [
		...challenge.map((row) => ({
			detail: `x${row.quantity ?? 1}`,
			label: `Campaign goal ${quoted(challenges.get(String(row.challengeId)), row.challengeId)}`,
			source: "challenge" as const,
		})),
		...pack.map((row) => ({
			detail: `x${row.quantity ?? 1}`,
			label: `Campaign contract ${quoted(packs.get(String(row.setId)), row.setId)}`,
			source: "challengePack" as const,
		})),
		...contract.map((row) => ({
			detail: `x${row.quantity ?? 1}`,
			label: `Contract ${quoted(contracts.get(String(row.contractId)), row.contractId)}`,
			source: "contract" as const,
		})),
		...pass.map((row) => ({
			detail: `level ${row.level}`,
			label: `Battle pass ${quoted(campaigns.get(String(row.campaignId)), row.campaignId)}`,
			source: "battlePass" as const,
		})),
	];
}

const use = (
	source: StaffItemRewardUse["source"],
	label: string,
	detail = ""
): StaffItemRewardUse => ({ detail, label, source });

/** Places in the code that give the item out by its legacy id. */
export function fixedRewards(doc: StaffItemDoc): StaffItemRewardUse[] {
	const id = doc.legacyId;
	if (typeof id !== "number") {
		return [];
	}
	const out: StaffItemRewardUse[] = [];
	for (const [fn, set] of Object.entries(SEASONAL_CHESTS)) {
		if (inLegacySet(id, set)) {
			out.push(use("chest", `Seasonal chest ${fn}`, "fixed pool"));
		}
	}
	if (STACK_OF_CHESTS_TABLE.some((row) => row.legacyId === id)) {
		out.push(use("consumable", "Stack of Chests and level-up rewards"));
	}
	if ((BASKET_OF_EGGS_IDS as readonly number[]).includes(id)) {
		out.push(use("consumable", "Basket of Eggs"));
	}
	const bundle = MYSTERY_BUNDLE.find(([legacyId]) => legacyId === id);
	if (bundle) {
		out.push(use("bundle", "Mystery bundle", `x${bundle[1]}`));
	}
	if (id >= SUPPLY_EXCLUSIVE_RANGE[0] && id <= SUPPLY_EXCLUSIVE_RANGE[1]) {
		out.push(use("pool", "Supply drop exclusives (fragments and crates)"));
	}
	for (const series of CARD_SERIES) {
		if (inLegacySet(id, series.set)) {
			out.push(use("craft", `Trading card set "${series.title}"`, "crafting"));
		}
	}
	if (Object.values(WEAPON_KITS).some((kit) => kit.legacyId === id)) {
		out.push(use("craft", "Blueprint", "crafting"));
	}
	if (blueprintOfItem(id)) {
		out.push(use("pool", "Blueprint drops (play time and MvM missions)"));
	}
	const art = artOfItem(id);
	if (art) {
		out.push(
			art.piece
				? use("pool", "Art piece drops (rounds and MvM missions)")
				: use("craft", "Nine art pieces", "crafting")
		);
	}
	if (id === COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID) {
		out.push(use("fixed", "Community goal reward"));
	}
	if (id === VOTING_TICKET_LEGACY_ITEM_ID) {
		out.push(use("fixed", "Voting ticket of the workshop votes"));
	}
	return out;
}

const PLAIN_CHEST_QUALITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
];

/** Random pools the item can drop from right now (none once retired or sold for gems). */
export function poolRewards(doc: StaffItemDoc): StaffItemRewardUse[] {
	const fn = typeof doc.function === "string" ? doc.function : "";
	const type = typeof doc.type === "string" ? doc.type : "";
	const quality = typeof doc.quality === "string" ? doc.quality : "Common";
	const price = typeof doc.price === "number" ? doc.price : 0;
	if (
		doc.retiredAt ||
		isPricedInGems(valuesOf(doc)) ||
		(NEVER_DROPPED_QUALITIES as readonly string[]).includes(quality) ||
		DROP_EXCLUDED_FUNCTION_RE.test(fn)
	) {
		return [];
	}
	const out: StaffItemRewardUse[] = [];
	if (price !== 0 && PLAIN_CHEST_QUALITIES.includes(quality)) {
		out.push(use("pool", `Plain ${quality} chests`, "random"));
	}
	if (type === "Display") {
		return out;
	}
	if (type === "Consumable" || type === "Trading Card") {
		out.push(
			use(
				"pool",
				`Supply fragments, loot drops and team contract rewards (${type.toLowerCase()} pool)`,
				"random"
			)
		);
	} else if (price > 0) {
		out.push(
			use(
				"pool",
				"Loot drops and team contract rewards (priced items)",
				"random"
			)
		);
	}
	return out;
}

/** Everything the facts panel shows for one item. */
export async function factsOf(doc: StaffItemDoc): Promise<StaffItemFacts> {
	const itemId = doc._id as ObjectId;
	const [owned, heldCopies, listed, tables] = await Promise.all([
		ownedKept(itemId),
		BankItemModel.countDocuments({ deleted: false, itemId }),
		listedByItem([itemId]),
		tableRewards(itemId),
	]);
	const listing = listed.get(String(itemId));
	return {
		heldCopies,
		listed: listing?.n ?? 0,
		lowestListing: listing?.lowest ?? null,
		ownedCopies: owned.copies,
		ownedPlayers: owned.players,
		rewards: [...tables, ...fixedRewards(doc), ...poolRewards(doc)],
		sold: Math.trunc(doc.sold ?? 0),
	};
}
