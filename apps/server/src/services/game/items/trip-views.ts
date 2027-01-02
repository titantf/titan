// What `!pets trip` of pets_tf2 shows (#6995): the player's expeditions, the
// maps that are open, and the pets for one of them. The rules are in
// @hype/contracts/pets/expeditions.
import { isBabyPet } from "@hype/contracts/pets/age";
import { petPower } from "@hype/contracts/pets/battle";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import { shownPetFood } from "@hype/contracts/pets/care";
import {
	EXPEDITION_HOURS,
	EXPEDITION_LEVEL_RULES,
	EXPEDITION_MAX_CHANCE,
	EXPEDITION_MAX_TRIPS,
	EXPEDITION_MIN_CHANCE,
	type ExpeditionHours,
	type ExpeditionPlaceKey,
	expeditionFood,
	expeditionPetAdds,
	expeditionPlace,
	openPlaces,
} from "@hype/contracts/pets/expeditions";
import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import { petMood } from "@hype/contracts/pets/genes";
import { petSpecies } from "@hype/contracts/pets/species";
import { InventoryItemModel } from "@hype/db";
import {
	PET_TRIP_LIST_MAX,
	type PlayerTrips,
	type TripTeam,
} from "@hype/game-contract";

import { tradedCopies } from "../../inventory/auto-slot-rules";
import type { Id } from "../../inventory/items";
import { isNumbered } from "../../inventory/pets/bred-pets";
import { myExpeditions } from "../../inventory/pets/expedition-views";
import { PET_ROW_FIELDS, type PetRow } from "../../inventory/pets/views";
import { livePets } from "../../inventory/pets/worn";

const names = new Intl.ListFormat("en-GB");

/** Seconds until the pets of a trip are back, 0 once they are. */
export const secondsLeft = (
	{ returnsAt }: Pick<Expedition, "returnsAt">,
	now: Date
): number =>
	Math.max(0, Math.ceil((Date.parse(returnsAt) - now.getTime()) / 1000));

export async function gameTrips(
	userId: Id,
	now = new Date()
): Promise<PlayerTrips> {
	const { recent, trips } = await myExpeditions(userId, now);
	const open = openPlaces(now);
	// A map of the day that is over takes no pets today.
	const last = recent
		.slice(0, 1)
		.find((trip) => open.some(({ key }) => key === trip.place));
	return {
		again: last
			? {
					hours: last.hours,
					id: last.id,
					place: expeditionPlace(last.place).name,
				}
			: null,
		free: Math.max(0, EXPEDITION_MAX_TRIPS - trips.length),
		hours: [...EXPEDITION_HOURS],
		places: open.map(({ daily, key, level, name }) => ({
			daily: daily === true,
			key,
			level: EXPEDITION_LEVEL_RULES[level].name,
			name,
		})),
		trips: trips.map((trip) => ({
			id: trip.id,
			pets: names.format(
				trip.pets.map(({ name, speciesName }) => name || speciesName)
			),
			place: expeditionPlace(trip.place).name,
			secondsLeft: secondsLeft(trip, now),
		})),
	};
}

/** The pets of `userId` for a trip of `hours` to the map `key`. */
export async function gameTripTeam(
	userId: Id,
	{ hours, place: key }: { hours: ExpeditionHours; place: ExpeditionPlaceKey },
	now = new Date()
): Promise<TripTeam> {
	const [rows, traded] = await Promise.all([
		InventoryItemModel.find(livePets({ userId }), PET_ROW_FIELDS)
			.sort({ "pet.xp": -1, _id: 1 })
			.limit(PET_TRIP_LIST_MAX)
			.lean<PetRow[]>(),
		tradedCopies(userId, null),
	]);
	const food = expeditionFood(hours);
	const place = expeditionPlace(key);
	const stays = ({ _id, pet }: PetRow): TripTeam["pets"][number]["stays"] => {
		if (isBabyPet(pet.grownAt, now)) {
			return "baby";
		}
		if (shownPetFood(pet.food) < food) {
			return "hungry";
		}
		return traded.has(String(_id)) ? "trade" : "";
	};
	return {
		food,
		maxChance: EXPEDITION_MAX_CHANCE,
		minChance: EXPEDITION_MIN_CHANCE,
		pets: rows
			.filter(isNumbered)
			.map((row) => ({
				adds: expeditionPetAdds(place, {
					mood: petMood(row.pet.genes),
					power: petPower(petBattleStats(row.pet)),
				}),
				copy: String(row._id),
				name: row.pet.name || petSpecies(row.pet.species)?.name || "Pet",
				stays: stays(row),
			}))
			.toSorted(
				(a, b) =>
					Number(a.stays !== "") - Number(b.stays !== "") || b.adds - a.adds
			),
	};
}
