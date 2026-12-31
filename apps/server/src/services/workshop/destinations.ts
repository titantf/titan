// Where an accepted Workshop item goes (#1352): the live list of
// destinations, and each submission's pick (WorkshopPlacement). Placing it
// there is the accept's job: ../inventory/staff-items/workshop-place.
// Ids, currencies and categories: @hype/contracts/workshop-destinations.
import {
	DEFAULT_DESTINATION,
	destinationKindOf,
	destinationRefOf,
	samePlacement,
	WORKSHOP_ITEM_CATEGORIES,
	WORKSHOP_PRICE_MAX,
	type WorkshopCurrency,
	type WorkshopDestination,
	type WorkshopDestinations,
	type WorkshopPlacement,
	type WorkshopPlacementChange,
	type WorkshopPlacementView,
} from "@hype/contracts/workshop-destinations";
import {
	CampaignModel,
	mongoose,
	StoreItemModel,
	WorkshopPlacementModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { changeWorkshopReview } from "../workshop-reviews/store";
import {
	type Actor,
	type ClientSession,
	forbiddenError,
	isModerator,
	notFoundError,
	toObjectId,
	WorkshopError,
} from "./common";

const SHOP: WorkshopDestination = {
	currencies: ["credits"],
	description: "Sold in the Shop, on the site and in game.",
	id: "shop",
	kind: "shop",
	label: "Shop",
};

const SUPPLY: WorkshopDestination = {
	currencies: ["credits", "gems"],
	description:
		"Its own Supply Store offer, delivered a day after the order. Not sold in the Shop.",
	id: "supply",
	kind: "supply",
	label: "Supply Store",
};

const RARITY_ORDER = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
];

interface ChestRow {
	_id: mongoose.Types.ObjectId;
	name?: string | null;
	quality?: string | null;
}

interface SeasonRow {
	_id: mongoose.Types.ObjectId;
	endsAt?: Date | null;
	name: string;
}

/** "Common Chest": the regular chests are all named "Chest". */
function chestName({ name, quality }: ChestRow): string {
	const rarity = quality ?? "Common";
	const own = name || "Chest";
	return own.includes(rarity) ? own : `${rarity} ${own}`;
}

const chestDestination = (chest: ChestRow): WorkshopDestination => ({
	currencies: ["credits"],
	description: `Drops from the ${chestName(chest)} (it takes the chest's rarity), and is also sold in the Shop at this price.`,
	id: `chest:${String(chest._id)}`,
	kind: "chest",
	label: `${chestName(chest)} pool`,
});

const seasonDestination = (season: SeasonRow): WorkshopDestination => ({
	currencies: [],
	description: `A reward on the next free level of the ${season.name} battle pass. Not sold.`,
	id: `battlepass:${String(season._id)}`,
	kind: "battlepass",
	label: `Battle pass: ${season.name}`,
});

/** Chests on sale whose drop pool is the items of their rarity. */
function liveChests(ids?: mongoose.Types.ObjectId[]): Promise<ChestRow[]> {
	return StoreItemModel.find(
		{
			function: "Chest",
			// A Titanium chest drops nothing (../inventory/chests).
			quality: { $ne: "Titanium" },
			retiredAt: null,
			...(ids ? { _id: { $in: ids } } : {}),
		},
		{ name: 1, quality: 1 }
	).lean<ChestRow[]>();
}

/** Battle pass seasons that are on and not over. */
function liveSeasons(ids?: mongoose.Types.ObjectId[]): Promise<SeasonRow[]> {
	return CampaignModel.find(
		{
			$or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }],
			enabled: true,
			...(ids ? { _id: { $in: ids } } : {}),
		},
		{ endsAt: 1, name: 1 }
	)
		.sort({ startsAt: 1 })
		.lean<SeasonRow[]>();
}

const rarityRank = (q: string | null | undefined) => {
	const i = RARITY_ORDER.indexOf(q ?? "");
	return i === -1 ? RARITY_ORDER.length : i;
};

