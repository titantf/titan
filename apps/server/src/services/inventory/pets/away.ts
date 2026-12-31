// The pets of a player that are not in their bag but still theirs (#4585): on
// an expedition, in a stadium, on the Market or in an auction. The first two
// and an auction hold the copy in the bank; a listing keeps it in its snapshot.
import { expeditionPlace } from "@hype/contracts/pets/expeditions";
import type { AwayPet, AwayPetsResponse } from "@hype/contracts/pets/mine";
import {
	BankItemModel,
	MarketAuctionModel,
	MarketListingModel,
	type mongoose,
	PetExpeditionModel,
	PetStadiumModel,
} from "@hype/db";

import { STADIUM_REF, TRIP_REF } from "../item-gateway-trip";
import type { Id } from "../items";
import { ownViews } from "./list";
import { PET_ROW_FIELDS, type PetRow } from "./views";

type ObjectId = mongoose.Types.ObjectId;
type Place = Omit<AwayPet, "pet">;
/** A pet's row with where it is. */
type Placed = readonly [row: PetRow, place: Place];

/** What holds an auctioned copy (services/market/auctions.ts). */
const AUCTION_REF = "Auction";
/** What can hold a pet in the bank while it is still its owner's. */
export const AWAY_REFS = [AUCTION_REF, STADIUM_REF, TRIP_REF] as const;
/** More than all shelves, trips and stadiums of one player. */
const AWAY_MAX = 500;

type HeldRow = PetRow & {
	lockRef: { refId: ObjectId; refType: string };
	sourceInventoryItemId?: ObjectId | null;
};

const byId = <T extends { _id: ObjectId }>(rows: readonly T[]) =>
	new Map(rows.map((row) => [String(row._id), row]));

/** Pets the bank holds for a trip, a stadium or an auction. */
async function heldPets(userId: Id): Promise<Placed[]> {
	const rows = await BankItemModel.find(
		{
			deleted: false,
			locked: true,
			"lockRef.refType": { $in: [...AWAY_REFS] },
			pet: { $ne: null },
			userId,
		},
		{ ...PET_ROW_FIELDS, lockRef: 1, sourceInventoryItemId: 1 }
	)
		.limit(AWAY_MAX)
		.lean<HeldRow[]>();
	const refsOf = (type: string) =>
		rows
			.filter(({ lockRef }) => lockRef.refType === type)
			.map(({ lockRef }) => lockRef.refId);
	const [trips, stadiums, auctions] = await Promise.all([
		PetExpeditionModel.find(
			{ _id: { $in: refsOf(TRIP_REF) } },
			{ place: 1, returnsAt: 1 }
		)
			.lean()
			.then(byId),
		PetStadiumModel.find({ _id: { $in: refsOf(STADIUM_REF) } }, { map: 1 })
			.lean()
			.then(byId),
		MarketAuctionModel.find(
			{ _id: { $in: refsOf(AUCTION_REF) } },
			{ currentBid: 1, endsAt: 1, startPrice: 1 }
		)
			.lean()
			.then(byId),
	]);
	const placeOf = ({ refId, refType }: HeldRow["lockRef"]): Place | null => {
		const none = { listingId: null, priceCents: null, until: null };
		const id = String(refId);
		if (refType === TRIP_REF) {
			const trip = trips.get(id);
			return trip
				? {
						...none,
						place: expeditionPlace(trip.place).key,
						until: trip.returnsAt.toISOString(),
						where: "trip",
					}
				: null;
		}
		if (refType === STADIUM_REF) {
			const stadium = stadiums.get(id);
			return stadium ? { ...none, place: stadium.map, where: "stadium" } : null;
		}
		const auction = auctions.get(id);
		return auction
			? {
					listingId: id,
					place: null,
					priceCents: auction.currentBid ?? auction.startPrice,
					until: auction.endsAt.toISOString(),
					where: "auction",
				}
			: null;
	};
	return rows.flatMap((row) => {
		const place = placeOf(row.lockRef);
		return place
			? [[{ ...row, _id: row.sourceInventoryItemId ?? row._id }, place]]
			: [];
	});
}

interface ListingRow {
	_id: ObjectId;
	forItems?: boolean | null;
	itemId: ObjectId;
	price: number;
	snapshot: Omit<PetRow, "_id" | "itemId">;
}

/** Pets on the Market, for credits or for items. */
async function listedPets(userId: Id): Promise<Placed[]> {
	const rows = await MarketListingModel.find(
		{ sellerId: userId, "snapshot.pet": { $ne: null }, status: "active" },
		{ forItems: 1, itemId: 1, price: 1, snapshot: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(AWAY_MAX)
		.lean<ListingRow[]>();
	return rows.map(({ _id, forItems, itemId, price, snapshot }) => {
		const { favourite, pet, serial, shiny, unusual } = snapshot;
		return [
			// The listing's own id: its old copy is no more.
			{ _id, favourite, itemId, pet, serial, shiny, unusual },
			{
				listingId: String(_id),
				place: null,
				priceCents: forItems ? null : price,
				until: null,
				where: "sale",
			},
		];
	});
}

/** Every pet of `userId` that is somewhere else, the highest level first. */
export async function awayPets(userId: Id): Promise<AwayPetsResponse> {
	const placed = (
		await Promise.all([heldPets(userId), listedPets(userId)])
	).flat();
	const places = new Map(placed.map(([row, at]) => [String(row._id), at]));
	const pets = await ownViews(
		userId,
		placed.map(([row]) => row),
		""
	);
	return {
		pets: pets
			.flatMap((pet) => {
				const place = places.get(pet.id);
				return place ? [{ ...place, pet }] : [];
			})
			.toSorted((a, b) => b.pet.xp - a.pet.xp),
	};
}
