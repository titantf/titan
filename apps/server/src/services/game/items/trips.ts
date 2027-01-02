// `items.pet.trip.send`, `items.pet.trip.again` and `items.pet.trip.collect`
// (#6995): pet expeditions from the game (pets_tf2). The rules are the website's
// (../../inventory/pets/expeditions.ts), and a refusal there goes back to the
// plugin with its code.
import { expeditionPlace } from "@hype/contracts/pets/expeditions";
import type { Expedition } from "@hype/contracts/pets/expeditions-api";
import { sendPetsRequestSchema } from "@hype/contracts/pets/expeditions-schemas";
import {
	itemsPetTripAgain,
	itemsPetTripCollect,
	itemsPetTripSend,
} from "@hype/game-contract";

import { sendAgain } from "../../inventory/pets/expedition-again";
import { collectTrip, sendPets } from "../../inventory/pets/expeditions";
import { type EventCtx, registerEvent } from "../core/registry";
import { ownerOf } from "./common";
import { secondsLeft } from "./trip-views";

/** A trip has left: its pets are out of the bag and off the Pet slot. */
function left(ctx: EventCtx, trip: Expedition) {
	const { steamId } = ownerOf(ctx);
	ctx.touch(steamId, "inventory", "loadout");
	const { chancePct, hours, id, pets, place } = trip;
	ctx.audit({ hours, pets: pets.length, place, trip: id });
	return {
		chance: chancePct,
		place: expeditionPlace(place).name,
		secondsLeft: secondsLeft(trip, ctx.receivedAt),
	};
}

export function registerTripEvents(): void {
	registerEvent(itemsPetTripSend, async (ctx, { hours, pets, place }) => {
		const asked = sendPetsRequestSchema.safeParse({
			hours,
			petIds: pets,
			place,
		});
		if (!asked.success) {
			return ctx.reject(
				"EXPEDITION_CLOSED",
				"Pets can't go on this expedition. Pick another one."
			);
		}
		const { trip } = await sendPets(ownerOf(ctx), asked.data, ctx.receivedAt);
		return left(ctx, trip);
	});

	registerEvent(itemsPetTripAgain, async (ctx, { trip: id }) => {
		const { trip } = await sendAgain(ownerOf(ctx), id, ctx.receivedAt);
		return left(ctx, trip);
	});

	registerEvent(itemsPetTripCollect, async (ctx, { trip: id }) => {
		const owner = ownerOf(ctx);
		const { trip } = await collectTrip(owner, id, ctx.receivedAt, "game");
		const {
			credits = 0,
			items = [],
			success = false,
			xp = 0,
		} = trip.result ?? {};
		ctx.budget("creditsOutCents", credits);
		ctx.budget(
			"itemsOut",
			items.reduce((sum, { count }) => sum + count, 0)
		);
		ctx.touch(owner.steamId, "inventory");
		ctx.audit({ credits, place: trip.place, success, trip: id });
		return {
			credits,
			found: items.map(({ count, item }) => `${count} ${item.name}`).join(", "),
			place: expeditionPlace(trip.place).name,
			success,
			xp,
		};
	});
}