/** GET /destinations: every place an item can go now, and the categories. */
export async function listDestinations(): Promise<WorkshopDestinations> {
	const [chests, seasons] = await Promise.all([liveChests(), liveSeasons()]);
	chests.sort((a, b) => rarityRank(a.quality) - rarityRank(b.quality));
	return {
		categories: [...WORKSHOP_ITEM_CATEGORIES],
		destinations: [
			SHOP,
			SUPPLY,
			...chests.map(chestDestination),
			...seasons.map(seasonDestination),
		],
	};
}

export interface ResolvedDestination {
	/** The chest's rarity, for a chest pool. */
	chestQuality: string | null;
	destination: WorkshopDestination;
}

/** The destination an id names, or null when it is not live (any more). */
export async function resolveDestination(
	id: string
): Promise<ResolvedDestination | null> {
	const kind = destinationKindOf(id);
	const ref = destinationRefOf(id);
	if (kind === "shop" || kind === "supply") {
		return ref === null
			? { chestQuality: null, destination: kind === "shop" ? SHOP : SUPPLY }
			: null;
	}
	if (!(ref && mongoose.Types.ObjectId.isValid(ref))) {
		return null;
	}
	const oid = toObjectId(ref);
	if (kind === "chest") {
		const [chest] = await liveChests([oid]);
		return chest
			? {
					chestQuality: chest.quality ?? "Common",
					destination: chestDestination(chest),
				}
			: null;
	}
	if (kind === "battlepass") {
		const [season] = await liveSeasons([oid]);
		return season
			? { chestQuality: null, destination: seasonDestination(season) }
			: null;
	}
	return null;
}

const invalid = (message: string) =>
	new WorkshopError(422, "INVALID_PLACEMENT", message);

/** The placement as stored: a live destination and a price in one of its currencies. */
export async function checkPlacement(
	input: WorkshopPlacement
): Promise<WorkshopPlacement> {
	const resolved = await resolveDestination(input.destination);
	if (!resolved) {
		throw invalid(
			"That destination is not available any more. Pick another one."
		);
	}
	const { currencies } = resolved.destination;
	if (currencies.length === 0) {
		return { currency: null, destination: input.destination, price: 0 };
	}
	const currency: WorkshopCurrency =
		input.currency && currencies.includes(input.currency)
			? input.currency
			: (currencies[0] as WorkshopCurrency);
	if (input.currency && input.currency !== currency) {
		throw invalid(
			`${resolved.destination.label} prices are in ${currencies.join(" or ")}.`
		);
	}
	const price = Math.trunc(input.price);
	if (price < 0 || price > WORKSHOP_PRICE_MAX[currency]) {
		throw invalid("That price is out of range.");
	}
	if (resolved.destination.kind === "supply" && price < 1) {
		throw invalid("A Supply Store offer needs a price.");
	}
	return { currency, destination: input.destination, price };
}

interface SubmissionRow {
	_id: mongoose.Types.ObjectId;
	deleted?: boolean | null;
	itemPrice?: number | null;
	result?: string | null;
	type?: string | null;
	userId: mongoose.Types.ObjectId;
}

async function loadSubmission(id: string): Promise<SubmissionRow> {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw notFoundError("Submission");
	}
	const doc = await WorkshopSubmissionModel.findById(id, {
		deleted: 1,
		itemPrice: 1,
		result: 1,
		type: 1,
		userId: 1,
	}).lean<SubmissionRow>();
	if (!doc || doc.deleted) {
		throw notFoundError("Submission");
	}
	return doc;
}

const canEdit = (doc: SubmissionRow, actor: Actor | null): boolean =>
	Boolean(actor) &&
	(doc.result ?? "pending") === "pending" &&
	(isModerator(actor?.role) || String(doc.userId) === actor?.id);

