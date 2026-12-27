// An item is sold for gems or given as a reward, never both (#233). Gems are
// bought with money, so a reward with a price in gems would have a money value.
// `droppableFilter` (../variants) keeps such an item out of the random pools
// and of what staff may pick for a campaign, an event or a tournament. Here:
// the price itself, and the rewards staff write without that filter. A look of
// the site gets no price in gems either: it is sold for credits as well.
import { AGENT_TAGS_TOTAL } from "@hype/contracts/agent-tags";
import { DomainError } from "@hype/contracts/errors";
import { isMadePieceId } from "@hype/contracts/flair-piece-id";
import { RED_PACKET_LEGACY_ID } from "@hype/contracts/lunar-new-year";
import { PET_EGG_ITEM_TYPE, PET_ITEM_TYPE } from "@hype/contracts/pets";
import {
	siteItemLegacyId,
	siteItemOfFunction,
	siteItemOfLegacyId,
} from "@hype/contracts/site-items";
import type {
	StaffItemFieldChange,
	StaffItemFieldKey,
	StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import {
	AdventCalendarModel,
	BattlepassRewardModel,
	ChallengeRewardModel,
	ChallengeSetRewardModel,
	GameContractRewardModel,
	HuntModel,
	type mongoose,
	PlayerContractModel,
	StoreItemModel,
	TournamentModel,
} from "@hype/db";

import { AGENT_TAG_FIRST_ID } from "../../events/agent-tags";
import { staysWithOwner } from "../../medals/locked";
import { isPricedInGems } from "../variants";
import { fixedRewards } from "./facts";
import { StaffItemError } from "./rules";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** What of an item decides whether players get it as a reward. */
interface GivenItem {
	_id: ObjectId;
	function?: string | null;
	/** As the catalogue stores it: a number, a numeric string or nothing. */
	legacyId?: unknown;
	type?: string | null;
}

/**
 * Items the code gives by their legacy id, beyond the ones `fixedRewards`
 * knows: the display items that pay a currency, the chests and the box of a
 * level-up, the fragments of a round, the Red Packet, and the rewards of the
 * campaigns the site makes itself.
 */
const CODE_REWARD_IDS: ReadonlySet<number | null> = new Set([
	// Credits, XP, gems and battle pass XP.
	2301,
	2302,
	2303,
	3226,
	// Level-up chests, Common to Legendary, and the birthday Mystery Box.
	870,
	2515,
	2516,
	2517,
	2518,
	2839,
	// The fragments of supply drops and supply chests.
	3473,
	3474,
	RED_PACKET_LEGACY_ID,
	// First steps, New Year and April Fools.
	14_800,
	3994,
	3995,
	3996,
	3998,
	siteItemLegacyId({ id: "effect-confetti", source: "flair" }),
	siteItemLegacyId({ id: "hat-santa-2026", source: "flair" }),
]);

/** Every player of an Armageddon event gets one (../../events/armageddon). */
const NUKE_FUNCTION = "Item_Nuke";

/** "Agent 001" to "Agent 100", for the first players of an event. */
const isAgentTag = (legacyId: number): boolean =>
	legacyId >= AGENT_TAG_FIRST_ID &&
	legacyId < AGENT_TAG_FIRST_ID + AGENT_TAGS_TOTAL;

/** Whether the code gives this item to players, whatever staff set up. */
export function isCodeReward(item: GivenItem): boolean {
	const legacyId = Number(item.legacyId);
	return (
		item.type === PET_EGG_ITEM_TYPE ||
		// Pets hatch from eggs and from breeding.
		item.type === PET_ITEM_TYPE ||
		item.function === NUKE_FUNCTION ||
		// Medals, bounty heads and the looks a player earns.
		staysWithOwner(item) ||
		CODE_REWARD_IDS.has(legacyId) ||
		isAgentTag(legacyId) ||
		// The seasonal chests skip an item sold for gems by themselves.
		fixedRewards({ _id: item._id, legacyId }).some(
			({ source }) => source !== "chest"
		)
	);
}

/**
 * Whether this is a look of the Flair or Wardrobe catalogue. Their own pages
 * sell it for credits (Flair also for coloured gems and Mileage) and never read
 * the price of its store item. A look made in the Workshop is an item only.
 */
export function isCatalogueLook(
	item: Pick<GivenItem, "function" | "legacyId">
): boolean {
	const looks = [
		siteItemOfLegacyId(Number(item.legacyId)),
		siteItemOfFunction(item.function),
	];
	return looks.some((look) => look !== null && !isMadePieceId(look.id));
}

interface Giver {
	gives: (item: GivenItem, session: Session) => Promise<unknown>;
	name: string;
}

/** Every place in the database that gives an item for sure. */
const GIVERS: readonly Giver[] = [
	{
		gives: ({ _id: itemId }, session) =>
			ChallengeRewardModel.exists({ itemId }).session(session).exec(),
		name: "a campaign contract",
	},
	{
		gives: ({ _id: itemId }, session) =>
			ChallengeSetRewardModel.exists({ itemId }).session(session).exec(),
		name: "the bonus of a campaign",
	},
	{
		gives: ({ _id: itemId }, session) =>
			GameContractRewardModel.exists({ itemId }).session(session).exec(),
		name: "a contract",
	},
	{
		gives: ({ _id: itemId }, session) =>
			BattlepassRewardModel.exists({ itemId }).session(session).exec(),
		name: "a battle pass",
	},
	{
		gives: ({ _id: itemId }, session) =>
			TournamentModel.exists({
				"rewards.items.itemId": itemId,
				rewardsPaidAt: null,
				status: { $ne: "cancelled" },
			})
				.session(session)
				.exec(),
		name: "a tournament",
	},
	{
		// An author's own copies were taken when the contract was made.
		gives: ({ _id: itemId }, session) =>
			PlayerContractModel.exists({
				"itemRewards.itemId": itemId,
				itemsHeld: { $ne: true },
				settledAt: null,
			})
				.session(session)
				.exec(),
		name: "a player contract",
	},
	{
		// A door holds a look by its own id, not as the item it is in the shop.
		gives: ({ _id: itemId, legacyId }, session) => {
			const look = siteItemOfLegacyId(Number(legacyId));
			const looks =
				look?.source === "flair"
					? [
							{ "doors.reward.flairId": look.id },
							{ "streakReward.flairId": look.id },
						]
					: [];
			return AdventCalendarModel.exists({
				$or: [
					{ "doors.reward.itemId": itemId },
					{ "streakReward.itemId": itemId },
					...looks,
				],
				closesAt: { $gt: new Date() },
			})
				.session(session)
				.exec();
		},
		name: "the Advent calendar",
	},
	{
		gives: ({ _id: itemId }, session) =>
			HuntModel.exists({
				prizeItemId: itemId,
				state: { $in: ["draft", "running"] },
			})
				.session(session)
				.exec(),
		name: "The Hunt",
	},
];

/** What gives the item to players for sure, in words, or null. */
async function giverOf(
	item: GivenItem,
	session: Session
): Promise<string | null> {
	if (isCodeReward(item)) {
		return "the site itself";
	}
	for (const { gives, name } of GIVERS) {
		// biome-ignore lint/performance/noAwaitInLoops: one at a time, as they share a transaction
		if (await gives(item, session)) {
			return name;
		}
	}
	return null;
}

/** What can make an item sold for gems, or make it a reward. */
const DECIDING_FIELDS: readonly StaffItemFieldKey[] = [
	"currency",
	"currencyPrice",
	"function",
	"type",
];

/**
 * Inside the transaction of a create or an edit: an item sold for gems may not
 * be a reward, nor a look sold for credits too. An edit that leaves its price,
 * function and type alone passes.
 */
export async function assertMayCostGems(
	item: Pick<GivenItem, "_id" | "legacyId">,
	after: StaffItemValues,
	changes: readonly StaffItemFieldChange[],
	session: Session
): Promise<void> {
	const fields = changes
		.map(({ field }) => field)
		.filter((field) => DECIDING_FIELDS.includes(field));
	if (fields.length === 0 || !isPricedInGems(after)) {
		return;
	}
	const priced: GivenItem = {
		_id: item._id,
		function: after.function,
		legacyId: item.legacyId,
		type: after.type,
	};
	const giver = await giverOf(priced, session);
	if (giver) {
		throw new StaffItemError(
			409,
			"ITEM_GEMS_REWARD",
			`This item cannot cost gems: players get it as a reward from ${giver}.`,
			{ fields }
		);
	}
	if (isCatalogueLook(priced)) {
		throw new StaffItemError(
			409,
			"ITEM_GEMS_LOOK",
			"This look is also sold for credits, so it cannot cost gems.",
			{ fields }
		);
	}
}

/** Refuse rewards that hold an item sold for gems. */
export async function assertNoGemPrices(
	itemIds: readonly string[],
	session: Session
): Promise<void> {
	const items = await StoreItemModel.find(
		{ _id: { $in: [...itemIds] }, currencyPrice: { $gt: 0 } },
		{ currency: 1, currencyPrice: 1, name: 1 },
		{ session }
	).lean<{ currency?: string; currencyPrice?: number; name?: string }[]>();
	const sold = items.find(isPricedInGems);
	if (sold) {
		throw new DomainError(
			409,
			"REWARD_COSTS_GEMS",
			`"${sold.name ?? ""}" is sold for gems, so it cannot be a reward.`
		);
	}
}
