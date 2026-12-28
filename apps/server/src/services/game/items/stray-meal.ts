// One meal for the pet that is out on a server (#3610): it may win the pet over.
// Every meal first counts on the row of the pet, so two players who feed it at
// once wait for each other, and the second finds it gone. A refusal is thrown
// before the food is used up, or takes the food back with the transaction.
import type { PetFoodKey } from "@hype/contracts/pets/care";
import { petSpecies } from "@hype/contracts/pets/species";
import {
	STRAY_RUN_PCT,
	STRAYS_PER_DAY,
	strayWinPct,
} from "@hype/contracts/pets/strays";
import {
	GamePlayerStateModel,
	InventoryItemModel,
	PetStrayModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

import { InventoryError } from "../../inventory/errors";
import { awardHeldItems } from "../../inventory/holds";
import { grantItems } from "../../inventory/items";
import { eatOne } from "../../inventory/pets/care";
import { ensurePetDef } from "../../inventory/pets/pet-def";
import { petStock } from "../../inventory/pets/stock";
import { type StrayRow, strayHold } from "../../inventory/pets/strays";
import { causeServer } from "../core/item-cause";
import type { EventCtx } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { utcDayKey } from "../economy/clock";
import { ownerOf } from "./common";

type Player = ReturnType<typeof ownerOf>;

interface Won {
	back: boolean;
	id: string;
	itemId: ObjectId;
}

export interface StrayMeal {
	favourite: boolean;
	food: PetFoodKey;
	/** How many of this food are left. */
	left: number;
	ranOff: boolean;
	/** The copy the player has now; `back` when they had released it. Null: not won. */
	won: Won | null;
}

/** True with a chance of `pct` percent. */
export type StrayRoll = (pct: number) => boolean;
const byChance: StrayRoll = (pct) => randomInt(0, 100) < pct;

const strayGone = () =>
	new InventoryError(409, "STRAY_GONE", "This pet is no longer here.");

/** Pets the player won over today; refused when that is all of them. */
async function wonToday(
	{ steamId }: Player,
	day: string,
	session: ClientSession
): Promise<number> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 },
		{ session }
	).lean<{ accrual?: { petAdoptDay?: string; petAdopts?: number } }>();
	const { petAdoptDay, petAdopts = 0 } = state?.accrual ?? {};
	const won = petAdoptDay === day ? petAdopts : 0;
	if (won >= STRAYS_PER_DAY) {
		throw new InventoryError(
			409,
			"DAILY_LIMIT",
			`You can win over ${STRAYS_PER_DAY} pets a day. Come back tomorrow.`
		);
	}
	return won;
}

/**
 * The food the player asked for; else the favourite of this pet, or the smallest
 * one they have: how much it fills changes nothing here.
 */
async function mealOf(
	player: Player,
	asked: PetFoodKey | "",
	favourite: PetFoodKey
): Promise<PetFoodKey> {
	if (asked) {
		return asked;
	}
	const { foods } = await petStock(player.userId);
	const [smallest] = foods
		.filter(({ count }) => count > 0)
		.sort((a, b) => a.fill - b.fill);
	if (!smallest) {
		throw new InventoryError(409, "NOT_OWNED", "You have no pet food.");
	}
	return foods.some(({ count, key }) => count > 0 && key === favourite)
		? favourite
		: smallest.key;
}

/** Give the pet to the player: a stray becomes a copy now, a released pet is one. */
async function adopt(
	ctx: EventCtx,
	player: Player,
	row: StrayRow,
	session: ClientSession
): Promise<Won> {
	const species = petSpecies(row.pet.species);
	if (!species) {
		throw strayGone();
	}
	if (row.kind === "abandoned") {
		const [id] = await awardHeldItems(strayHold(row._id), player, session);
		const copy =
			id &&
			(await InventoryItemModel.findById(
				id,
				{ itemId: 1 },
				{ session }
			).lean());
		if (!(id && copy)) {
			throw strayGone();
		}
		return {
			back: String(row.releasedBy) === String(player.userId),
			id,
			itemId: copy.itemId,
		};
	}
	const def = await ensurePetDef(species, row.rarity, session);
	const [id] = await grantItems(player, def._id, 1, session, {
		cause: {
			activity: "pet-stray",
			origin: "drop",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			server: await causeServer(ctx),
		},
		pet: row.pet,
		...(typeof row.unusual === "number" ? { unusual: row.unusual } : {}),
	});
	if (!id) {
		throw strayGone();
	}
	return { back: false, id: String(id), itemId: def._id };
}

/** Feed the pet `strayId` one `asked` food; "" is the best the player has. */
export async function feedStray(
	ctx: EventCtx,
	strayId: string,
	asked: PetFoodKey | "",
	session: ClientSession,
	roll: StrayRoll = byChance
): Promise<StrayMeal> {
	const player = ownerOf(ctx);
	const now = ctx.receivedAt;
	const row = await PetStrayModel.findOneAndUpdate(
		{
			_id: strayId,
			endsAt: { $gt: now },
			serverId: ctx.server._id,
			state: "out",
		},
		{ $inc: { meals: 1 } },
		{ session }
	).lean<StrayRow>();
	const liked = row && petSpecies(row.pet.species)?.favourite;
	if (!(row && liked)) {
		throw strayGone();
	}
	const day = utcDayKey(now);
	const wonBefore = await wonToday(player, day, session);
	const food = await mealOf(player, asked, liked);
	const ref = { id: strayId, type: "StrayPet" };
	const end = { event: "used", ref, via: "in-game" } as const;
	const left = await eatOne(player, food, end, session);
	const favourite = food === liked;
	const meal = { favourite, food, left };
	if (roll(strayWinPct(row.rarity, favourite))) {
		const won = await adopt(ctx, player, row, session);
		await PetStrayModel.updateOne(
			{ _id: row._id },
			{
				$set: { adoptedAt: now, adoptedBy: player.userId, state: "adopted" },
			},
			{ session }
		);
		await GamePlayerStateModel.updateOne(
			{ steamId: player.steamId },
			{
				$set: {
					"accrual.petAdoptDay": day,
					"accrual.petAdopts": wonBefore + 1,
				},
				$setOnInsert: { steamId: player.steamId },
			},
			{ session, upsert: true }
		);
		return { ...meal, ranOff: false, won };
	}
	// A released pet stays: it is somebody's old friend, not a wild one.
	const ranOff = row.kind === "stray" && roll(STRAY_RUN_PCT[row.rarity]);
	if (ranOff) {
		await PetStrayModel.updateOne(
			{ _id: row._id },
			{ $set: { state: "gone" } },
			{ session }
		);
	}
	return { ...meal, ranOff, won: null };
}