/** The stored pick, or the Shop at the suggested price when there is none. */
export async function placementOf(
	submissionId: mongoose.Types.ObjectId,
	itemPrice: number | null | undefined,
	session?: ClientSession
) {
	const row = await WorkshopPlacementModel.findOne({ submissionId })
		.session(session ?? null)
		.lean();
	const placement: WorkshopPlacement = row
		? {
				currency: (row.currency as WorkshopCurrency | null) ?? null,
				destination: row.destination,
				price: row.price ?? 0,
			}
		: {
				currency: "credits",
				destination: DEFAULT_DESTINATION,
				price: Math.max(0, Math.trunc(itemPrice ?? 0)),
			};
	return { placement, row };
}

/** GET /submissions/:id/placement. */
export async function getPlacement(
	submissionId: string,
	actor: Actor | null
): Promise<WorkshopPlacementView> {
	const doc = await loadSubmission(submissionId);
	const { placement, row } = await placementOf(doc._id, doc.itemPrice);
	const resolved = await resolveDestination(placement.destination);
	return {
		...placement,
		canEdit: doc.type === "Item" && canEdit(doc, actor) && !row?.placedAt,
		itemId: row?.itemId ? String(row.itemId) : null,
		label: resolved?.destination.label ?? placement.destination,
		live: resolved !== null,
		placedAt: row?.placedAt ? row.placedAt.toISOString() : null,
	};
}

/**
 * PUT /submissions/:id/placement, and the pick sent with a new submission:
 * its creator while it is pending, or a moderator before accepting. With
 * `seen`, only while that still is the pick (#6151).
 */
export async function setPlacement(
	actor: Actor,
	submissionId: string,
	{ seen, ...input }: WorkshopPlacementChange
): Promise<WorkshopPlacementView> {
	const doc = await loadSubmission(submissionId);
	if (doc.type !== "Item") {
		throw invalid("Only item submissions have a destination.");
	}
	if (!canEdit(doc, actor)) {
		throw forbiddenError(
			"Only its creator or a moderator can change where a pending item goes."
		);
	}
	const placement = await checkPlacement(input);
	const placed = await WorkshopPlacementModel.exists({
		placedAt: { $ne: null },
		submissionId: doc._id,
	});
	if (placed) {
		throw new WorkshopError(409, "ALREADY_PLACED", "This item was placed.");
	}
	await withTransaction(async (session) => {
		// The item's own card and the staff editor show the price in credits.
		// First of all: staff may accept or close it while the pick is saved.
		const before = await WorkshopSubmissionModel.findOneAndUpdate(
			{
				_id: doc._id,
				deleted: { $ne: true },
				result: { $in: ["pending", null] },
			},
			{
				$set: {
					itemPrice: placement.currency === "credits" ? placement.price : 0,
				},
			},
			{ projection: { itemPrice: 1 }, returnDocument: "before", session }
		).lean<Pick<SubmissionRow, "itemPrice">>();
		if (!before) {
			throw new WorkshopError(
				409,
				"SUBMISSION_CHANGED",
				"Staff just decided on this one. Reload the page and try again."
			);
		}
		if (seen) {
			const now = await placementOf(doc._id, before.itemPrice, session);
			// The same pick sent again, after a lost answer, is no conflict.
			if (
				!(
					samePlacement(now.placement, seen) ||
					samePlacement(now.placement, placement)
				)
			) {
				throw new WorkshopError(
					409,
					"PLACEMENT_CHANGED",
					"Somebody changed where this item goes while you had it open. Look at the new choice, then change it again."
				);
			}
		}
		await WorkshopPlacementModel.updateOne(
			{ submissionId: doc._id },
			{ $set: { ...placement, updatedById: toObjectId(actor.id) } },
			{ session, upsert: true }
		);
		// Staff vote on where it goes and for how much, too.
		await changeWorkshopReview(
			doc._id,
			{ by: actor.id, note: "The price or destination changed." },
			new Date(),
			session
		);
	});
	return getPlacement(submissionId, actor);
}
