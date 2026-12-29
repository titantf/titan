// Accepting a Workshop item puts it where its creator (or a moderator)
// said, at once (#1352), in the accept's transaction:
//   Shop          the store item at the placement's price (credits);
//   chest pool    the same, with the chest's rarity, so the chest drops it;
//   Supply Store  a store item not sold in the Shop, and its own offer at
//                 the placement's price in credits or gems;
//   battle pass   a store item not sold, rewarded behind the season's last
//                 reward and behind every player's level (#5054).
// An item with an uploaded sound or picture waits: its offer is closed, and
// its reward is not on the pass, until its files are out (#679).
// The pick itself: ../../workshop/destinations.
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import { SUPPLY_LINGER_MS } from "@hype/contracts/supply";
import {
	WORKSHOP_DEFAULT_PRICE,
	type WorkshopPlacement,
} from "@hype/contracts/workshop-destinations";
import {
	BattlepassRewardModel,
	mongoose,
	StoreItemChangeModel,
	SupplyOfferModel,
	WorkshopPlacementModel,
} from "@hype/db";
import { endOfPass } from "../../progression/pass-levels";
import {
	placementOf,
	type ResolvedDestination,
	resolveDestination,
} from "../../workshop/destinations";
import type { HeldPlace } from "../../workshop/publish/request";
import { isPricedInGems } from "../variants";
import { StaffItemError } from "./rules";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Supply Store offers deliver a day after the order (the contract's minimum). */
const SUPPLY_DELIVERY_HOURS = 24;

/** A sale that was over before the Supply Store would still show it. */
function closedSale() {
	const endsAt = new Date(Date.now() - 2 * SUPPLY_LINGER_MS);
	return { endsAt, startsAt: new Date(endsAt.getTime() - 1000) };
}

export interface WorkshopPlan {
	placement: WorkshopPlacement;
	resolved: ResolvedDestination;
	/** The store item's values for this destination. */
	values: StaffItemValues;
}

/** Whether the Shop sells what goes there. */
const soldInShop = ({ destination }: ResolvedDestination): boolean =>
	destination.kind === "shop" || destination.kind === "chest";

/**
 * Where a submission goes and the store item it becomes there. A
 * destination that is gone (a retired chest, an ended season) refuses the
 * accept (409): a moderator picks another first.
 */
export async function planPlacement(
	doc: { _id: ObjectId; itemPrice?: number | null },
	values: StaffItemValues
): Promise<WorkshopPlan> {
	const { placement } = await placementOf(doc._id, doc.itemPrice);
	const resolved = await resolveDestination(placement.destination);
	if (!resolved) {
		throw new StaffItemError(
			409,
			"DESTINATION_GONE",
			"Where this item was meant to go is not available any more. Change its destination, then accept."
		);
	}
	const { kind } = resolved.destination;
	if (kind === "battlepass" && isPricedInGems(values)) {
		throw new StaffItemError(
			409,
			"ITEM_GEMS_REWARD",
			"This item goes to the battle pass, so it cannot cost gems. Set its price in gems to 0, or change its destination.",
			{ fields: ["currency", "currencyPrice"] }
		);
	}
	const price = placement.price > 0 ? placement.price : WORKSHOP_DEFAULT_PRICE;
	return {
		placement,
		resolved,
		values: {
			...values,
			price: soldInShop(resolved) ? price : 0,
			quality:
				kind === "chest" && resolved.chestQuality
					? resolved.chestQuality
					: values.quality,
		},
	};
}

/**
 * What the destination decides over the values staff set too: a chest drops
 * its own rarity only, and a Supply Store item or a battle pass reward has no
 * price in the Shop. Where the Shop sells it, staff's price stays.
 */
export const fixedByPlace = ({
	resolved,
	values,
}: WorkshopPlan): Partial<StaffItemValues> => ({
	quality: values.quality,
	...(soldInShop(resolved) ? {} : { currencyPrice: 0, price: 0 }),
});

/** The store item made from the submission, in this transaction. */
export async function itemOf(
	submissionId: string,
	session: Session
): Promise<ObjectId | null> {
	const row = await StoreItemChangeModel.findOne(
		{ submissionId },
		{ itemId: 1 }
	)
		.session(session)
		.lean<{ itemId?: ObjectId | null }>();
	return row?.itemId ?? null;
}

/**
 * Inside the accept's transaction, after the store item is written: the
 * Supply Store offer or battle pass reward, and the placement marked done.
 * Returns what `waits` for the item's files: the publishing opens it.
 */
export async function placeItem(
	session: Session,
	plan: WorkshopPlan,
	submissionId: string,
	{ actorId, waits }: { actorId: string; waits: boolean }
): Promise<HeldPlace> {
	const itemId = await itemOf(submissionId, session);
	if (!itemId) {
		throw new Error("workshop placement: the store item was not found");
	}
	const { destination } = plan.resolved;
	const held: HeldPlace = {};
	if (destination.kind === "supply") {
		const [offer] = await SupplyOfferModel.create(
			[
				{
					createdById: actorId,
					currency: plan.placement.currency ?? "credits",
					deliveryHours: SUPPLY_DELIVERY_HOURS,
					items: [{ itemId, quantity: 1 }],
					pitch: "From the Workshop.",
					price: Math.max(1, plan.placement.price),
					title: plan.values.name,
					...(waits ? closedSale() : {}),
				},
			],
			{ session }
		);
		if (waits && offer) {
			held.endedOffer = { endsAt: null, offerId: offer._id };
		}
	}
	if (destination.kind === "battlepass") {
		const [, passId] = destination.id.split(":");
		const campaignId = new mongoose.Types.ObjectId(passId);
		const level = await endOfPass(campaignId, session);
		if (waits) {
			held.endedReward = { campaignId, level };
		} else {
			await BattlepassRewardModel.create([{ campaignId, itemId, level }], {
				session,
			});
		}
	}
	await WorkshopPlacementModel.updateOne(
		{ submissionId },
		{
			$set: {
				...plan.placement,
				itemId,
				placedAt: new Date(),
				updatedById: actorId,
			},
		},
		{ session, upsert: true }
	);
	return held;
}
