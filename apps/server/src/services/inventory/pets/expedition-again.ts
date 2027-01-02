// "Send the same team again" (#6995): the pets of a trip that is over leave for
// the same map and for as long as before. All the rules of a new trip hold.
import {
	EXPEDITION_HOURS,
	expeditionPlace,
} from "@hype/contracts/pets/expeditions";
import type { SendPetsResponse } from "@hype/contracts/pets/expeditions-api";
import {
	InventoryItemModel,
	type mongoose,
	PetExpeditionModel,
} from "@hype/db";

import { InventoryError, itemNotFound } from "../errors";
import type { Id, Owner } from "../items";
import { sendPets } from "./expeditions";

interface LastTrip {
	hours: number;
	pets: { serial: number }[];
	place: string;
	state: string;
}

export async function sendAgain(
	owner: Owner,
	tripId: Id,
	now = new Date()
): Promise<SendPetsResponse> {
	const { userId } = owner;
	const trip = await PetExpeditionModel.findOne(
		{ _id: tripId, userId },
		{ hours: 1, "pets.serial": 1, place: 1, state: 1 }
	).lean<LastTrip>();
	const hours = EXPEDITION_HOURS.find((one) => one === trip?.hours);
	if (!(trip && hours)) {
		throw itemNotFound();
	}
	if (trip.state === "away") {
		throw new InventoryError(
			409,
			"EXPEDITION_NOT_COLLECTED",
			"Collect this expedition first."
		);
	}
	// A pet that came home is a new row with the same serial number.
	const serials = trip.pets.map(({ serial }) => serial);
	const rows = await InventoryItemModel.find(
		{ serial: { $in: serials }, userId },
		{ serial: 1 }
	).lean<{ _id: mongoose.Types.ObjectId; serial: number }[]>();
	const home = new Map(rows.map(({ _id, serial }) => [serial, String(_id)]));
	const petIds = serials.flatMap((serial) => home.get(serial) ?? []);
	if (petIds.length < serials.length) {
		throw new InventoryError(
			409,
			"TEAM_CHANGED",
			"Not all of these pets are in your inventory now. Pick a team."
		);
	}
	return await sendPets(
		owner,
		{ hours, petIds, place: expeditionPlace(trip.place).key },
		now
	);
}
